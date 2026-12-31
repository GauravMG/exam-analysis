import type { Exam, ExamStatus } from '@prisma/client';
import type { Db } from '../../lib/prisma.js';
import { fromUnits, num, toUnits } from '../../lib/decimal.js';
import { getSettings } from '../settings/service.js';
import { readSettings, type ExamSettings } from './settings.js';
import { PARTIAL_TYPES, type QuestionContent } from '../questions/types.js';

export interface SnapshotSection {
  key: string;
  name: string;
  description: string | null;
  instructions: string | null;
  subjectId: string | null;
  subjectName: string | null;
  sortOrder: number;
  randomizeQuestions: boolean;
  randomizeOptions: boolean;
}

export interface SnapshotQuestion {
  questionVersionId: string;
  questionId: string;
  questionCode: string;
  type: string;
  sectionKey: string;
  sortOrder: number;
  marks: number;
  negativeMarks: number;
  partialAllowed: boolean;
  lockOptionOrder: boolean;
  subjectId: string | null;
  subjectName: string | null;
  passageCode: string | null;
}

export interface ExamSnapshot {
  exam: { id: string; code: string; name: string; durationMinutes: number; instructions: string | null; language: string };
  settings: ExamSettings;
  sections: SnapshotSection[];
  questions: SnapshotQuestion[];
  totals: { questions: number; maxMarks: number };
}

export async function loadWorkingCopy(db: Db, examId: string) {
  return db.exam.findUniqueOrThrow({
    where: { id: examId },
    include: {
      category: true,
      sections: {
        orderBy: { sortOrder: 'asc' },
        include: {
          subject: true,
          questions: {
            orderBy: { sortOrder: 'asc' },
            include: { question: { include: { currentVersion: true, subject: true } } },
          },
        },
      },
    },
  });
}

type WorkingCopy = Awaited<ReturnType<typeof loadWorkingCopy>>;

/** Computes effective settings per question using the precedence rule (PRD §11.4). */
export function buildSnapshot(exam: WorkingCopy): ExamSnapshot {
  const settings = readSettings(exam.settings);
  const sections: SnapshotSection[] = exam.sections.map((s) => ({
    key: s.id,
    name: s.name,
    description: s.description,
    instructions: s.instructions,
    subjectId: s.subjectId,
    subjectName: s.subject?.name ?? null,
    sortOrder: s.sortOrder,
    randomizeQuestions: s.randomizeQuestions ?? settings.randomizeQuestions,
    randomizeOptions: s.randomizeOptions ?? settings.randomizeOptions,
  }));
  const questions: SnapshotQuestion[] = [];
  let maxUnits = 0;
  for (const s of exam.sections) {
    for (const eq of s.questions) {
      const v = eq.question.currentVersion;
      if (!v) continue;
      const marks =
        eq.marks !== null ? num(eq.marks) : s.defaultMarks !== null ? num(s.defaultMarks) : v.defaultMarks !== null ? num(v.defaultMarks) : settings.defaultMarks;
      const negative = settings.negativeMarkingEnabled
        ? eq.negativeMarks !== null
          ? num(eq.negativeMarks)
          : s.defaultNegativeMarks !== null
            ? num(s.defaultNegativeMarks)
            : v.defaultNegativeMarks !== null
              ? num(v.defaultNegativeMarks)
              : settings.defaultNegativeMarks
        : 0;
      const content = v.content as unknown as QuestionContent;
      maxUnits += toUnits(marks);
      questions.push({
        questionVersionId: v.id,
        questionId: eq.questionId,
        questionCode: eq.question.code,
        type: eq.question.type,
        sectionKey: s.id,
        sortOrder: eq.sortOrder,
        marks,
        negativeMarks: negative,
        partialAllowed: settings.partialMarkingEnabled && v.partialMarking && PARTIAL_TYPES.has(eq.question.type),
        lockOptionOrder: v.lockOptionOrder,
        subjectId: eq.question.subjectId ?? s.subjectId ?? null,
        subjectName: eq.question.subject?.name ?? s.subject?.name ?? null,
        passageCode: content.passage?.code ?? null,
      });
    }
  }
  return {
    exam: { id: exam.id, code: exam.code, name: exam.name, durationMinutes: exam.durationMinutes, instructions: exam.instructions, language: exam.language },
    settings,
    sections,
    questions,
    totals: { questions: questions.length, maxMarks: fromUnits(maxUnits) },
  };
}

/** Publish-time validation (PRD §12.3). Returns every failed rule. */
export async function validateForPublish(db: Db, exam: WorkingCopy): Promise<string[]> {
  const problems: string[] = [];
  const settings = readSettings(exam.settings);
  const sys = await getSettings(db);
  if (exam.sections.length === 0) problems.push('Add at least one section.');
  for (const s of exam.sections) {
    if (s.questions.length === 0) problems.push(`Section "${s.name}" has no questions.`);
    for (const eq of s.questions) {
      if (eq.question.deletedAt) problems.push(`Question ${eq.question.code} in "${s.name}" has been deleted.`);
      else if (eq.question.status !== 'ACTIVE') problems.push(`Question ${eq.question.code} in "${s.name}" is ${eq.question.status.toLowerCase()} (must be active).`);
      else if (!eq.question.currentVersion) problems.push(`Question ${eq.question.code} has no content version.`);
    }
  }
  if (exam.durationMinutes < 1 || exam.durationMinutes > 600) problems.push('Duration must be between 1 and 600 minutes.');
  if (exam.startAt && exam.endAt && exam.endAt <= exam.startAt) problems.push('End date must be after start date.');
  if (exam.endAt && exam.endAt.getTime() <= Date.now()) problems.push('End date must be in the future.');
  if (!exam.category.isActive) problems.push(`Category "${exam.category.name}" is inactive.`);
  const snap = buildSnapshot(exam);
  if (settings.passingCriteria === 'MARKS' && settings.passingValue !== null && settings.passingValue > snap.totals.maxMarks) {
    problems.push(`Passing marks (${settings.passingValue}) exceed maximum marks (${snap.totals.maxMarks}).`);
  }
  if (settings.expectedTotalQuestions !== null && settings.expectedTotalQuestions !== snap.totals.questions) {
    problems.push(`Expected ${settings.expectedTotalQuestions} questions but the exam has ${snap.totals.questions}.`);
  }
  if (!exam.isFree) {
    if (num(exam.price) <= 0) problems.push('Paid exams must have a price greater than 0.');
    if (!sys['commerce.enabled']) problems.push('Paid exams require the commerce module to be enabled.');
  }
  if (settings.certificate.enabled && settings.certificate.criteria === 'PASS' && settings.passingCriteria === 'NONE') {
    problems.push('Certificate criteria "Pass" requires passing criteria.');
  }
  if (settings.resultVisibility === 'SCHEDULED' && !settings.resultPublishAt) problems.push('Scheduled result visibility requires a publish date.');
  return problems;
}

/** Availability label for catalog cards. */
export function availability(exam: Pick<Exam, 'status' | 'startAt' | 'endAt'>, now = new Date()): 'OPEN' | 'UPCOMING' | 'CLOSED' | 'UNAVAILABLE' {
  const st: ExamStatus = exam.status;
  if (st === 'CLOSED') return 'CLOSED';
  if (st === 'ACTIVE') {
    if (exam.endAt && exam.endAt <= now) return 'CLOSED';
    return 'OPEN';
  }
  if (st === 'PUBLISHED') return 'UPCOMING';
  return 'UNAVAILABLE';
}
