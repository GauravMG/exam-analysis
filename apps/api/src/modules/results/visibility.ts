import type { Exam } from '@prisma/client';
import { readSettings } from '../exams/settings.js';

type ExamLive = Pick<Exam, 'status' | 'endAt' | 'closedAt' | 'settings' | 'resultsPublishedAt'>;

export interface Visibility {
  visible: boolean;
  mode: string;
  reason: string | null;
  availableAt: Date | null;
}

const isClosed = (e: ExamLive, now: Date) => e.status === 'CLOSED' || e.status === 'ARCHIVED' || (!!e.endAt && e.endAt <= now);

/** Result visibility (PRD §26). Mode and dates are live publication-policy fields. */
export function resultVisibility(exam: ExamLive, now = new Date()): Visibility {
  const s = readSettings(exam.settings);
  switch (s.resultVisibility) {
    case 'IMMEDIATE':
      return { visible: true, mode: 'IMMEDIATE', reason: null, availableAt: null };
    case 'AFTER_EXAM_CLOSE':
      return isClosed(exam, now)
        ? { visible: true, mode: 'AFTER_EXAM_CLOSE', reason: null, availableAt: null }
        : { visible: false, mode: 'AFTER_EXAM_CLOSE', reason: exam.endAt ? 'Result will be available after the exam closes.' : 'Result will be available after the exam closes.', availableAt: exam.endAt };
    case 'SCHEDULED': {
      const at = s.resultPublishAt ? new Date(s.resultPublishAt) : null;
      return at && at <= now
        ? { visible: true, mode: 'SCHEDULED', reason: null, availableAt: at }
        : { visible: false, mode: 'SCHEDULED', reason: 'Result will be published on the scheduled date.', availableAt: at };
    }
    case 'MANUAL':
    default:
      return exam.resultsPublishedAt
        ? { visible: true, mode: 'MANUAL', reason: null, availableAt: exam.resultsPublishedAt }
        : { visible: false, mode: 'MANUAL', reason: 'Result will be published by the exam administrator.', availableAt: null };
  }
}

/** Explanation visibility (PRD §27). */
export function explanationsVisible(exam: ExamLive, now = new Date()): boolean {
  const s = readSettings(exam.settings);
  const result = resultVisibility(exam, now);
  if (!result.visible) return false;
  switch (s.explanationVisibility) {
    case 'WITH_RESULT':
      return true;
    case 'AFTER_EXAM_CLOSE':
      return isClosed(exam, now);
    case 'AFTER_RESULT_PUBLISH': {
      const scheduled = s.resultPublishAt ? new Date(s.resultPublishAt) <= now : false;
      return !!exam.resultsPublishedAt || scheduled;
    }
    case 'NEVER':
    default:
      return false;
  }
}
