/**
 * Evaluates (or re-evaluates) an attempt and maintains certificates (PRD §25, §28).
 */
import { prisma } from '../../lib/prisma.js';
import { num, toUnits } from '../../lib/decimal.js';
import type { ExamSnapshot } from '../exams/snapshot.js';
import type { QuestionContent, Response } from '../questions/types.js';
import { scoreAttempt, type ScoringQuestion } from '../scoring/engine.js';
import { certificateEligible, newCertificateNumbers } from '../certificates/service.js';

export async function evaluateAttempt(attemptId: string, opts: { reason: string; actorId?: string | null }) {
  const attempt = await prisma.attempt.findUniqueOrThrow({
    where: { id: attemptId },
    include: {
      user: true,
      exam: true,
      examVersion: { include: { corrections: true } },
      questions: { orderBy: { displayOrder: 'asc' }, include: { questionVersion: { include: { question: { select: { type: true } } } } } },
      result: true,
      certificate: true,
    },
  });
  if (attempt.status === 'IN_PROGRESS') throw new Error('Cannot evaluate an attempt that is in progress.');
  const snapshot = attempt.examVersion.snapshot as unknown as ExamSnapshot;
  const s = snapshot.settings;
  const snapByVersion = new Map(snapshot.questions.map((q) => [q.questionVersionId, q]));
  const corrections = new Map(attempt.examVersion.corrections.map((c) => [c.questionVersionId, c]));

  const scoring: ScoringQuestion[] = attempt.questions.map((aq) => {
    const sq = snapByVersion.get(aq.questionVersionId);
    const corr = corrections.get(aq.questionVersionId);
    return {
      id: aq.id,
      type: aq.questionVersion.question.type,
      content: aq.questionVersion.content as unknown as QuestionContent,
      response: (aq.response as unknown as Response | null) ?? null,
      sectionKey: aq.sectionKey,
      subjectKey: sq?.subjectId ?? null,
      marksUnits: toUnits(aq.marks),
      negativeUnits: toUnits(aq.negativeMarks),
      partialAllowed: aq.partialAllowed,
      correction: corr ? { action: corr.action, correctedAnswer: corr.correctedAnswer } : null,
    };
  });
  const names = {
    sections: Object.fromEntries(snapshot.sections.map((x) => [x.key, x.name])),
    subjects: Object.fromEntries(snapshot.questions.filter((q) => q.subjectId).map((q) => [q.subjectId!, q.subjectName ?? 'Subject'])),
  };
  const summary = scoreAttempt(scoring, { unattemptedMarks: s.unattemptedMarks, scoreDecimals: s.scoreDecimals, minScore: s.minScore, passingCriteria: s.passingCriteria, passingValue: s.passingValue }, names);

  const end = Math.min((attempt.submittedAt ?? new Date()).getTime(), attempt.deadlineAt.getTime());
  const timeTaken = Math.max(0, Math.round((end - attempt.startedAt.getTime()) / 1000));
  const now = new Date();

  await prisma.$transaction(
    async (tx) => {
      const prev = attempt.result;
      let revision = prev?.revision ?? 1;
      if (prev && prev.status === 'EVALUATED') {
        await tx.resultRevision.create({
          data: {
            resultId: prev.id,
            revision: prev.revision,
            reason: opts.reason,
            createdById: opts.actorId ?? null,
            snapshot: {
              obtainedMarks: num(prev.obtainedMarks),
              maxMarks: num(prev.maxMarks),
              percentage: num(prev.percentage),
              correct: prev.correct,
              incorrect: prev.incorrect,
              partial: prev.partial,
              unattempted: prev.unattempted,
              passed: prev.passed,
              sectionStats: prev.sectionStats,
            } as never,
          },
        });
        revision = prev.revision + 1;
      }
      for (const q of summary.questions) {
        await tx.attemptQuestion.update({ where: { id: q.id }, data: { outcome: q.outcome, awardedMarks: q.awardedUnits / 10000, evaluatedAt: now } });
      }
      const data = {
        status: 'EVALUATED' as const,
        totalQuestions: summary.totalQuestions,
        attempted: summary.attempted,
        correct: summary.correct,
        incorrect: summary.incorrect,
        partial: summary.partial,
        unattempted: summary.unattempted,
        maxMarks: summary.maxMarks,
        positiveMarks: summary.positiveMarks,
        negativeMarks: summary.negativeMarks,
        obtainedMarks: summary.obtainedMarks,
        percentage: summary.percentage,
        passed: summary.passed,
        timeTakenSeconds: timeTaken,
        sectionStats: summary.sectionStats as never,
        subjectStats: summary.subjectStats as never,
        revision,
        error: null,
        evaluatedAt: now,
      };
      await tx.result.upsert({
        where: { attemptId },
        create: { attemptId, userId: attempt.userId, examId: attempt.examId, examVersionId: attempt.examVersionId, ...data },
        update: data,
      });

      // Certificates
      const eligible = certificateEligible(s, { percentage: summary.percentage, passed: summary.passed }, attempt.status);
      const cert = attempt.certificate;
      if (eligible && !cert) {
        const template = s.certificate.templateId
          ? await tx.certificateTemplate.findUnique({ where: { id: s.certificate.templateId } })
          : await tx.certificateTemplate.findFirst({ where: { isDefault: true } });
        const nums = await newCertificateNumbers(tx);
        await tx.certificate.create({
          data: {
            ...nums,
            attemptId,
            userId: attempt.userId,
            examId: attempt.examId,
            templateId: template?.id ?? null,
            recipientName: `${attempt.user.firstName} ${attempt.user.lastName ?? ''}`.trim(),
            examName: snapshot.exam.name,
            obtainedMarks: summary.obtainedMarks,
            maxMarks: summary.maxMarks,
            percentage: summary.percentage,
          },
        });
      } else if (cert) {
        if (eligible) {
          await tx.certificate.update({
            where: { id: cert.id },
            data: {
              obtainedMarks: summary.obtainedMarks,
              maxMarks: summary.maxMarks,
              percentage: summary.percentage,
              ...(cert.status === 'REVOKED' && cert.revokedReason === 'Re-evaluation' ? { status: 'ISSUED', revokedReason: null, revokedAt: null } : {}),
            },
          });
        } else if (cert.status === 'ISSUED') {
          await tx.certificate.update({ where: { id: cert.id }, data: { status: 'REVOKED', revokedReason: 'Re-evaluation', revokedAt: now } });
        }
      }
    },
    { timeout: 60000 },
  );
  return summary;
}

/** Retry job for failed evaluations (EC-34). */
export async function retryFailedEvaluations() {
  const failed = await prisma.result.findMany({ where: { status: { in: ['FAILED', 'PENDING'] }, updatedAt: { lt: new Date(Date.now() - 60_000) } }, take: 20, select: { attemptId: true } });
  for (const r of failed) {
    try {
      await evaluateAttempt(r.attemptId, { reason: 'Retry evaluation' });
    } catch (err) {
      await prisma.result.update({ where: { attemptId: r.attemptId }, data: { status: 'FAILED', error: (err as Error).message.slice(0, 500) } });
    }
  }
  return failed.length;
}
