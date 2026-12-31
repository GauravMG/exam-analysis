import type { Exam, ExamStatus, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma, type Db } from '../../lib/prisma.js';
import { errors } from '../../lib/errors.js';
import { slugify } from '../../lib/http.js';
import { getSettings } from '../settings/service.js';
import { examSettingsSchema, readSettings, type ExamSettings } from './settings.js';
import { buildSnapshot, loadWorkingCopy, validateForPublish } from './snapshot.js';

/** Settings that are publication policy, applied live without a new version (PRD §13.3). */
export const LIVE_SETTING_KEYS: (keyof ExamSettings)[] = ['resultVisibility', 'resultPublishAt', 'showAnswers', 'explanationVisibility', 'resultSelectionRule'];
/** Exam columns that are live (do not require re-publish). */
const LIVE_COLUMNS = new Set(['name', 'description', 'categoryId', 'examType', 'language', 'difficulty', 'isFree', 'price', 'currency', 'maxAttempts', 'startAt', 'endAt', 'isFeatured', 'isListed', 'tags']);

const dateInput = z
  .union([z.string().datetime({ offset: true }), z.literal(''), z.null()])
  .optional()
  .transform((v) => (v === undefined ? undefined : v ? new Date(v) : null));

export const examBaseSchema = z.object({
  name: z.string().trim().min(3, 'Exam name must be at least 3 characters.').max(150),
  code: z
    .string()
    .trim()
    .min(3, 'Exam code must be at least 3 characters.')
    .max(40)
    .transform((s) => s.toUpperCase())
    .refine((s) => /^[A-Z0-9_-]+$/.test(s), 'Exam code may contain only letters, numbers, - and _.'),
  description: z.string().max(5000).nullish(),
  categoryId: z.string().uuid('Select a category.'),
  examType: z.enum(['MOCK_TEST', 'PRACTICE_TEST', 'PREVIOUS_YEAR', 'SECTIONAL_TEST', 'QUIZ']).default('MOCK_TEST'),
  language: z.string().trim().min(2).max(10).default('en'),
  difficulty: z.enum(['EASY', 'MEDIUM', 'HARD', 'MIXED']).default('MIXED'),
  isFree: z.boolean().default(true),
  price: z.number().min(0).max(100000).default(0),
  currency: z.string().length(3).default('INR'),
  durationMinutes: z.number().int().min(1, 'Duration must be at least 1 minute.').max(600, 'Duration must be at most 600 minutes.'),
  maxAttempts: z.number().int().min(1).max(100).nullable().default(1),
  startAt: dateInput,
  endAt: dateInput,
  instructions: z.string().max(20000).nullish(),
  isFeatured: z.boolean().default(false),
  isListed: z.boolean().default(true),
  tags: z.array(z.string().trim().toLowerCase().min(1).max(30)).max(20).default([]),
  settings: z.record(z.unknown()).default({}),
});

function checkCross(v: { isFree?: boolean; price?: number; startAt?: Date | null; endAt?: Date | null }) {
  const problems: { path: string; message: string }[] = [];
  if (v.isFree === false && (v.price ?? 0) <= 0) problems.push({ path: 'price', message: 'Paid exams must have a price greater than 0.' });
  if (v.startAt && v.endAt && v.endAt <= v.startAt) problems.push({ path: 'endAt', message: 'End date must be after start date.' });
  if (problems.length) throw errors.validation(problems);
}

function parseSettings(raw: Record<string, unknown>, base?: ExamSettings): ExamSettings {
  const merged = { ...(base ?? {}), ...raw, security: { ...(base?.security ?? {}), ...((raw.security as object) ?? {}) }, certificate: { ...(base?.certificate ?? {}), ...((raw.certificate as object) ?? {}) } };
  const r = examSettingsSchema.safeParse(merged);
  if (!r.success) throw errors.validation(r.error.issues.map((i) => ({ path: `settings.${i.path.join('.')}`, message: i.message })));
  return r.data;
}

async function setTags(db: Db, examId: string, names: string[]) {
  await db.examTag.deleteMany({ where: { examId } });
  for (const name of [...new Set(names)]) {
    const tag = await db.tag.upsert({ where: { name }, create: { name }, update: {} });
    await db.examTag.create({ data: { examId, tagId: tag.id } });
  }
}

async function uniqueSlug(db: Db, base: string, excludeId?: string) {
  let slug = base || 'exam';
  for (let i = 2; ; i++) {
    const hit = await db.exam.findFirst({ where: { slug, ...(excludeId ? { id: { not: excludeId } } : {}) } });
    if (!hit) return slug;
    slug = `${base}-${i}`;
  }
}

export async function createExam(db: Db, raw: unknown, userId: string) {
  const input = examBaseSchema.parse(raw);
  checkCross(input);
  const settings = parseSettings(input.settings);
  const cat = await db.category.findUnique({ where: { id: input.categoryId } });
  if (!cat) throw errors.validation([{ path: 'categoryId', message: 'Category not found.' }]);
  if (await db.exam.findFirst({ where: { code: input.code } })) throw errors.conflict('EXAM_CODE_TAKEN', 'Exam code already exists.', [{ path: 'code', message: 'Exam code already exists.' }]);
  const exam = await db.exam.create({
    data: {
      name: input.name,
      code: input.code,
      slug: await uniqueSlug(db, slugify(`${input.name}`)),
      description: input.description ?? null,
      categoryId: input.categoryId,
      examType: input.examType,
      language: input.language,
      difficulty: input.difficulty,
      isFree: input.isFree,
      price: input.isFree ? 0 : input.price,
      currency: input.currency,
      durationMinutes: input.durationMinutes,
      maxAttempts: input.maxAttempts,
      startAt: input.startAt ?? null,
      endAt: input.endAt ?? null,
      instructions: input.instructions ?? null,
      isFeatured: input.isFeatured,
      isListed: input.isListed,
      settings: settings as never,
      createdById: userId,
    },
  });
  await setTags(db, exam.id, input.tags);
  return exam;
}

export async function updateExam(db: Db, id: string, raw: unknown) {
  const exam = await db.exam.findUnique({ where: { id }, include: { tags: { include: { tag: true } } } });
  if (!exam || exam.deletedAt) throw errors.notFound('Exam');
  if (exam.status === 'ARCHIVED') throw errors.conflict('EXAM_ARCHIVED', 'Archived exams cannot be edited. Unarchive first.');
  const input = examBaseSchema.partial().parse(raw);
  const current = readSettings(exam.settings);
  const settings = input.settings ? parseSettings(input.settings, current) : current;
  checkCross({ isFree: input.isFree ?? exam.isFree, price: input.price ?? Number(exam.price), startAt: input.startAt === undefined ? exam.startAt : input.startAt, endAt: input.endAt === undefined ? exam.endAt : input.endAt });
  if (input.code && input.code !== exam.code) {
    if (exam.currentVersionId) throw errors.conflict('CODE_LOCKED', 'Exam code cannot be changed after the exam has been published.');
    if (await db.exam.findFirst({ where: { code: input.code, id: { not: id } } })) throw errors.conflict('EXAM_CODE_TAKEN', 'Exam code already exists.', [{ path: 'code', message: 'Exam code already exists.' }]);
  }
  if (input.categoryId) {
    const cat = await db.category.findUnique({ where: { id: input.categoryId } });
    if (!cat) throw errors.validation([{ path: 'categoryId', message: 'Category not found.' }]);
  }
  const data: Prisma.ExamUpdateInput = {};
  const versionedChanged: string[] = [];
  const assign = <K extends keyof typeof input>(k: K, v: unknown) => {
    if (input[k] === undefined) return;
    (data as Record<string, unknown>)[k as string] = v;
    const before = (exam as Record<string, unknown>)[k as string];
    const changed = JSON.stringify(before instanceof Date ? before.toISOString() : before === null ? null : typeof before === 'object' ? Number(before) : before) !==
      JSON.stringify(v instanceof Date ? v.toISOString() : v);
    if (changed && !LIVE_COLUMNS.has(k as string)) versionedChanged.push(k as string);
  };
  assign('name', input.name);
  assign('code', input.code);
  assign('description', input.description ?? null);
  assign('examType', input.examType);
  assign('language', input.language);
  assign('difficulty', input.difficulty);
  assign('isFree', input.isFree);
  if (input.isFree !== undefined || input.price !== undefined) data.price = (input.isFree ?? exam.isFree) ? 0 : (input.price ?? Number(exam.price));
  assign('currency', input.currency);
  assign('durationMinutes', input.durationMinutes);
  assign('maxAttempts', input.maxAttempts);
  assign('startAt', input.startAt);
  assign('endAt', input.endAt);
  assign('instructions', input.instructions ?? null);
  assign('isFeatured', input.isFeatured);
  assign('isListed', input.isListed);
  if (input.categoryId) data.category = { connect: { id: input.categoryId } };
  if (input.name && input.name !== exam.name && !exam.currentVersionId) data.slug = await uniqueSlug(db, slugify(input.name), id);
  if (input.settings) {
    data.settings = settings as never;
    for (const k of Object.keys(settings) as (keyof ExamSettings)[]) {
      if (LIVE_SETTING_KEYS.includes(k)) continue;
      if (JSON.stringify(settings[k]) !== JSON.stringify(current[k])) versionedChanged.push(`settings.${k}`);
    }
  }
  if (exam.currentVersionId && versionedChanged.length) data.hasUnpublishedChanges = true;
  // Closed exam whose end date is moved to the future is NOT reopened automatically (explicit reopen action required)
  const updated = await db.exam.update({ where: { id }, data });
  if (input.tags) await setTags(db, id, input.tags);
  return { before: exam, after: updated, versionedChanged };
}

/** Marks the working copy as changed when a published exam's structure is edited. */
export async function touchExam(db: Db, examId: string) {
  const exam = await db.exam.findUnique({ where: { id: examId } });
  if (!exam || exam.deletedAt) throw errors.notFound('Exam');
  if (exam.status === 'ARCHIVED') throw errors.conflict('EXAM_ARCHIVED', 'Archived exams cannot be edited.');
  if (exam.currentVersionId && !exam.hasUnpublishedChanges) await db.exam.update({ where: { id: examId }, data: { hasUnpublishedChanges: true } });
  return exam;
}

// ───────── Lifecycle (PRD §13) ─────────

function assertStatus(exam: Exam, allowed: ExamStatus[], action: string) {
  if (!allowed.includes(exam.status)) {
    throw errors.conflict('INVALID_STATE_TRANSITION', `Cannot ${action} an exam that is ${exam.status.replace('_', ' ').toLowerCase()}.`);
  }
}

export async function submitForReview(db: Db, id: string) {
  const exam = await loadWorkingCopy(db, id);
  assertStatus(exam, ['DRAFT'], 'submit for review');
  const problems = await validateForPublish(db, exam);
  if (problems.length) throw errors.conflict('EXAM_VALIDATION_FAILED', 'The exam is not ready for review.', problems.map((m) => ({ message: m })));
  return db.exam.update({ where: { id }, data: { status: 'IN_REVIEW', reviewComment: null } });
}

export async function rejectReview(db: Db, id: string, comment: string) {
  const exam = await db.exam.findUniqueOrThrow({ where: { id } });
  assertStatus(exam, ['IN_REVIEW'], 'reject');
  return db.exam.update({ where: { id }, data: { status: 'DRAFT', reviewComment: comment } });
}

export async function publishExam(db: Db, id: string, userId: string) {
  const exam = await loadWorkingCopy(db, id);
  if (exam.deletedAt) throw errors.notFound('Exam');
  const settings = await getSettings(db);
  const allowed: ExamStatus[] = ['IN_REVIEW', 'PUBLISHED', 'ACTIVE', 'CLOSED'];
  if (!settings['exam.requireReview']) allowed.push('DRAFT');
  if (exam.status === 'DRAFT' && settings['exam.requireReview']) {
    throw errors.conflict('REVIEW_REQUIRED', 'This exam must be submitted for review before it can be published.');
  }
  assertStatus(exam, allowed, 'publish');
  const problems = await validateForPublish(db, exam);
  if (problems.length) throw errors.conflict('EXAM_VALIDATION_FAILED', 'The exam cannot be published until these issues are fixed.', problems.map((m) => ({ message: m })));
  const snapshot = buildSnapshot(exam);
  const last = await db.examVersion.aggregate({ where: { examId: id }, _max: { versionNumber: true } });
  const version = await db.examVersion.create({
    data: {
      examId: id,
      versionNumber: (last._max.versionNumber ?? 0) + 1,
      snapshot: snapshot as never,
      totalQuestions: snapshot.totals.questions,
      maxMarks: snapshot.totals.maxMarks,
      publishedById: userId,
    },
  });
  await db.questionVersion.updateMany({ where: { id: { in: snapshot.questions.map((q) => q.questionVersionId) } }, data: { isLocked: true } });
  const now = new Date();
  let status: ExamStatus = exam.status;
  if (['DRAFT', 'IN_REVIEW', 'PUBLISHED'].includes(exam.status)) status = exam.startAt && exam.startAt > now ? 'PUBLISHED' : 'ACTIVE';
  const updated = await db.exam.update({ where: { id }, data: { currentVersionId: version.id, hasUnpublishedChanges: false, status, reviewComment: null } });
  return { exam: updated, version, fromStatus: exam.status };
}

export async function unpublishExam(db: Db, id: string) {
  const exam = await db.exam.findUniqueOrThrow({ where: { id } });
  assertStatus(exam, ['PUBLISHED', 'ACTIVE'], 'unpublish');
  const attempts = await db.attempt.count({ where: { examId: id } });
  if (attempts > 0) throw errors.conflict('HAS_ATTEMPTS', `This exam has ${attempts} attempt(s) and cannot be unpublished. Close it instead.`);
  return db.exam.update({ where: { id }, data: { status: 'DRAFT', hasUnpublishedChanges: true } });
}

export async function closeExam(db: Db, id: string) {
  const exam = await db.exam.findUniqueOrThrow({ where: { id } });
  assertStatus(exam, ['PUBLISHED', 'ACTIVE'], 'close');
  return db.exam.update({ where: { id }, data: { status: 'CLOSED', closedAt: new Date() } });
}

export async function reopenExam(db: Db, id: string, endAt: Date | null) {
  const exam = await db.exam.findUniqueOrThrow({ where: { id } });
  assertStatus(exam, ['CLOSED'], 'reopen');
  if (endAt && endAt <= new Date()) throw errors.validation([{ path: 'endAt', message: 'New end date must be in the future.' }]);
  if (!endAt && exam.endAt && exam.endAt <= new Date()) throw errors.validation([{ path: 'endAt', message: 'The current end date has passed; set a new end date or clear it.' }]);
  return db.exam.update({ where: { id }, data: { status: 'ACTIVE', closedAt: null, endAt: endAt === undefined ? exam.endAt : endAt } });
}

export async function archiveExam(db: Db, id: string) {
  const exam = await db.exam.findUniqueOrThrow({ where: { id } });
  assertStatus(exam, ['CLOSED'], 'archive');
  return db.exam.update({ where: { id }, data: { status: 'ARCHIVED' } });
}

export async function unarchiveExam(db: Db, id: string) {
  const exam = await db.exam.findUniqueOrThrow({ where: { id } });
  assertStatus(exam, ['ARCHIVED'], 'unarchive');
  return db.exam.update({ where: { id }, data: { status: 'CLOSED' } });
}

export async function deleteExam(db: Db, id: string) {
  const exam = await db.exam.findUniqueOrThrow({ where: { id } });
  if (exam.status !== 'DRAFT' || exam.currentVersionId) throw errors.conflict('IN_USE', 'Only draft exams that were never published can be deleted.');
  const stamp = Date.now();
  return db.exam.update({ where: { id }, data: { deletedAt: new Date(), code: `${exam.code}-DEL-${stamp}`, slug: `${exam.slug}-deleted-${stamp}` } });
}

export async function duplicateExam(db: Db, id: string, userId: string) {
  const src = await loadWorkingCopy(db, id);
  const tags = await db.examTag.findMany({ where: { examId: id }, include: { tag: true } });
  let code = `${src.code}-COPY`.slice(0, 40);
  for (let i = 2; await db.exam.findFirst({ where: { code } }); i++) code = `${src.code}-COPY${i}`.slice(0, 40);
  const copy = await db.exam.create({
    data: {
      name: `${src.name} (Copy)`.slice(0, 150),
      code,
      slug: await uniqueSlug(db, slugify(`${src.name}-copy`)),
      description: src.description,
      categoryId: src.categoryId,
      examType: src.examType,
      language: src.language,
      difficulty: src.difficulty,
      isFree: src.isFree,
      price: src.price,
      currency: src.currency,
      durationMinutes: src.durationMinutes,
      maxAttempts: src.maxAttempts,
      instructions: src.instructions,
      settings: src.settings as never,
      isListed: src.isListed,
      createdById: userId,
      tags: { create: tags.map((t) => ({ tagId: t.tagId })) },
    },
  });
  for (const s of src.sections) {
    const ns = await db.examSection.create({
      data: {
        examId: copy.id,
        name: s.name,
        description: s.description,
        instructions: s.instructions,
        subjectId: s.subjectId,
        sortOrder: s.sortOrder,
        defaultMarks: s.defaultMarks,
        defaultNegativeMarks: s.defaultNegativeMarks,
        randomizeQuestions: s.randomizeQuestions,
        randomizeOptions: s.randomizeOptions,
      },
    });
    if (s.questions.length) {
      await db.examQuestion.createMany({
        data: s.questions.map((q) => ({ examId: copy.id, sectionId: ns.id, questionId: q.questionId, sortOrder: q.sortOrder, marks: q.marks, negativeMarks: q.negativeMarks })),
      });
    }
  }
  return copy;
}

export { prisma };
