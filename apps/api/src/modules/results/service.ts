import type { Attempt, Exam, Result } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { num } from '../../lib/decimal.js';
import { readSettings } from '../exams/settings.js';
import type { ExamSnapshot } from '../exams/snapshot.js';
import { answerKey, applyCorrectedAnswer, candidateView, type OptionOrder, type QuestionContent } from '../questions/types.js';
import { explanationsVisible, resultVisibility } from './visibility.js';

export function resultSummary(r: Result) {
  return {
    status: r.status,
    totalQuestions: r.totalQuestions,
    attempted: r.attempted,
    correct: r.correct,
    incorrect: r.incorrect,
    partial: r.partial,
    unattempted: r.unattempted,
    maxMarks: num(r.maxMarks),
    positiveMarks: num(r.positiveMarks),
    negativeMarks: num(r.negativeMarks),
    obtainedMarks: num(r.obtainedMarks),
    percentage: num(r.percentage),
    accuracy: r.attempted > 0 ? Math.round((r.correct / r.attempted) * 10000) / 100 : 0,
    passed: r.passed,
    timeTakenSeconds: r.timeTakenSeconds,
    sectionStats: r.sectionStats,
    subjectStats: r.subjectStats,
    revision: r.revision,
    evaluatedAt: r.evaluatedAt,
  };
}

export async function attemptResult(attempt: Attempt & { exam: Exam; result: Result | null }, staff = false) {
  const vis = resultVisibility(attempt.exam);
  const visible = staff || vis.visible;
  const settings = readSettings(attempt.exam.settings);
  const version = await prisma.examVersion.findUniqueOrThrow({ where: { id: attempt.examVersionId }, select: { versionNumber: true, snapshot: true } });
  const snapshot = version.snapshot as unknown as ExamSnapshot;
  const certificate = await prisma.certificate.findUnique({ where: { attemptId: attempt.id } });
  return {
    attempt: {
      id: attempt.id,
      attemptNumber: attempt.attemptNumber,
      status: attempt.status,
      submitType: attempt.submitType,
      startedAt: attempt.startedAt,
      submittedAt: attempt.submittedAt,
      deadlineAt: attempt.deadlineAt,
      examVersion: version.versionNumber,
      invalidatedReason: attempt.invalidatedReason,
    },
    exam: { id: attempt.exam.id, name: attempt.exam.name, slug: attempt.exam.slug, code: attempt.exam.code },
    visibility: { ...vis, visible },
    passingCriteria: { type: snapshot.settings.passingCriteria, value: snapshot.settings.passingValue },
    showAnswers: settings.showAnswers,
    explanationsVisible: staff || explanationsVisible(attempt.exam),
    result: visible && attempt.result && attempt.result.status === 'EVALUATED' ? resultSummary(attempt.result) : null,
    resultStatus: attempt.result?.status ?? null,
    certificate:
      visible && certificate
        ? { id: certificate.id, certificateNo: certificate.certificateNo, verificationCode: certificate.verificationCode, status: certificate.status, issuedAt: certificate.issuedAt }
        : null,
  };
}

/** Question-wise review (PRD §35). Answer key shown only if `showAnswers`; explanations per visibility. */
export async function attemptQuestionReview(attemptId: string, exam: Exam, examVersionId: string, staff = false) {
  const settings = readSettings(exam.settings);
  const showAnswers = staff || settings.showAnswers;
  const showExplanations = staff || explanationsVisible(exam);
  const [aqs, version] = await Promise.all([
    prisma.attemptQuestion.findMany({
      where: { attemptId },
      orderBy: { displayOrder: 'asc' },
      include: { questionVersion: { include: { question: { select: { type: true, code: true, difficulty: true } } } } },
    }),
    prisma.examVersion.findUniqueOrThrow({ where: { id: examVersionId }, include: { corrections: true } }),
  ]);
  const snapshot = version.snapshot as unknown as ExamSnapshot;
  const sectionName = new Map(snapshot.sections.map((s) => [s.key, s.name]));
  const corrections = new Map(version.corrections.map((c) => [c.questionVersionId, c]));
  return aqs.map((aq) => {
    const type = aq.questionVersion.question.type;
    let content = aq.questionVersion.content as unknown as QuestionContent;
    const corr = corrections.get(aq.questionVersionId);
    if (corr?.action === 'CORRECT_ANSWER') content = applyCorrectedAnswer(type, content, corr.correctedAnswer);
    const view = candidateView(type, content, aq.optionOrder as OptionOrder);
    return {
      id: aq.id,
      number: aq.displayOrder,
      sectionKey: aq.sectionKey,
      sectionName: sectionName.get(aq.sectionKey) ?? '',
      type,
      code: staff ? aq.questionVersion.question.code : undefined,
      ...view,
      response: aq.response,
      markedForReview: aq.markedForReview,
      visited: aq.visited,
      timeSpentSeconds: aq.timeSpentSeconds,
      marks: num(aq.marks),
      negativeMarks: num(aq.negativeMarks),
      outcome: aq.outcome,
      awardedMarks: aq.awardedMarks === null ? null : num(aq.awardedMarks),
      answerKey: showAnswers ? answerKey(type, content) : null,
      correction: corr ? { action: corr.action, reason: corr.reason } : null,
      explanation: showExplanations ? content.explanation ?? null : null,
      solution: showExplanations ? content.solution ?? null : null,
      reference: showExplanations ? content.reference ?? null : null,
      videoExplanationUrl: showExplanations ? content.videoExplanationUrl ?? null : null,
    };
  });
}

/** Considered result per exam for a user (PRD §21.4). */
export function consideredResult<T extends { attemptNumber: number; result: { obtainedMarks: unknown; status: string } | null; submittedAt: Date | null }>(
  attempts: T[],
  rule: 'LATEST' | 'BEST' | 'FIRST' | 'ALL',
): T | null {
  const done = attempts.filter((a) => a.result && a.result.status === 'EVALUATED');
  if (!done.length || rule === 'ALL') return null;
  if (rule === 'LATEST') return done.reduce((a, b) => (a.attemptNumber > b.attemptNumber ? a : b));
  if (rule === 'FIRST') return done.reduce((a, b) => (a.attemptNumber < b.attemptNumber ? a : b));
  return done.reduce((a, b) => (num(a.result!.obtainedMarks) >= num(b.result!.obtainedMarks) ? a : b));
}
