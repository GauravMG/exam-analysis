/**
 * CSV question import (PRD §30): parse → validate (no writes) → preview → commit.
 */
import { parse } from 'csv-parse/sync';
import type { QuestionStatus, QuestionType } from '@prisma/client';
import { prisma, type Db } from '../../lib/prisma.js';
import { nextCounter, pad } from '../../lib/counters.js';
import { getSettings } from '../settings/service.js';
import { buildContent, contentHash, type ContentInput, type MediaRef, type PassageRef } from '../questions/types.js';
import { createQuestion, questionInputSchema, updateQuestion, type QuestionInput } from '../questions/service.js';
import { CSV_COLUMNS, HEADER_MAP, normHeader, parseNumericAnswer, parseType, REQUIRED_COLUMNS, type CsvColumn } from './csv-format.js';

export const MAX_ROWS = 5000;
export const MAX_BYTES = 5 * 1024 * 1024;

export interface RowIssue {
  row: number;
  errors: string[];
  warnings: string[];
}

export interface PlannedRow {
  row: number;
  action: 'create' | 'update';
  questionId?: string;
  input: QuestionInput;
  passage?: { code: string; title: string | null; body: string } | null;
  sectionId?: string | null;
}

export interface ValidationResult {
  fileError: string | null;
  totalRows: number;
  issues: RowIssue[];
  planned: PlannedRow[];
  rawRows: Record<string, string>[];
  preview: Record<string, unknown>[];
}

type Raw = Record<CsvColumn, string>;

export function parseCsv(buffer: Buffer): { rows: Raw[]; error: string | null } {
  if (buffer.length === 0) return { rows: [], error: 'The file is empty.' };
  if (buffer.length > MAX_BYTES) return { rows: [], error: 'The file exceeds the 5 MB limit.' };
  if (buffer.subarray(0, 8000).includes(0)) return { rows: [], error: 'The file appears to be binary, not CSV. Save the sheet as "CSV UTF-8".' };
  let records: string[][];
  try {
    records = parse(buffer, { bom: true, relax_column_count: true, skip_empty_lines: true, trim: false }) as string[][];
  } catch (e) {
    const err = e as { message: string; lines?: number };
    return { rows: [], error: `File error: ${err.message.replace(/^Invalid Record Length: /, '')}` };
  }
  if (records.length === 0) return { rows: [], error: 'The file has no header row.' };
  const header = records[0].map((h) => HEADER_MAP.get(normHeader(h)) ?? null);
  const missing = REQUIRED_COLUMNS.filter((c) => !header.includes(c));
  if (missing.length) {
    if (records[0].length === 1 && records[0][0].includes(';')) return { rows: [], error: 'Wrong delimiter: use commas (,) not semicolons (;).' };
    return { rows: [], error: `Missing required column${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}.` };
  }
  const dataRows = records.slice(1);
  if (dataRows.length === 0) return { rows: [], error: 'The file has no data rows.' };
  if (dataRows.length > MAX_ROWS) return { rows: [], error: `The file has ${dataRows.length} rows; the maximum is ${MAX_ROWS}.` };
  const rows = dataRows.map((r) => {
    const obj = Object.fromEntries(CSV_COLUMNS.map((c) => [c, ''])) as Raw;
    header.forEach((col, i) => {
      if (col) obj[col] = (r[i] ?? '').trim();
    });
    return obj;
  });
  return { rows, error: null };
}

const splitList = (s: string, sep = /[|]/) =>
  s
    .split(sep)
    .map((x) => x.trim())
    .filter(Boolean);

function parseMarks(raw: string, label: string, errors: string[], allowLeadingMinus = false): number | undefined {
  if (raw === '') return undefined;
  let s = raw.trim();
  if (allowLeadingMinus && s.startsWith('-')) s = s.slice(1);
  if (!/^\d+(\.\d{1,4})?$/.test(s)) {
    errors.push(`Invalid ${label}.`);
    return undefined;
  }
  const n = Number(s);
  if (n < 0 || n > 100) {
    errors.push(`${label} must be a number between 0 and 100.`);
    return undefined;
  }
  return n;
}

export async function validateRows(
  db: Db,
  rows: Raw[],
  opts: { targetExamId?: string | null; targetSectionId?: string | null; defaultStatus: QuestionStatus },
): Promise<{ issues: RowIssue[]; planned: PlannedRow[] }> {
  const settings = await getSettings(db);
  const [subjects, categories, sections, passages, existing] = await Promise.all([
    db.subject.findMany(),
    db.category.findMany(),
    opts.targetExamId ? db.examSection.findMany({ where: { examId: opts.targetExamId } }) : Promise.resolve([]),
    db.passage.findMany({ where: { code: { in: [...new Set(rows.map((r) => r['Passage Code'].toUpperCase()).filter(Boolean))] } } }),
    db.question.findMany({ where: { code: { in: [...new Set(rows.map((r) => r['Question ID'].toUpperCase()).filter(Boolean))] } }, include: { currentVersion: true } }),
  ]);
  const mediaNames = [...new Set(rows.flatMap((r) => splitList(r['Media Reference'])))];
  const media = mediaNames.length
    ? await db.mediaAsset.findMany({ where: { OR: [{ originalName: { in: mediaNames } }, { id: { in: mediaNames.filter((m) => /^[0-9a-f-]{36}$/i.test(m)) } }] }, orderBy: { createdAt: 'desc' } })
    : [];
  const mediaByRef = new Map<string, MediaRef>();
  for (const m of media) {
    const ref: MediaRef = { id: m.id, kind: m.kind, mimeType: m.mimeType, name: m.originalName };
    if (!mediaByRef.has(m.originalName)) mediaByRef.set(m.originalName, ref);
    mediaByRef.set(m.id, ref);
  }
  const subjectBy = new Map<string, string>();
  for (const s of subjects) {
    subjectBy.set(s.name.toLowerCase(), s.id);
    subjectBy.set(s.code.toLowerCase(), s.id);
  }
  const categoryBy = new Map<string, string>();
  for (const c of categories) {
    categoryBy.set(c.name.toLowerCase(), c.id);
    categoryBy.set(c.slug.toLowerCase(), c.id);
  }
  const sectionBy = new Map(sections.map((s) => [s.name.toLowerCase(), s.id]));
  const passageByCode = new Map<string, PassageRef & { exists: boolean }>(passages.map((p) => [p.code, { code: p.code, title: p.title, body: p.body, exists: true }]));
  const existingByCode = new Map(existing.map((q) => [q.code, q]));

  const issues: RowIssue[] = [];
  const planned: PlannedRow[] = [];
  const seenIds = new Map<string, number>();
  const seenHash = new Map<string, number>();
  const bankChecks: { hash: string; warns: string[] }[] = [];

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const rowNo = i + 2; // header is row 1
    const errs: string[] = [];
    const warns: string[] = [];

    const type = parseType(r['Question Type']);
    if (!r['Question Type']) errs.push('Question Type is missing.');
    else if (!type) errs.push(`Invalid Question Type '${r['Question Type']}'.`);
    if (!r['Question Text']) errs.push('Question Text is missing.');

    const code = r['Question ID'].toUpperCase();
    if (code) {
      if (!/^[A-Z0-9_.-]{1,40}$/.test(code)) errs.push('Question ID may contain only letters, numbers, _ . - (max 40).');
      if (seenIds.has(code)) errs.push(`Duplicate Question ID '${code}' (also in row ${seenIds.get(code)}).`);
      else seenIds.set(code, rowNo);
    }
    const existingQ = code ? existingByCode.get(code) : undefined;
    if (existingQ?.deletedAt) errs.push(`Question ID '${code}' belongs to a deleted question.`);
    if (existingQ && type && existingQ.type !== type && existingQ.currentVersion?.isLocked) errs.push(`Question ${code} is used in published exams; its type cannot change.`);

    let subjectId: string | null = null;
    if (r['Subject']) {
      subjectId = subjectBy.get(r['Subject'].toLowerCase()) ?? null;
      if (!subjectId) errs.push(`Subject '${r['Subject']}' not found.`);
    }
    let categoryId: string | null = null;
    if (r['Category']) {
      categoryId = categoryBy.get(r['Category'].toLowerCase()) ?? null;
      if (!categoryId) errs.push(`Category '${r['Category']}' not found.`);
    }
    let sectionId: string | null = null;
    if (opts.targetExamId) {
      if (r['Section']) {
        sectionId = sectionBy.get(r['Section'].toLowerCase()) ?? null;
        if (!sectionId) errs.push(`Section '${r['Section']}' not found in the target exam.`);
      } else if (opts.targetSectionId) sectionId = opts.targetSectionId;
      else errs.push('Section is required when importing into an exam.');
    }

    const difficulty = (r['Difficulty'] || 'MEDIUM').toUpperCase();
    if (!['EASY', 'MEDIUM', 'HARD'].includes(difficulty)) errs.push(`Invalid Difficulty '${r['Difficulty']}' (use EASY, MEDIUM or HARD).`);
    const status = (r['Status'] || opts.defaultStatus).toUpperCase();
    if (!['ACTIVE', 'DRAFT'].includes(status)) errs.push(`Invalid Status '${r['Status']}' (use ACTIVE or DRAFT).`);
    const partialRaw = (r['Partial Marking'] || 'N').toUpperCase();
    if (!['Y', 'N', 'YES', 'NO', 'TRUE', 'FALSE'].includes(partialRaw)) errs.push(`Invalid Partial Marking '${r['Partial Marking']}' (use Y or N).`);
    const marks = parseMarks(r['Marks'], 'Marks', errs);
    const negative = parseMarks(r['Negative Marks'], 'Negative Marks', errs, true);
    const tags = splitList(r['Tags']).map((t) => t.toLowerCase());
    if (tags.some((t) => t.length > 30)) errs.push('Each tag must be at most 30 characters.');

    // Media
    const mediaRefs: MediaRef[] = [];
    for (const ref of splitList(r['Media Reference'])) {
      const m = mediaByRef.get(ref);
      if (!m) errs.push(`Media '${ref}' not found in Media Library.`);
      else mediaRefs.push(m);
    }

    // Build content input per type
    const content: ContentInput = { text: r['Question Text'], media: mediaRefs.map((m) => m.id), explanation: r['Explanation'] || null, solution: r['Solution'] || null };
    const optionCols = ['Option A', 'Option B', 'Option C', 'Option D', 'Option E', 'Option F'] as const;
    const optionTexts = optionCols.map((c) => r[c]);
    const correctRaw = r['Correct Answer'];
    let passage: PassageRef | null = null;
    let newPassage: PlannedRow['passage'] = null;

    if (type) {
      const isChoice = ['SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'TRUE_FALSE', 'ASSERTION_REASON', 'COMPREHENSION', 'IMAGE_BASED', 'AUDIO_VIDEO'].includes(type);
      if (isChoice) {
        if (type !== 'TRUE_FALSE') content.options = optionTexts.map((t) => ({ text: t }));
        else if (optionTexts.some(Boolean)) warns.push('Options are ignored for TRUE_FALSE questions.');
        if (!correctRaw) errs.push('Correct Answer is missing.');
        else {
          let keys = splitList(correctRaw.toUpperCase(), /[,|;\s]+/);
          if (type === 'TRUE_FALSE') keys = keys.map((k) => (['TRUE', 'T'].includes(k) ? 'A' : ['FALSE', 'F'].includes(k) ? 'B' : k));
          const bad = keys.filter((k) => !/^[A-F]$/.test(k));
          if (bad.length) errs.push(`Invalid Correct Answer '${correctRaw}'${type === 'TRUE_FALSE' ? ' (use TRUE or FALSE)' : ' (use option letters A–F)'}.`);
          else content.correct = keys;
        }
        const sm = r['Selection Mode'].toUpperCase();
        if (sm) {
          if (!['SINGLE', 'MULTIPLE'].includes(sm)) errs.push(`Invalid Selection Mode '${r['Selection Mode']}'.`);
          else content.selectionMode = sm as 'SINGLE' | 'MULTIPLE';
        }
        if (type === 'ASSERTION_REASON') {
          content.reason = r['Reason Text'];
          if (!r['Reason Text']) errs.push('Reason Text is required for ASSERTION_REASON.');
        }
        if (type === 'COMPREHENSION') {
          const pcode = r['Passage Code'].toUpperCase();
          if (!pcode) errs.push('Passage Code is required for COMPREHENSION.');
          else {
            const known = passageByCode.get(pcode);
            if (known) {
              passage = known;
              if (known.exists && r['Passage Text'] && r['Passage Text'] !== known.body) warns.push(`Passage ${pcode} already exists; Passage Text in this row is ignored.`);
            } else if (r['Passage Text']) {
              passage = { code: pcode, title: null, body: r['Passage Text'] };
              passageByCode.set(pcode, { ...passage, exists: false });
              newPassage = { code: pcode, title: null, body: r['Passage Text'] };
            } else errs.push(`Passage Text is required for new passage code '${pcode}'.`);
          }
        }
      } else if (optionTexts.some(Boolean) && type !== 'MATCH_FOLLOWING') {
        warns.push(`Options are ignored for ${type} questions.`);
      }
      if (type === 'NUMERICAL') {
        if (!correctRaw) errs.push('Correct Answer is missing.');
        else {
          const a = parseNumericAnswer(correctRaw);
          if (!a) errs.push(`Invalid numerical Correct Answer '${correctRaw}' (use 12.5, 12.4..12.6 or 12.5~0.1).`);
          else content.answer = a;
        }
      }
      if (type === 'FILL_BLANK') {
        if (!correctRaw) errs.push('Correct Answer is missing.');
        else content.blanks = correctRaw.split(';').map((g) => splitList(g));
      }
      if (type === 'MATCH_FOLLOWING') {
        const pairs = optionTexts.filter(Boolean).map((t) => {
          const idx = t.indexOf('::');
          return idx < 0 ? null : { left: t.slice(0, idx).trim(), right: t.slice(idx + 2).trim() };
        });
        if (pairs.some((p) => p === null)) errs.push("Match options must be written as 'Left::Right'.");
        else content.pairs = pairs as { left: string; right: string }[];
        if (correctRaw && correctRaw.toUpperCase() !== 'AUTO') warns.push("Correct Answer is ignored for MATCH_FOLLOWING (pairs define the answer); use 'AUTO' or leave blank.");
      }

      if (errs.length === 0) {
        const built = buildContent(type, content, mediaRefs, passage, { minOptions: settings['question.minOptions'], maxOptions: settings['question.maxOptions'] });
        errs.push(...built.errors);
        if (built.errors.length === 0) {
          const h = contentHash(type, built.content);
          if (seenHash.has(h)) errs.push(`Duplicate of row ${seenHash.get(h)}.`);
          else seenHash.set(h, rowNo);
          if (!existingQ) bankChecks.push({ hash: h, warns });
        }
      }
    }

    issues.push({ row: rowNo, errors: errs, warnings: warns });
    if (errs.length === 0 && type) {
      const input = questionInputSchema.parse({
        code: code || undefined,
        type,
        subjectId,
        categoryId,
        difficulty,
        status,
        tags,
        defaultMarks: marks ?? 1,
        defaultNegativeMarks: negative ?? 0,
        partialMarking: ['Y', 'YES', 'TRUE'].includes(partialRaw),
        content: { ...content, media: mediaRefs.map((m) => m.id) },
      });
      planned.push({ row: rowNo, action: existingQ ? 'update' : 'create', questionId: existingQ?.id, input, passage: newPassage ?? (passage ? { code: passage.code, title: passage.title ?? null, body: passage.body } : null), sectionId });
    }
  }
  if (bankChecks.length) {
    const dups = await db.questionVersion.findMany({
      where: { contentHash: { in: [...new Set(bankChecks.map((b) => b.hash))] }, question: { deletedAt: null }, currentOf: { isNot: null } },
      select: { contentHash: true, question: { select: { code: true } } },
    });
    const byHash = new Map(dups.map((d) => [d.contentHash, d.question.code]));
    for (const b of bankChecks) {
      const code = byHash.get(b.hash);
      if (code) b.warns.push(`Possible duplicate of existing question ${code}.`);
    }
  }
  return { issues, planned };
}

export async function nextImportCode(db: Db) {
  const d = new Date();
  const ymd = `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1, 2)}${pad(d.getUTCDate(), 2)}`;
  return `IMP-${ymd}-${pad(await nextCounter(db, `import_${ymd}`), 4)}`;
}

/** Commits planned rows in a single transaction (all-or-nothing within the commit). */
export async function commitRows(tx: Db, importId: string, planned: PlannedRow[], userId: string | null, targetExamId: string | null) {
  const passageIds = new Map<string, string>();
  let imported = 0;
  const sectionCounters = new Map<string, number>();
  for (const p of planned) {
    let passageId: string | null = null;
    if (p.input.type === 'COMPREHENSION' && p.passage) {
      if (!passageIds.has(p.passage.code)) {
        const existing = await tx.passage.findUnique({ where: { code: p.passage.code } });
        const pass = existing ?? (await tx.passage.create({ data: { code: p.passage.code, title: p.passage.title, body: p.passage.body } }));
        passageIds.set(p.passage.code, pass.id);
      }
      passageId = passageIds.get(p.passage.code)!;
    }
    const input: QuestionInput = { ...p.input, content: { ...p.input.content, passageId } };
    let questionId: string;
    if (p.action === 'update' && p.questionId) {
      const r = await updateQuestion(tx, p.questionId, { ...input, code: undefined }, userId);
      await tx.question.update({ where: { id: p.questionId }, data: { importId } });
      questionId = r.question.id;
    } else {
      const q = await createQuestion(tx, input, userId, { importId, passageId });
      questionId = q.id;
    }
    if (targetExamId && p.sectionId) {
      const already = await tx.examQuestion.findUnique({ where: { examId_questionId: { examId: targetExamId, questionId } } });
      if (!already) {
        if (!sectionCounters.has(p.sectionId)) {
          const max = await tx.examQuestion.aggregate({ where: { sectionId: p.sectionId }, _max: { sortOrder: true } });
          sectionCounters.set(p.sectionId, max._max.sortOrder ?? 0);
        }
        const next = sectionCounters.get(p.sectionId)! + 1;
        sectionCounters.set(p.sectionId, next);
        await tx.examQuestion.create({ data: { examId: targetExamId, sectionId: p.sectionId, questionId, sortOrder: next } });
      }
    }
    imported++;
  }
  if (targetExamId && imported) {
    await tx.exam.updateMany({ where: { id: targetExamId, status: { in: ['PUBLISHED', 'ACTIVE', 'CLOSED'] } }, data: { hasUnpublishedChanges: true } });
  }
  return imported;
}

export const importStatusFromCounts = (imported: number, failed: number) => (imported === 0 ? 'FAILED' : failed > 0 ? 'PARTIAL' : 'COMPLETED');

export { prisma };
export type { QuestionType };
