/**
 * Scoring engine – pure, deterministic, fixed-point (PRD §25.3, model STANDARD).
 * All marks are handled in integer units of 1/10000.
 */
import type { QuestionType } from '@prisma/client';
import { fromUnits, round2, roundUnits } from '../../lib/decimal.js';
import { applyCorrectedAnswer, evaluateResponse, type QuestionContent, type Response } from '../questions/types.js';

export type CorrectionAction = 'CORRECT_ANSWER' | 'BONUS' | 'DROP';

export interface ScoringQuestion {
  id: string;
  type: QuestionType;
  content: QuestionContent;
  response: Response | null;
  sectionKey: string;
  subjectKey: string | null;
  marksUnits: number;
  negativeUnits: number; // magnitude; already 0 when negative marking disabled
  partialAllowed: boolean;
  correction?: { action: CorrectionAction; correctedAnswer?: unknown } | null;
}

export interface ScoringSettings {
  unattemptedMarks: number; // in marks (may be negative)
  scoreDecimals: number;
  minScore: 'ALLOW_NEGATIVE' | 'FLOOR_AT_ZERO';
  passingCriteria: 'NONE' | 'MARKS' | 'PERCENTAGE';
  passingValue: number | null;
}

export type FinalOutcome = 'CORRECT' | 'INCORRECT' | 'PARTIAL' | 'UNATTEMPTED' | 'DROPPED';

export interface QuestionScore {
  id: string;
  outcome: FinalOutcome;
  awardedUnits: number;
}

export interface GroupStats {
  key: string;
  name: string;
  totalQuestions: number;
  attempted: number;
  correct: number;
  incorrect: number;
  partial: number;
  unattempted: number;
  maxMarks: number;
  positiveMarks: number;
  negativeMarks: number;
  obtainedMarks: number;
  percentage: number;
  accuracy: number;
}

export interface ScoreSummary {
  questions: QuestionScore[];
  totalQuestions: number;
  attempted: number;
  correct: number;
  incorrect: number;
  partial: number;
  unattempted: number;
  maxMarks: number;
  positiveMarks: number;
  negativeMarks: number;
  obtainedMarks: number;
  percentage: number;
  accuracy: number;
  passed: boolean | null;
  sectionStats: GroupStats[];
  subjectStats: GroupStats[];
}

export function scoreQuestion(q: ScoringQuestion, s: ScoringSettings): QuestionScore {
  if (q.correction?.action === 'DROP') return { id: q.id, outcome: 'DROPPED', awardedUnits: 0 };
  if (q.correction?.action === 'BONUS') return { id: q.id, outcome: 'CORRECT', awardedUnits: roundUnits(q.marksUnits, s.scoreDecimals) };
  const content = q.correction?.action === 'CORRECT_ANSWER' ? applyCorrectedAnswer(q.type, q.content, q.correction.correctedAnswer) : q.content;
  const { outcome, fraction } = evaluateResponse(q.type, content, q.response, q.partialAllowed);
  let awarded = 0;
  if (outcome === 'CORRECT') awarded = q.marksUnits;
  else if (outcome === 'PARTIAL') awarded = Math.round(q.marksUnits * fraction);
  else if (outcome === 'INCORRECT') awarded = -q.negativeUnits;
  else awarded = Math.round(s.unattemptedMarks * 10000);
  return { id: q.id, outcome, awardedUnits: roundUnits(awarded, s.scoreDecimals) };
}

function emptyGroup(key: string, name: string): GroupStats & { _pos: number; _neg: number; _max: number } {
  return { key, name, totalQuestions: 0, attempted: 0, correct: 0, incorrect: 0, partial: 0, unattempted: 0, maxMarks: 0, positiveMarks: 0, negativeMarks: 0, obtainedMarks: 0, percentage: 0, accuracy: 0, _pos: 0, _neg: 0, _max: 0 };
}

export function scoreAttempt(
  questions: ScoringQuestion[],
  s: ScoringSettings,
  names: { sections: Record<string, string>; subjects: Record<string, string> },
): ScoreSummary {
  const scores = questions.map((q) => scoreQuestion(q, s));
  const sections = new Map<string, ReturnType<typeof emptyGroup>>();
  const subjects = new Map<string, ReturnType<typeof emptyGroup>>();
  const total = emptyGroup('total', 'Total');

  questions.forEach((q, i) => {
    const sc = scores[i];
    const groups = [total];
    if (!sections.has(q.sectionKey)) sections.set(q.sectionKey, emptyGroup(q.sectionKey, names.sections[q.sectionKey] ?? 'Section'));
    groups.push(sections.get(q.sectionKey)!);
    if (q.subjectKey) {
      if (!subjects.has(q.subjectKey)) subjects.set(q.subjectKey, emptyGroup(q.subjectKey, names.subjects[q.subjectKey] ?? 'Subject'));
      groups.push(subjects.get(q.subjectKey)!);
    }
    for (const g of groups) {
      if (sc.outcome === 'DROPPED') continue;
      g.totalQuestions++;
      g._max += q.marksUnits;
      if (sc.outcome === 'UNATTEMPTED') g.unattempted++;
      else g.attempted++;
      if (sc.outcome === 'CORRECT') g.correct++;
      if (sc.outcome === 'INCORRECT') g.incorrect++;
      if (sc.outcome === 'PARTIAL') g.partial++;
      if (sc.awardedUnits > 0) g._pos += sc.awardedUnits;
      if (sc.awardedUnits < 0) g._neg += -sc.awardedUnits;
    }
  });

  const finalize = (g: ReturnType<typeof emptyGroup>, applyFloor: boolean): GroupStats => {
    let obtained = g._pos - g._neg;
    if (applyFloor && s.minScore === 'FLOOR_AT_ZERO') obtained = Math.max(0, obtained);
    const { _pos, _neg, _max, ...rest } = g;
    return {
      ...rest,
      maxMarks: fromUnits(_max),
      positiveMarks: fromUnits(_pos),
      negativeMarks: fromUnits(_neg),
      obtainedMarks: fromUnits(obtained),
      percentage: _max > 0 ? round2((obtained / _max) * 100) : 0,
      accuracy: g.attempted > 0 ? round2((g.correct / g.attempted) * 100) : 0,
    };
  };

  const t = finalize(total, true);
  let passed: boolean | null = null;
  if (s.passingCriteria === 'MARKS' && s.passingValue !== null) passed = t.obtainedMarks >= s.passingValue;
  if (s.passingCriteria === 'PERCENTAGE' && s.passingValue !== null) passed = t.percentage >= s.passingValue;

  return {
    questions: scores,
    totalQuestions: t.totalQuestions,
    attempted: t.attempted,
    correct: t.correct,
    incorrect: t.incorrect,
    partial: t.partial,
    unattempted: t.unattempted,
    maxMarks: t.maxMarks,
    positiveMarks: t.positiveMarks,
    negativeMarks: t.negativeMarks,
    obtainedMarks: t.obtainedMarks,
    percentage: t.percentage,
    accuracy: t.accuracy,
    passed,
    sectionStats: [...sections.values()].map((g) => finalize(g, false)),
    subjectStats: [...subjects.values()].map((g) => finalize(g, false)),
  };
}
