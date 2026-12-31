/**
 * Question-type abstraction (PRD §14.2). Each type defines content validation,
 * candidate sanitisation (no answer key), response validation and evaluation.
 */
import { z } from 'zod';
import type { QuestionType } from '@prisma/client';
import { sha256 } from '../../lib/crypto.js';

export const QUESTION_TYPES: QuestionType[] = [
  'SINGLE_CHOICE',
  'MULTIPLE_CHOICE',
  'TRUE_FALSE',
  'NUMERICAL',
  'FILL_BLANK',
  'MATCH_FOLLOWING',
  'ASSERTION_REASON',
  'COMPREHENSION',
  'IMAGE_BASED',
  'AUDIO_VIDEO',
];

export const TYPE_LABELS: Record<QuestionType, string> = {
  SINGLE_CHOICE: 'Single Choice MCQ',
  MULTIPLE_CHOICE: 'Multiple Choice MCQ',
  TRUE_FALSE: 'True / False',
  NUMERICAL: 'Numerical Answer',
  FILL_BLANK: 'Fill in the Blank',
  MATCH_FOLLOWING: 'Match the Following',
  ASSERTION_REASON: 'Assertion & Reason',
  COMPREHENSION: 'Passage / Comprehension',
  IMAGE_BASED: 'Image Based',
  AUDIO_VIDEO: 'Audio / Video Based',
};

export const CHOICE_TYPES = new Set<QuestionType>(['SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'TRUE_FALSE', 'ASSERTION_REASON', 'COMPREHENSION', 'IMAGE_BASED', 'AUDIO_VIDEO']);
export const isChoiceType = (t: QuestionType) => CHOICE_TYPES.has(t);
/** Types whose option order may be shuffled (PRD §20.2). */
export const SHUFFLEABLE_TYPES = new Set<QuestionType>(['SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'COMPREHENSION', 'IMAGE_BASED', 'AUDIO_VIDEO']);
/** Types where partial marking can apply. */
export const PARTIAL_TYPES = new Set<QuestionType>(['MULTIPLE_CHOICE', 'FILL_BLANK', 'MATCH_FOLLOWING', 'COMPREHENSION', 'IMAGE_BASED', 'AUDIO_VIDEO']);

export const OPTION_KEYS = ['A', 'B', 'C', 'D', 'E', 'F'] as const;

export const ASSERTION_REASON_DEFAULT_OPTIONS = [
  'Both A and R are true and R is the correct explanation of A',
  'Both A and R are true but R is not the correct explanation of A',
  'A is true but R is false',
  'A is false but R is true',
];

export interface MediaRef {
  id: string;
  kind: 'IMAGE' | 'AUDIO' | 'VIDEO';
  mimeType?: string;
  name?: string;
}

export interface OptionItem {
  key: string;
  text: string;
  mediaId?: string | null;
}

export interface PassageRef {
  code: string;
  title?: string | null;
  body: string;
}

export interface MatchPair {
  id: string; // L1..L6
  left: string;
  rightId: string; // R1..R6
  right: string;
}

export interface QuestionContent {
  text: string;
  media: MediaRef[];
  explanation?: string | null;
  solution?: string | null;
  reference?: string | null;
  videoExplanationUrl?: string | null;
  // choice types
  options?: OptionItem[];
  correct?: string[];
  selectionMode?: 'SINGLE' | 'MULTIPLE';
  reason?: string; // ASSERTION_REASON
  passage?: PassageRef; // COMPREHENSION
  // NUMERICAL
  answer?: { min: number; max: number };
  // FILL_BLANK
  blanks?: string[][];
  caseSensitive?: boolean;
  // MATCH_FOLLOWING
  pairs?: MatchPair[];
}

// ───────── Content input schema (admin) ─────────

const text = (max: number) => z.string().max(max);
export const contentInputSchema = z.object({
  text: text(10000).trim().min(1, 'Question text is required.'),
  media: z.array(z.string().uuid()).max(10).default([]),
  explanation: text(10000).nullish(),
  solution: text(10000).nullish(),
  reference: text(1000).nullish(),
  videoExplanationUrl: z
    .string()
    .max(500)
    .url('Video explanation must be a valid URL.')
    .refine((u) => u.startsWith('https://'), 'Video explanation URL must use https.')
    .nullish()
    .or(z.literal('').transform(() => null)),
  options: z
    .array(z.object({ key: z.string().optional(), text: text(1000).default(''), mediaId: z.string().uuid().nullish() }))
    .max(6)
    .optional(),
  correct: z.array(z.string().max(5)).max(6).optional(),
  selectionMode: z.enum(['SINGLE', 'MULTIPLE']).optional(),
  reason: text(10000).optional(),
  passageId: z.string().uuid().nullish(),
  answer: z.object({ min: z.number().finite(), max: z.number().finite() }).optional(),
  blanks: z.array(z.array(z.string().max(200)).max(20)).max(10).optional(),
  caseSensitive: z.boolean().optional(),
  pairs: z.array(z.object({ left: text(500), right: text(500) })).max(6).optional(),
});
export type ContentInput = z.infer<typeof contentInputSchema>;

interface ValidationOpts {
  minOptions: number;
  maxOptions: number;
}

/** Normalises admin input into canonical content and returns validation errors. */
export function buildContent(
  type: QuestionType,
  input: ContentInput,
  media: MediaRef[],
  passage: PassageRef | null,
  opts: ValidationOpts,
): { content: QuestionContent; errors: string[] } {
  const errors: string[] = [];
  const content: QuestionContent = {
    text: input.text.trim(),
    media,
    explanation: input.explanation?.trim() || null,
    solution: input.solution?.trim() || null,
    reference: input.reference?.trim() || null,
    videoExplanationUrl: input.videoExplanationUrl || null,
  };

  if (isChoiceType(type)) {
    let options = (input.options ?? []).map((o) => ({ text: (o.text ?? '').trim(), mediaId: o.mediaId ?? null }));
    if (type === 'TRUE_FALSE') options = [{ text: 'True', mediaId: null }, { text: 'False', mediaId: null }];
    if (type === 'ASSERTION_REASON' && options.filter((o) => o.text || o.mediaId).length === 0) {
      options = ASSERTION_REASON_DEFAULT_OPTIONS.map((t) => ({ text: t, mediaId: null }));
    }
    // drop trailing empty options; detect gaps
    while (options.length && !options[options.length - 1].text && !options[options.length - 1].mediaId) options.pop();
    if (options.some((o) => !o.text && !o.mediaId)) errors.push('Options must be contiguous (no empty option between filled options).');
    const min = type === 'TRUE_FALSE' ? 2 : opts.minOptions;
    const max = type === 'TRUE_FALSE' ? 2 : opts.maxOptions;
    if (options.length < min || options.length > max) errors.push(`${TYPE_LABELS[type]} requires ${min}–${max} options; found ${options.length}.`);
    const texts = options.filter((o) => o.text).map((o) => o.text.toLowerCase());
    if (new Set(texts).size !== texts.length) errors.push('Option texts must be unique.');
    content.options = options.map((o, i) => ({ key: OPTION_KEYS[i], text: o.text, mediaId: o.mediaId }));
    const keys = new Set(content.options.map((o) => o.key));
    const correct = [...new Set((input.correct ?? []).map((c) => c.trim().toUpperCase()))].sort();
    if (correct.length === 0) errors.push('Correct answer is required.');
    for (const c of correct) if (!keys.has(c)) errors.push(`Correct answer '${c}' does not match a provided option.`);
    let mode: 'SINGLE' | 'MULTIPLE';
    if (type === 'MULTIPLE_CHOICE') mode = 'MULTIPLE';
    else if (type === 'SINGLE_CHOICE' || type === 'TRUE_FALSE' || type === 'ASSERTION_REASON') mode = 'SINGLE';
    else mode = input.selectionMode ?? (correct.length > 1 ? 'MULTIPLE' : 'SINGLE');
    if (mode === 'SINGLE' && correct.length > 1) errors.push(`${TYPE_LABELS[type]} (single selection) must have exactly one correct answer.`);
    if (correct.length >= options.length && options.length > 0 && mode === 'MULTIPLE' && options.length > 1) {
      // allowed but unusual; no error
    }
    content.correct = correct;
    content.selectionMode = mode;
    if (type === 'ASSERTION_REASON') {
      const reason = (input.reason ?? '').trim();
      if (!reason) errors.push('Reason text is required for Assertion & Reason questions.');
      content.reason = reason;
    }
    if (type === 'COMPREHENSION') {
      if (!passage) errors.push('A passage is required for comprehension questions.');
      else content.passage = passage;
    }
    if (type === 'IMAGE_BASED' && !media.some((m) => m.kind === 'IMAGE')) errors.push('Image-based questions require at least one image.');
    if (type === 'AUDIO_VIDEO' && !media.some((m) => m.kind === 'AUDIO' || m.kind === 'VIDEO')) errors.push('Audio/video questions require at least one audio or video file.');
  }

  if (type === 'NUMERICAL') {
    const a = input.answer;
    if (!a) errors.push('Numerical answer (value or range) is required.');
    else {
      if (a.min > a.max) errors.push('Numerical answer: minimum must be ≤ maximum.');
      const decimals = (n: number) => (String(n).split('.')[1] ?? '').length;
      if (decimals(a.min) > 6 || decimals(a.max) > 6) errors.push('Numerical answer supports at most 6 decimal places.');
      content.answer = { min: a.min, max: a.max };
    }
  }

  if (type === 'FILL_BLANK') {
    const blanks = (input.blanks ?? []).map((alts) => [...new Set(alts.map((s) => s.trim()).filter(Boolean))]);
    if (blanks.length === 0 || blanks.some((b) => b.length === 0)) errors.push('Every blank needs at least one accepted answer.');
    const placeholders = countPlaceholders(content.text);
    if (placeholders > 0 && placeholders !== blanks.length) errors.push(`Question text has ${placeholders} blank placeholder(s) but ${blanks.length} answer group(s) were provided.`);
    if (placeholders === 0 && blanks.length > 1) errors.push('Use {{1}}, {{2}}… placeholders in the question text for multiple blanks.');
    if (blanks.length > 10) errors.push('At most 10 blanks are supported.');
    content.blanks = blanks;
    content.caseSensitive = !!input.caseSensitive;
  }

  if (type === 'MATCH_FOLLOWING') {
    const pairs = (input.pairs ?? []).map((p) => ({ left: p.left.trim(), right: p.right.trim() })).filter((p) => p.left || p.right);
    if (pairs.length < 2 || pairs.length > 6) errors.push('Match the Following requires 2–6 pairs.');
    if (pairs.some((p) => !p.left || !p.right)) errors.push('Each pair needs both a left and a right item.');
    const rights = pairs.map((p) => p.right.toLowerCase());
    if (new Set(rights).size !== rights.length) errors.push('Right-column items must be unique.');
    const lefts = pairs.map((p) => p.left.toLowerCase());
    if (new Set(lefts).size !== lefts.length) errors.push('Left-column items must be unique.');
    content.pairs = pairs.map((p, i) => ({ id: `L${i + 1}`, left: p.left, rightId: `R${i + 1}`, right: p.right }));
  }

  return { content, errors };
}

export function countPlaceholders(t: string) {
  const nums = new Set([...t.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => Number(m[1])));
  return nums.size;
}

export function contentHash(type: QuestionType, c: QuestionContent) {
  const norm = (s: string | undefined | null) => (s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
  return sha256(
    JSON.stringify({
      type,
      text: norm(c.text),
      reason: norm(c.reason),
      options: (c.options ?? []).map((o) => norm(o.text)),
      pairs: (c.pairs ?? []).map((p) => [norm(p.left), norm(p.right)]),
      passage: norm(c.passage?.code),
    }),
  );
}

// ───────── Option ordering (randomisation) ─────────

export type OptionOrder = string[] | { left: string[]; right: string[] } | null;

export function defaultOptionOrder(type: QuestionType, c: QuestionContent): OptionOrder {
  if (isChoiceType(type)) return (c.options ?? []).map((o) => o.key);
  if (type === 'MATCH_FOLLOWING') return { left: (c.pairs ?? []).map((p) => p.id), right: (c.pairs ?? []).map((p) => p.rightId) };
  return null;
}

// ───────── Candidate view (never includes the answer key) ─────────

export function candidateView(type: QuestionType, c: QuestionContent, order: OptionOrder) {
  const base = { text: c.text, media: c.media ?? [] };
  if (isChoiceType(type)) {
    const byKey = new Map((c.options ?? []).map((o) => [o.key, o]));
    const keys = Array.isArray(order) ? order : (c.options ?? []).map((o) => o.key);
    return {
      ...base,
      selectionMode: c.selectionMode ?? 'SINGLE',
      options: keys.map((k) => byKey.get(k)).filter(Boolean).map((o) => ({ key: o!.key, text: o!.text, mediaId: o!.mediaId ?? null })),
      reason: type === 'ASSERTION_REASON' ? c.reason : undefined,
      passage: c.passage ? { code: c.passage.code, title: c.passage.title ?? null, body: c.passage.body } : undefined,
    };
  }
  if (type === 'MATCH_FOLLOWING') {
    const o = order && !Array.isArray(order) ? order : { left: (c.pairs ?? []).map((p) => p.id), right: (c.pairs ?? []).map((p) => p.rightId) };
    const leftById = new Map((c.pairs ?? []).map((p) => [p.id, p.left]));
    const rightById = new Map((c.pairs ?? []).map((p) => [p.rightId, p.right]));
    return {
      ...base,
      left: o.left.map((id) => ({ id, text: leftById.get(id) ?? '' })),
      right: o.right.map((id) => ({ id, text: rightById.get(id) ?? '' })),
    };
  }
  if (type === 'FILL_BLANK') return { ...base, blanksCount: (c.blanks ?? []).length };
  return base; // NUMERICAL
}

// ───────── Responses ─────────

export type Response =
  | { selected: string[] }
  | { value: string }
  | { blanks: string[] }
  | { matches: Record<string, string> };

/** Validates and normalises a candidate response. Returns null for an empty response. Throws string on invalid. */
export function normalizeResponse(type: QuestionType, c: QuestionContent, raw: unknown): Response | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'object') throw 'Response must be an object.';
  const r = raw as Record<string, unknown>;
  if (isChoiceType(type)) {
    if (!Array.isArray(r.selected)) throw 'Response must contain a "selected" array.';
    const keys = new Set((c.options ?? []).map((o) => o.key));
    const sel = [...new Set(r.selected.map((s) => String(s).toUpperCase()))];
    for (const s of sel) if (!keys.has(s)) throw `Option '${s}' does not exist.`;
    if ((c.selectionMode ?? 'SINGLE') === 'SINGLE' && sel.length > 1) throw 'Only one option can be selected.';
    return sel.length ? { selected: sel.sort() } : null;
  }
  if (type === 'NUMERICAL') {
    const v = r.value === null || r.value === undefined ? '' : String(r.value).trim();
    if (v === '') return null;
    if (v.length > 30 || !/^-?\d*\.?\d*$/.test(v) || v === '-' || v === '.' || v === '-.') throw 'Enter a valid number.';
    return { value: v };
  }
  if (type === 'FILL_BLANK') {
    if (!Array.isArray(r.blanks)) throw 'Response must contain a "blanks" array.';
    const count = (c.blanks ?? []).length;
    const blanks = Array.from({ length: count }, (_, i) => String(r.blanks && (r.blanks as unknown[])[i] != null ? (r.blanks as unknown[])[i] : '').slice(0, 200));
    return blanks.some((b) => b.trim() !== '') ? { blanks } : null;
  }
  if (type === 'MATCH_FOLLOWING') {
    if (typeof r.matches !== 'object' || r.matches === null || Array.isArray(r.matches)) throw 'Response must contain a "matches" object.';
    const lefts = new Set((c.pairs ?? []).map((p) => p.id));
    const rights = new Set((c.pairs ?? []).map((p) => p.rightId));
    const out: Record<string, string> = {};
    for (const [l, rv] of Object.entries(r.matches as Record<string, unknown>)) {
      if (!lefts.has(l)) throw `Unknown item '${l}'.`;
      if (rv === null || rv === '' || rv === undefined) continue;
      if (!rights.has(String(rv))) throw `Unknown match '${String(rv)}'.`;
      out[l] = String(rv);
    }
    return Object.keys(out).length ? { matches: out } : null;
  }
  throw 'Unsupported question type.';
}

// ───────── Evaluation ─────────

export type Outcome = 'CORRECT' | 'INCORRECT' | 'PARTIAL' | 'UNATTEMPTED';

const normText = (s: string, caseSensitive: boolean) => {
  const t = s.trim().replace(/\s+/g, ' ');
  return caseSensitive ? t : t.toLowerCase();
};

/**
 * Evaluates a response. `fraction` is the share of marks for PARTIAL outcomes (0–1).
 * Business rules: PRD §14.4 and BR-NEG-03 (partial answers never incur negatives;
 * any wrong selection in a multi-select is INCORRECT).
 */
export function evaluateResponse(type: QuestionType, c: QuestionContent, response: Response | null, partialAllowed: boolean): { outcome: Outcome; fraction: number } {
  if (!response) return { outcome: 'UNATTEMPTED', fraction: 0 };
  if (isChoiceType(type)) {
    const sel = new Set((response as { selected: string[] }).selected ?? []);
    if (sel.size === 0) return { outcome: 'UNATTEMPTED', fraction: 0 };
    const correct = new Set(c.correct ?? []);
    const wrongPicked = [...sel].some((s) => !correct.has(s));
    const rightPicked = [...sel].filter((s) => correct.has(s)).length;
    if (!wrongPicked && rightPicked === correct.size) return { outcome: 'CORRECT', fraction: 1 };
    if (!wrongPicked && partialAllowed && (c.selectionMode === 'MULTIPLE') && rightPicked > 0) return { outcome: 'PARTIAL', fraction: rightPicked / correct.size };
    return { outcome: 'INCORRECT', fraction: 0 };
  }
  if (type === 'NUMERICAL') {
    const v = Number((response as { value: string }).value);
    if (!Number.isFinite(v) || !c.answer) return { outcome: 'INCORRECT', fraction: 0 };
    const eps = 1e-9;
    return v >= c.answer.min - eps && v <= c.answer.max + eps ? { outcome: 'CORRECT', fraction: 1 } : { outcome: 'INCORRECT', fraction: 0 };
  }
  if (type === 'FILL_BLANK') {
    const given = (response as { blanks: string[] }).blanks ?? [];
    const groups = c.blanks ?? [];
    if (groups.length === 0) return { outcome: 'INCORRECT', fraction: 0 };
    const cs = !!c.caseSensitive;
    let right = 0;
    groups.forEach((alts, i) => {
      const g = normText(given[i] ?? '', cs);
      if (g && alts.some((a) => normText(a, cs) === g)) right++;
    });
    if (right === groups.length) return { outcome: 'CORRECT', fraction: 1 };
    if (right > 0 && partialAllowed) return { outcome: 'PARTIAL', fraction: right / groups.length };
    return { outcome: 'INCORRECT', fraction: 0 };
  }
  if (type === 'MATCH_FOLLOWING') {
    const m = (response as { matches: Record<string, string> }).matches ?? {};
    const pairs = c.pairs ?? [];
    if (Object.keys(m).length === 0) return { outcome: 'UNATTEMPTED', fraction: 0 };
    const right = pairs.filter((p) => m[p.id] === p.rightId).length;
    if (right === pairs.length) return { outcome: 'CORRECT', fraction: 1 };
    if (right > 0 && partialAllowed) return { outcome: 'PARTIAL', fraction: right / pairs.length };
    return { outcome: 'INCORRECT', fraction: 0 };
  }
  return { outcome: 'INCORRECT', fraction: 0 };
}

/** The answer key in display-friendly form (used in result review & admin). */
export function answerKey(type: QuestionType, c: QuestionContent) {
  if (isChoiceType(type)) return { correct: c.correct ?? [] };
  if (type === 'NUMERICAL') return { answer: c.answer };
  if (type === 'FILL_BLANK') return { blanks: c.blanks ?? [], caseSensitive: !!c.caseSensitive };
  if (type === 'MATCH_FOLLOWING') return { matches: Object.fromEntries((c.pairs ?? []).map((p) => [p.id, p.rightId])) };
  return {};
}

/** Applies an answer-key correction to content (PRD §29 #15). */
export function applyCorrectedAnswer(type: QuestionType, c: QuestionContent, corrected: unknown): QuestionContent {
  const k = (corrected ?? {}) as Record<string, unknown>;
  if (isChoiceType(type) && Array.isArray(k.correct)) return { ...c, correct: (k.correct as string[]).map((s) => s.toUpperCase()).sort() };
  if (type === 'NUMERICAL' && k.answer && typeof k.answer === 'object') return { ...c, answer: k.answer as { min: number; max: number } };
  if (type === 'FILL_BLANK' && Array.isArray(k.blanks)) return { ...c, blanks: k.blanks as string[][] };
  return c;
}
