/** CSV template definition (PRD §30.2) shared by import and export. */
import type { QuestionType } from '@prisma/client';
import { QUESTION_TYPES, type QuestionContent } from '../questions/types.js';

export const CSV_COLUMNS = [
  'Question ID',
  'Question Type',
  'Question Text',
  'Category',
  'Subject',
  'Section',
  'Difficulty',
  'Option A',
  'Option B',
  'Option C',
  'Option D',
  'Option E',
  'Option F',
  'Correct Answer',
  'Marks',
  'Negative Marks',
  'Explanation',
  'Media Reference',
  'Tags',
  'Status',
  'Reason Text',
  'Passage Code',
  'Passage Text',
  'Partial Marking',
  'Solution',
  'Selection Mode',
] as const;

export type CsvColumn = (typeof CSV_COLUMNS)[number];
export const REQUIRED_COLUMNS: CsvColumn[] = ['Question Type', 'Question Text'];

export const normHeader = (h: string) => h.replace(/^﻿/, '').toLowerCase().replace(/[^a-z0-9]/g, '');
export const HEADER_MAP = new Map(CSV_COLUMNS.map((c) => [normHeader(c), c]));

export const TYPE_ALIASES: Record<string, QuestionType> = {
  MCQ: 'SINGLE_CHOICE',
  SCQ: 'SINGLE_CHOICE',
  SINGLE: 'SINGLE_CHOICE',
  MSQ: 'MULTIPLE_CHOICE',
  MULTIPLE: 'MULTIPLE_CHOICE',
  TF: 'TRUE_FALSE',
  TRUEFALSE: 'TRUE_FALSE',
  NUMERIC: 'NUMERICAL',
  NUMBER: 'NUMERICAL',
  FIB: 'FILL_BLANK',
  FILL_IN_THE_BLANK: 'FILL_BLANK',
  FILL_IN_BLANK: 'FILL_BLANK',
  MATCH: 'MATCH_FOLLOWING',
  MATCH_THE_FOLLOWING: 'MATCH_FOLLOWING',
  AR: 'ASSERTION_REASON',
  PASSAGE: 'COMPREHENSION',
  COMPREHENSION_BASED: 'COMPREHENSION',
  IMAGE: 'IMAGE_BASED',
  AUDIO: 'AUDIO_VIDEO',
  VIDEO: 'AUDIO_VIDEO',
};

export function parseType(raw: string): QuestionType | null {
  const t = raw.trim().toUpperCase().replace(/[\s/&-]+/g, '_');
  if ((QUESTION_TYPES as string[]).includes(t)) return t as QuestionType;
  return TYPE_ALIASES[t] ?? TYPE_ALIASES[t.replace(/_/g, '')] ?? null;
}

/** Parses a NUMERICAL correct-answer string: "12.5", "12.4..12.6" or "12.5~0.1". */
export function parseNumericAnswer(raw: string): { min: number; max: number } | null {
  const s = raw.trim().replace(/\s+/g, '');
  const num = (x: string) => (/^-?\d+(\.\d+)?$/.test(x) ? Number(x) : NaN);
  let min: number, max: number;
  if (s.includes('..')) {
    const [a, b] = s.split('..');
    min = num(a);
    max = num(b);
  } else if (s.includes('~')) {
    const [a, b] = s.split('~');
    const v = num(a);
    const tol = num(b);
    if (tol < 0) return null;
    min = v - tol;
    max = v + tol;
  } else {
    min = max = num(s);
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
  const fix = (n: number) => Number(n.toFixed(6));
  return { min: fix(min), max: fix(max) };
}

const fmtNum = (n: number) => String(Number(n.toFixed(6)));

/** Converts a question into a CSV row (export / round-trip). */
export function contentToCsvRow(
  q: {
    code: string;
    type: QuestionType;
    difficulty: string;
    status: string;
    subject: { name: string } | null;
    category: { name: string } | null;
    tags: { tag: { name: string } }[];
    currentVersion: { content: unknown; defaultMarks: unknown; defaultNegativeMarks: unknown; partialMarking: boolean } | null;
  },
  mediaNames: Map<string, string>,
): Record<string, string> {
  const c = q.currentVersion!.content as QuestionContent;
  const row: Record<string, string> = Object.fromEntries(CSV_COLUMNS.map((k) => [k, '']));
  row['Question ID'] = q.code;
  row['Question Type'] = q.type;
  row['Question Text'] = c.text;
  row['Category'] = q.category?.name ?? '';
  row['Subject'] = q.subject?.name ?? '';
  row['Difficulty'] = q.difficulty;
  row['Marks'] = String(Number(q.currentVersion!.defaultMarks));
  row['Negative Marks'] = String(Number(q.currentVersion!.defaultNegativeMarks));
  row['Explanation'] = c.explanation ?? '';
  row['Solution'] = c.solution ?? '';
  row['Media Reference'] = (c.media ?? []).map((m) => mediaNames.get(m.id) ?? m.id).join('|');
  row['Tags'] = q.tags.map((t) => t.tag.name).join('|');
  row['Status'] = q.status === 'RETIRED' ? 'DRAFT' : q.status;
  row['Partial Marking'] = q.currentVersion!.partialMarking ? 'Y' : 'N';
  if (c.options && q.type !== 'TRUE_FALSE') c.options.forEach((o, i) => (row[`Option ${'ABCDEF'[i]}`] = o.text));
  if (c.correct) row['Correct Answer'] = q.type === 'TRUE_FALSE' ? (c.correct[0] === 'A' ? 'TRUE' : 'FALSE') : c.correct.join(',');
  if (c.selectionMode && ['COMPREHENSION', 'IMAGE_BASED', 'AUDIO_VIDEO'].includes(q.type)) row['Selection Mode'] = c.selectionMode;
  if (q.type === 'ASSERTION_REASON') row['Reason Text'] = c.reason ?? '';
  if (q.type === 'COMPREHENSION' && c.passage) {
    row['Passage Code'] = c.passage.code;
    row['Passage Text'] = c.passage.body;
  }
  if (q.type === 'NUMERICAL' && c.answer) row['Correct Answer'] = c.answer.min === c.answer.max ? fmtNum(c.answer.min) : `${fmtNum(c.answer.min)}..${fmtNum(c.answer.max)}`;
  if (q.type === 'FILL_BLANK' && c.blanks) row['Correct Answer'] = c.blanks.map((alts) => alts.join('|')).join(';');
  if (q.type === 'MATCH_FOLLOWING' && c.pairs) {
    c.pairs.forEach((p, i) => (row[`Option ${'ABCDEF'[i]}`] = `${p.left}::${p.right}`));
    row['Correct Answer'] = 'AUTO';
  }
  return row;
}

export const TEMPLATE_ROWS: Record<string, string>[] = [
  { 'Question ID': 'GK-001', 'Question Type': 'SINGLE_CHOICE', 'Question Text': 'What is the capital of India?', Subject: 'General Awareness', Section: 'General Awareness', Difficulty: 'EASY', 'Option A': 'Mumbai', 'Option B': 'New Delhi', 'Option C': 'Kolkata', 'Option D': 'Chennai', 'Correct Answer': 'B', Marks: '2', 'Negative Marks': '0.5', Explanation: 'New Delhi is the capital of India.', Tags: 'geography|capitals', Status: 'ACTIVE' },
  { 'Question ID': 'QA-010', 'Question Type': 'MULTIPLE_CHOICE', 'Question Text': 'Which of the following are prime numbers?', Subject: 'Quantitative Aptitude', Section: 'Quantitative Aptitude', Difficulty: 'MEDIUM', 'Option A': '2', 'Option B': '4', 'Option C': '7', 'Option D': '9', 'Option E': '11', 'Correct Answer': 'A,C,E', Marks: '2', 'Negative Marks': '0.5', 'Partial Marking': 'Y', Status: 'ACTIVE' },
  { 'Question ID': 'GK-002', 'Question Type': 'TRUE_FALSE', 'Question Text': 'The Ganga is the longest river in India.', Subject: 'General Awareness', Section: 'General Awareness', Difficulty: 'EASY', 'Correct Answer': 'TRUE', Marks: '1', 'Negative Marks': '0.25', Status: 'ACTIVE' },
  { 'Question ID': 'QA-011', 'Question Type': 'NUMERICAL', 'Question Text': 'What is 15% of 80?', Subject: 'Quantitative Aptitude', Section: 'Quantitative Aptitude', Difficulty: 'EASY', 'Correct Answer': '12', Marks: '2', 'Negative Marks': '0', Status: 'ACTIVE' },
  { 'Question ID': 'EN-001', 'Question Type': 'FILL_BLANK', 'Question Text': "The opposite of 'ancient' is {{1}}.", Subject: 'English', Section: 'English', Difficulty: 'EASY', 'Correct Answer': 'modern|new', Marks: '1', 'Negative Marks': '0.25', Status: 'ACTIVE' },
  { 'Question ID': 'GK-003', 'Question Type': 'MATCH_FOLLOWING', 'Question Text': 'Match the states with their capitals.', Subject: 'General Awareness', Section: 'General Awareness', Difficulty: 'MEDIUM', 'Option A': 'Kerala::Thiruvananthapuram', 'Option B': 'Bihar::Patna', 'Option C': 'Odisha::Bhubaneswar', 'Correct Answer': 'AUTO', Marks: '2', 'Negative Marks': '0.5', 'Partial Marking': 'Y', Status: 'ACTIVE' },
  { 'Question ID': 'GI-001', 'Question Type': 'ASSERTION_REASON', 'Question Text': 'The Earth experiences seasons.', Subject: 'General Intelligence', Section: 'General Intelligence', Difficulty: 'MEDIUM', 'Correct Answer': 'A', Marks: '2', 'Negative Marks': '0.5', 'Reason Text': "The Earth's axis is tilted relative to its orbital plane.", Status: 'ACTIVE' },
  { 'Question ID': 'EN-010', 'Question Type': 'COMPREHENSION', 'Question Text': "What is the author's main concern?", Subject: 'English', Section: 'English', Difficulty: 'MEDIUM', 'Option A': 'Air pollution', 'Option B': 'Education', 'Option C': 'Healthcare costs', 'Option D': 'The economy', 'Correct Answer': 'A', Marks: '2', 'Negative Marks': '0.5', 'Passage Code': 'P-ENV-1', 'Passage Text': 'Cities across the world are choking on smog. Vehicles and factories release pollutants that harm health and shorten lives.', Status: 'ACTIVE' },
];
