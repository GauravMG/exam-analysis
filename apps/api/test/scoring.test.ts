import { describe, expect, it } from 'vitest';
import { buildContent, evaluateResponse, normalizeResponse, candidateView, type ContentInput } from '../src/modules/questions/types.js';
import { scoreAttempt, scoreQuestion, type ScoringQuestion, type ScoringSettings } from '../src/modules/scoring/engine.js';
import { roundUnits, toUnits } from '../src/lib/decimal.js';
import { parseNumericAnswer, parseType } from '../src/modules/imports/csv-format.js';
import { planAttemptQuestions } from '../src/modules/attempts/service.js';
import type { ExamSnapshot } from '../src/modules/exams/snapshot.js';
import type { QuestionType } from '@prisma/client';

const opts = { minOptions: 2, maxOptions: 6 };
const build = (type: QuestionType, input: Partial<ContentInput>, media = [] as never[], passage = null as never) => buildContent(type, { text: 'Q', media: [], ...input } as ContentInput, media, passage, opts);
const S: ScoringSettings = { unattemptedMarks: 0, scoreDecimals: 2, minScore: 'ALLOW_NEGATIVE', passingCriteria: 'NONE', passingValue: null };

function q(type: QuestionType, content: ReturnType<typeof build>['content'], response: unknown, marks = 2, neg = 0.5, partial = false, section = 's1'): ScoringQuestion {
  return { id: Math.random().toString(36), type, content, response: normalizeResponse(type, content, response), sectionKey: section, subjectKey: null, marksUnits: toUnits(marks), negativeUnits: toUnits(neg), partialAllowed: partial };
}

describe('content validation', () => {
  it('requires contiguous options and a valid correct key', () => {
    expect(build('SINGLE_CHOICE', { options: [{ text: 'a' }, { text: '' }, { text: 'c' }], correct: ['A'] }).errors).toContain('Options must be contiguous (no empty option between filled options).');
    expect(build('SINGLE_CHOICE', { options: [{ text: 'a' }, { text: 'b' }], correct: ['E'] }).errors.join()).toMatch(/does not match/);
    expect(build('SINGLE_CHOICE', { options: [{ text: 'a' }], correct: ['A'] }).errors.join()).toMatch(/requires 2–6 options/);
    expect(build('SINGLE_CHOICE', { options: [{ text: 'a' }, { text: 'b' }], correct: ['A', 'B'] }).errors.join()).toMatch(/exactly one/);
    expect(build('SINGLE_CHOICE', { options: [{ text: 'a' }, { text: 'A' }], correct: ['A'] }).errors.join()).toMatch(/unique/);
  });
  it('true/false has fixed options and assertion-reason defaults', () => {
    const tf = build('TRUE_FALSE', { correct: ['B'] });
    expect(tf.errors).toEqual([]);
    expect(tf.content.options!.map((o) => o.text)).toEqual(['True', 'False']);
    const ar = build('ASSERTION_REASON', { reason: 'R', correct: ['A'] });
    expect(ar.errors).toEqual([]);
    expect(ar.content.options).toHaveLength(4);
    expect(build('ASSERTION_REASON', { correct: ['A'] }).errors.join()).toMatch(/Reason text/);
  });
  it('validates numerical, fill blank and match', () => {
    expect(build('NUMERICAL', { answer: { min: 5, max: 4 } }).errors.join()).toMatch(/minimum/);
    expect(build('FILL_BLANK', { text: 'A {{1}} B {{2}}', blanks: [['x']] }).errors.join()).toMatch(/placeholder/);
    expect(build('MATCH_FOLLOWING', { pairs: [{ left: 'a', right: 'x' }, { left: 'b', right: 'x' }] }).errors.join()).toMatch(/unique/);
    expect(build('IMAGE_BASED', { options: [{ text: 'a' }, { text: 'b' }], correct: ['A'] }).errors.join()).toMatch(/image/);
  });
});

describe('evaluation per type', () => {
  const sc = build('SINGLE_CHOICE', { options: [{ text: 'a' }, { text: 'b' }, { text: 'c' }], correct: ['B'] }).content;
  const mc = build('MULTIPLE_CHOICE', { options: [{ text: '2' }, { text: '4' }, { text: '7' }, { text: '9' }, { text: '11' }], correct: ['A', 'C', 'E'] }).content;
  it('single choice: correct / wrong / unattempted', () => {
    expect(scoreQuestion(q('SINGLE_CHOICE', sc, { selected: ['B'] }), S)).toMatchObject({ outcome: 'CORRECT', awardedUnits: 20000 });
    expect(scoreQuestion(q('SINGLE_CHOICE', sc, { selected: ['A'] }), S)).toMatchObject({ outcome: 'INCORRECT', awardedUnits: -5000 });
    expect(scoreQuestion(q('SINGLE_CHOICE', sc, null), S)).toMatchObject({ outcome: 'UNATTEMPTED', awardedUnits: 0 });
    expect(() => normalizeResponse('SINGLE_CHOICE', sc, { selected: ['A', 'B'] })).toThrow();
    expect(() => normalizeResponse('SINGLE_CHOICE', sc, { selected: ['Z'] })).toThrow();
  });
  it('multiple choice: exact match, partial and any-wrong rule', () => {
    expect(scoreQuestion(q('MULTIPLE_CHOICE', mc, { selected: ['E', 'A', 'C'] }), S).outcome).toBe('CORRECT');
    expect(scoreQuestion(q('MULTIPLE_CHOICE', mc, { selected: ['A', 'C'] }), S)).toMatchObject({ outcome: 'INCORRECT', awardedUnits: -5000 });
    expect(scoreQuestion(q('MULTIPLE_CHOICE', mc, { selected: ['A', 'C'] }, 3, 1, true), S)).toMatchObject({ outcome: 'PARTIAL', awardedUnits: 20000 });
    expect(scoreQuestion(q('MULTIPLE_CHOICE', mc, { selected: ['A', 'B'] }, 3, 1, true), S)).toMatchObject({ outcome: 'INCORRECT', awardedUnits: -10000 });
    expect(scoreQuestion(q('MULTIPLE_CHOICE', mc, { selected: ['A', 'B', 'C', 'D', 'E'] }, 3, 1, true), S).outcome).toBe('INCORRECT');
  });
  it('numerical with ranges and string normalisation', () => {
    const n = build('NUMERICAL', { answer: parseNumericAnswer('12.5~0.1')! }).content;
    expect(evaluateResponse('NUMERICAL', n, normalizeResponse('NUMERICAL', n, { value: '12.50' }), false).outcome).toBe('CORRECT');
    expect(evaluateResponse('NUMERICAL', n, normalizeResponse('NUMERICAL', n, { value: '12.6' }), false).outcome).toBe('CORRECT');
    expect(evaluateResponse('NUMERICAL', n, normalizeResponse('NUMERICAL', n, { value: '12.61' }), false).outcome).toBe('INCORRECT');
    expect(normalizeResponse('NUMERICAL', n, { value: '' })).toBeNull();
    expect(() => normalizeResponse('NUMERICAL', n, { value: '1e3' })).toThrow();
    expect(parseNumericAnswer('12.4..12.6')).toEqual({ min: 12.4, max: 12.6 });
    expect(parseNumericAnswer('abc')).toBeNull();
  });
  it('fill in the blank: case-insensitive alternatives, partial', () => {
    const f = build('FILL_BLANK', { text: 'Capital {{1}} and {{2}}', blanks: [['Delhi', 'New Delhi'], ['Mumbai']] }).content;
    expect(evaluateResponse('FILL_BLANK', f, { blanks: ['  new   delhi ', 'MUMBAI'] }, false).outcome).toBe('CORRECT');
    expect(evaluateResponse('FILL_BLANK', f, { blanks: ['Delhi', 'Pune'] }, true)).toEqual({ outcome: 'PARTIAL', fraction: 0.5 });
    expect(evaluateResponse('FILL_BLANK', f, { blanks: ['Delhi', 'Pune'] }, false).outcome).toBe('INCORRECT');
    expect(normalizeResponse('FILL_BLANK', f, { blanks: ['', ' '] })).toBeNull();
  });
  it('match the following: partial pairs', () => {
    const m = build('MATCH_FOLLOWING', { pairs: [{ left: 'a', right: '1' }, { left: 'b', right: '2' }, { left: 'c', right: '3' }, { left: 'd', right: '4' }] }).content;
    expect(evaluateResponse('MATCH_FOLLOWING', m, { matches: { L1: 'R1', L2: 'R2', L3: 'R3', L4: 'R4' } }, false).outcome).toBe('CORRECT');
    expect(evaluateResponse('MATCH_FOLLOWING', m, { matches: { L1: 'R1', L2: 'R3' } }, true)).toEqual({ outcome: 'PARTIAL', fraction: 0.25 });
    expect(() => normalizeResponse('MATCH_FOLLOWING', m, { matches: { L9: 'R1' } })).toThrow();
  });
  it('candidate view never leaks the answer key and respects option order', () => {
    const v = candidateView('SINGLE_CHOICE', sc, ['C', 'A', 'B']) as { options: { key: string }[] };
    expect(v.options.map((o) => o.key)).toEqual(['C', 'A', 'B']);
    expect(JSON.stringify(v)).not.toContain('correct');
  });
});

describe('attempt scoring & formulas (PRD §25.3)', () => {
  const sc = build('SINGLE_CHOICE', { options: [{ text: 'a' }, { text: 'b' }], correct: ['A'] }).content;
  it('worked example: +2 correct, −0.25 wrong, unattempted 0 → 1.75 / 4 = 43.75%', () => {
    const s = scoreAttempt([q('SINGLE_CHOICE', sc, { selected: ['A'] }, 2, 0.5), q('SINGLE_CHOICE', sc, { selected: ['B'] }, 1, 0.25), q('SINGLE_CHOICE', sc, null, 1, 0.25)], S, { sections: {}, subjects: {} });
    expect(s).toMatchObject({ obtainedMarks: 1.75, maxMarks: 4, percentage: 43.75, positiveMarks: 2, negativeMarks: 0.25, correct: 1, incorrect: 1, unattempted: 1, attempted: 2 });
  });
  it('floor at zero and passing criteria', () => {
    const qs = [q('SINGLE_CHOICE', sc, { selected: ['B'] }), q('SINGLE_CHOICE', sc, { selected: ['B'] })];
    expect(scoreAttempt(qs, S, { sections: {}, subjects: {} }).obtainedMarks).toBe(-1);
    expect(scoreAttempt(qs, { ...S, minScore: 'FLOOR_AT_ZERO' }, { sections: {}, subjects: {} }).obtainedMarks).toBe(0);
    expect(scoreAttempt([q('SINGLE_CHOICE', sc, { selected: ['A'] })], { ...S, passingCriteria: 'PERCENTAGE', passingValue: 100 }, { sections: {}, subjects: {} }).passed).toBe(true);
    expect(scoreAttempt([q('SINGLE_CHOICE', sc, null)], { ...S, passingCriteria: 'MARKS', passingValue: 1 }, { sections: {}, subjects: {} }).passed).toBe(false);
  });
  it('rounding uses half-up per question', () => {
    expect(roundUnits(3333, 2)).toBe(3300);
    expect(roundUnits(3350, 2)).toBe(3400);
    expect(roundUnits(-3350, 2)).toBe(-3400);
    const mc = build('MULTIPLE_CHOICE', { options: [{ text: 'a' }, { text: 'b' }, { text: 'c' }, { text: 'd' }], correct: ['A', 'B', 'C'] }).content;
    expect(scoreQuestion(q('MULTIPLE_CHOICE', mc, { selected: ['A'] }, 1, 0, true), S).awardedUnits).toBe(3300);
  });
  it('section and subject breakdown sum to totals', () => {
    const qs = [q('SINGLE_CHOICE', sc, { selected: ['A'] }, 2, 0.5, false, 'x'), q('SINGLE_CHOICE', sc, { selected: ['B'] }, 2, 0.5, false, 'y')];
    const s = scoreAttempt(qs, S, { sections: { x: 'X', y: 'Y' }, subjects: {} });
    expect(s.sectionStats.map((g) => g.obtainedMarks)).toEqual([2, -0.5]);
    expect(s.sectionStats.reduce((t, g) => t + g.obtainedMarks, 0)).toBe(s.obtainedMarks);
  });
  it('answer-key corrections: correct answer, bonus, drop', () => {
    const base = q('SINGLE_CHOICE', sc, { selected: ['B'] });
    expect(scoreQuestion({ ...base, correction: { action: 'CORRECT_ANSWER', correctedAnswer: { correct: ['B'] } } }, S).outcome).toBe('CORRECT');
    expect(scoreQuestion({ ...base, correction: { action: 'BONUS' } }, S).awardedUnits).toBe(20000);
    const dropped = scoreAttempt([{ ...base, correction: { action: 'DROP' } }, q('SINGLE_CHOICE', sc, { selected: ['A'] })], S, { sections: {}, subjects: {} });
    expect(dropped).toMatchObject({ maxMarks: 2, obtainedMarks: 2, totalQuestions: 1 });
  });
});

describe('randomization (PRD §20)', () => {
  const contents = new Map<string, { type: QuestionType; content: ReturnType<typeof build>['content'] }>();
  const questions = Array.from({ length: 12 }, (_, i) => {
    const id = `qv${i}`;
    const passage = i >= 4 && i <= 6 ? { code: 'P1', title: null, body: 'x' } : undefined;
    contents.set(id, { type: 'SINGLE_CHOICE', content: { ...build('SINGLE_CHOICE', { options: [{ text: 'a' }, { text: 'b' }, { text: 'c' }, { text: 'd' }], correct: ['A'] }).content, passage } });
    return { questionVersionId: id, questionId: id, questionCode: id, type: 'SINGLE_CHOICE', sectionKey: i < 8 ? 's1' : 's2', sortOrder: i, marks: 1, negativeMarks: 0, partialAllowed: false, lockOptionOrder: i === 0, subjectId: null, subjectName: null, passageCode: passage ? 'P1' : null };
  });
  const snapshot = {
    sections: [
      { key: 's1', name: 'One', sortOrder: 1, randomizeQuestions: true, randomizeOptions: true },
      { key: 's2', name: 'Two', sortOrder: 2, randomizeQuestions: true, randomizeOptions: true },
    ],
    questions,
  } as unknown as ExamSnapshot;
  it('is deterministic per seed and differs between seeds', () => {
    const a = planAttemptQuestions(snapshot, 42, contents).map((p) => p.q.questionVersionId);
    const b = planAttemptQuestions(snapshot, 42, contents).map((p) => p.q.questionVersionId);
    const c = planAttemptQuestions(snapshot, 43, contents).map((p) => p.q.questionVersionId);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });
  it('keeps sections in order, passages contiguous and locked options fixed', () => {
    for (let seed = 1; seed < 30; seed++) {
      const plan = planAttemptQuestions(snapshot, seed, contents);
      const sections = plan.map((p) => p.q.sectionKey);
      expect(sections.indexOf('s2')).toBe(8);
      const idx = plan.map((p, i) => (p.q.passageCode ? i : -1)).filter((i) => i >= 0);
      expect(idx[2] - idx[0]).toBe(2);
      expect(plan.find((p) => p.q.questionVersionId === 'qv0')!.optionOrder).toEqual(['A', 'B', 'C', 'D']);
    }
  });
});

describe('csv helpers', () => {
  it('parses type aliases', () => {
    expect(parseType('mcq')).toBe('SINGLE_CHOICE');
    expect(parseType('Multiple Choice')).toBe('MULTIPLE_CHOICE');
    expect(parseType('MATCH THE FOLLOWING')).toBe('MATCH_FOLLOWING');
    expect(parseType('MCQS')).toBeNull();
  });
});
