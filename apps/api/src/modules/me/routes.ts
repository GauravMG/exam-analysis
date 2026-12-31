import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { errors } from '../../lib/errors.js';
import { num } from '../../lib/decimal.js';
import { env } from '../../config/env.js';
import { requireAuth } from '../../middleware/auth.js';
import { getSettings } from '../settings/service.js';
import { hashPassword, verifyPassword } from '../auth/passwords.js';
import { nameSchema, mobileSchema, newPasswordSchema, passwordIssues } from '../auth/validators.js';
import { auditAuth, revokeSessions, sendPasswordChangedEmail } from '../auth/service.js';
import { readSettings } from '../exams/settings.js';
import { availability } from '../exams/snapshot.js';
import { resultVisibility } from '../results/visibility.js';
import { attemptQuestionReview, attemptResult, consideredResult } from '../results/service.js';
import { certificatePdf, scorecardPdf } from '../results/pdf.js';
import type { ExamSnapshot } from '../exams/snapshot.js';

export const meRouter = Router();
meRouter.use(requireAuth);

meRouter.get('/profile', async (req, res) => {
  const u = await prisma.user.findUniqueOrThrow({ where: { id: req.auth!.user.id } });
  res.json({ data: { id: u.id, firstName: u.firstName, lastName: u.lastName, email: u.email, mobile: u.mobile, createdAt: u.createdAt, lastLoginAt: u.lastLoginAt } });
});

meRouter.patch('/profile', async (req, res) => {
  const body = z
    .object({
      firstName: nameSchema('First name'),
      lastName: z.string().trim().max(50).optional().transform((v) => v || null),
      mobile: mobileSchema,
    })
    .parse(req.body);
  const before = await prisma.user.findUniqueOrThrow({ where: { id: req.auth!.user.id } });
  if (body.mobile !== before.mobile && (await prisma.user.findUnique({ where: { mobile: body.mobile } }))) {
    throw errors.conflict('MOBILE_TAKEN', 'This mobile number is already registered.', [{ path: 'mobile', message: 'This mobile number is already registered.' }]);
  }
  const u = await prisma.user.update({ where: { id: before.id }, data: body });
  await auditAuth(req, 'PROFILE_UPDATED', u.id, { firstName: u.firstName, lastName: u.lastName, mobile: u.mobile });
  res.json({ data: { id: u.id, firstName: u.firstName, lastName: u.lastName, email: u.email, mobile: u.mobile } });
});

meRouter.post('/password', async (req, res) => {
  const body = z
    .object({ currentPassword: z.string().min(1, 'Current password is required.') })
    .and(newPasswordSchema)
    .parse({ ...req.body, password: req.body?.newPassword ?? req.body?.password });
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.auth!.user.id } });
  if (!user.passwordHash || !(await verifyPassword(body.currentPassword, user.passwordHash))) {
    throw errors.badRequest('INVALID_CURRENT_PASSWORD', 'Current password is incorrect.', [{ path: 'currentPassword', message: 'Current password is incorrect.' }]);
  }
  if (await verifyPassword(body.password, user.passwordHash)) throw errors.validation([{ path: 'newPassword', message: 'New password must be different from the current password.' }]);
  const issues = passwordIssues(body.password, { email: user.email, mobile: user.mobile });
  if (issues.length) throw errors.validation(issues.map((m) => ({ path: 'newPassword', message: m })));
  const hash = await hashPassword(body.password);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { passwordHash: hash } });
    await revokeSessions(tx, user.id, req.auth!.sessionId);
    await sendPasswordChangedEmail(tx, user);
  });
  await auditAuth(req, 'PASSWORD_CHANGED', user.id);
  res.json({ data: { ok: true } });
});

meRouter.get('/sessions', async (req, res) => {
  const sessions = await prisma.session.findMany({ where: { userId: req.auth!.user.id, revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { lastSeenAt: 'desc' } });
  res.json({ data: sessions.map((s) => ({ id: s.id, ip: s.ip, userAgent: s.userAgent, createdAt: s.createdAt, lastSeenAt: s.lastSeenAt, current: s.id === req.auth!.sessionId })) });
});

async function examSummaries(userId: string) {
  const attempts = await prisma.attempt.findMany({
    where: { userId },
    orderBy: { attemptNumber: 'asc' },
    include: { exam: { include: { category: { select: { name: true } } } }, result: true },
  });
  const entitlements = await prisma.entitlement.findMany({ where: { userId, status: 'ACTIVE' }, include: { exam: { include: { category: { select: { name: true } } } } } });
  const byExam = new Map<string, { exam: (typeof attempts)[number]['exam']; attempts: typeof attempts; purchased: boolean }>();
  for (const a of attempts) {
    if (!byExam.has(a.examId)) byExam.set(a.examId, { exam: a.exam, attempts: [], purchased: false });
    byExam.get(a.examId)!.attempts.push(a);
  }
  for (const e of entitlements) {
    if (!byExam.has(e.examId)) byExam.set(e.examId, { exam: e.exam as never, attempts: [], purchased: true });
    else byExam.get(e.examId)!.purchased = true;
  }
  return [...byExam.values()].map(({ exam, attempts: list, purchased }) => {
    const settings = readSettings(exam.settings);
    const vis = resultVisibility(exam);
    const considered = vis.visible ? consideredResult(list.filter((a) => a.status !== 'INVALIDATED'), settings.resultSelectionRule) : null;
    const used = list.filter((a) => a.status !== 'INVALIDATED').length;
    const inProgress = list.find((a) => a.status === 'IN_PROGRESS');
    return {
      exam: { id: exam.id, name: exam.name, slug: exam.slug, code: exam.code, category: exam.category?.name ?? null, durationMinutes: exam.durationMinutes, status: exam.status, availability: availability(exam), isFree: exam.isFree },
      attemptsUsed: used,
      maxAttempts: exam.maxAttempts,
      purchased,
      inProgressAttemptId: inProgress?.id ?? null,
      resultSelectionRule: settings.resultSelectionRule,
      resultVisible: vis.visible,
      considered: considered?.result
        ? { attemptId: considered.id, attemptNumber: considered.attemptNumber, obtainedMarks: num(considered.result.obtainedMarks), maxMarks: num(considered.result.maxMarks), percentage: num(considered.result.percentage), passed: considered.result.passed }
        : null,
      lastAttemptAt: list.length ? list[list.length - 1].startedAt : null,
    };
  });
}

meRouter.get('/exams', async (req, res) => {
  const data = await examSummaries(req.auth!.user.id);
  data.sort((a, b) => (b.lastAttemptAt?.getTime() ?? 0) - (a.lastAttemptAt?.getTime() ?? 0));
  res.json({ data });
});

meRouter.get('/attempts', async (req, res) => {
  const q = z.object({ status: z.enum(['IN_PROGRESS', 'SUBMITTED', 'AUTO_SUBMITTED', 'INVALIDATED']).optional(), examId: z.string().uuid().optional() }).parse(req.query);
  const attempts = await prisma.attempt.findMany({
    where: { userId: req.auth!.user.id, ...(q.status ? { status: q.status } : {}), ...(q.examId ? { examId: q.examId } : {}) },
    orderBy: { startedAt: 'desc' },
    include: { exam: true, result: true },
    take: 500,
  });
  res.json({
    data: attempts.map((a) => {
      const vis = resultVisibility(a.exam);
      const r = a.result;
      return {
        id: a.id,
        exam: { id: a.exam.id, name: a.exam.name, slug: a.exam.slug },
        attemptNumber: a.attemptNumber,
        status: a.status,
        submitType: a.submitType,
        startedAt: a.startedAt,
        deadlineAt: a.deadlineAt,
        submittedAt: a.submittedAt,
        resultVisible: vis.visible,
        resultStatus: r?.status ?? null,
        score: vis.visible && r && r.status === 'EVALUATED' ? { obtainedMarks: num(r.obtainedMarks), maxMarks: num(r.maxMarks), percentage: num(r.percentage), passed: r.passed } : null,
      };
    }),
  });
});

meRouter.get('/dashboard', async (req, res) => {
  const userId = req.auth!.user.id;
  const [summaries, inProgress, certificates, recent] = await Promise.all([
    examSummaries(userId),
    prisma.attempt.findMany({ where: { userId, status: 'IN_PROGRESS' }, include: { exam: { select: { id: true, name: true, slug: true } } } }),
    prisma.certificate.count({ where: { userId, status: 'ISSUED' } }),
    prisma.attempt.findMany({ where: { userId, status: { in: ['SUBMITTED', 'AUTO_SUBMITTED'] } }, orderBy: { submittedAt: 'desc' }, take: 5, include: { exam: true, result: true } }),
  ]);
  const attemptedIds = new Set(summaries.map((s) => s.exam.id));
  const now = new Date();
  const available = await prisma.exam.findMany({
    where: { status: 'ACTIVE', deletedAt: null, isListed: true, category: { isActive: true }, OR: [{ endAt: null }, { endAt: { gt: now } }], id: { notIn: [...attemptedIds] } },
    orderBy: [{ isFeatured: 'desc' }, { createdAt: 'desc' }],
    take: 6,
    include: { category: { select: { name: true } }, currentVersion: { select: { totalQuestions: true, maxMarks: true } } },
  });
  const visibleRecent = recent.filter((a) => resultVisibility(a.exam).visible && a.result?.status === 'EVALUATED');
  const avg = visibleRecent.length ? visibleRecent.reduce((s, a) => s + num(a.result!.percentage), 0) / visibleRecent.length : null;
  const totalAttempts = await prisma.attempt.count({ where: { userId, status: { in: ['SUBMITTED', 'AUTO_SUBMITTED'] } } });
  res.json({
    data: {
      stats: { attemptsCompleted: totalAttempts, examsTaken: summaries.filter((s) => s.attemptsUsed > 0).length, certificates, averagePercentage: avg === null ? null : Math.round(avg * 100) / 100 },
      ongoing: inProgress.map((a) => ({ attemptId: a.id, exam: a.exam, deadlineAt: a.deadlineAt, startedAt: a.startedAt })),
      available: available.map((e) => ({ id: e.id, name: e.name, slug: e.slug, category: e.category.name, durationMinutes: e.durationMinutes, totalQuestions: e.currentVersion?.totalQuestions ?? 0, isFree: e.isFree, price: num(e.price) })),
      recentResults: recent.map((a) => {
        const vis = resultVisibility(a.exam);
        return {
          attemptId: a.id,
          exam: { id: a.exam.id, name: a.exam.name, slug: a.exam.slug },
          attemptNumber: a.attemptNumber,
          submittedAt: a.submittedAt,
          resultVisible: vis.visible,
          score: vis.visible && a.result?.status === 'EVALUATED' ? { obtainedMarks: num(a.result.obtainedMarks), maxMarks: num(a.result.maxMarks), percentage: num(a.result.percentage), passed: a.result.passed } : null,
        };
      }),
      myExams: summaries.slice(0, 6),
    },
  });
});

async function ownedAttemptWithExam(id: string, userId: string) {
  const a = await prisma.attempt.findUnique({ where: { id }, include: { exam: true, result: true } });
  if (!a || a.userId !== userId) throw errors.notFound('Attempt');
  return a;
}

export const resultRouter = Router();
resultRouter.use(requireAuth);

resultRouter.get('/:id/result', async (req, res) => {
  const a = await ownedAttemptWithExam(z.string().uuid().parse(req.params.id), req.auth!.user.id);
  if (a.status === 'IN_PROGRESS') throw errors.conflict('ATTEMPT_IN_PROGRESS', 'This attempt is still in progress.');
  res.json({ data: await attemptResult(a) });
});

resultRouter.get('/:id/result/questions', async (req, res) => {
  const a = await ownedAttemptWithExam(z.string().uuid().parse(req.params.id), req.auth!.user.id);
  if (a.status === 'IN_PROGRESS') throw errors.conflict('ATTEMPT_IN_PROGRESS', 'This attempt is still in progress.');
  const vis = resultVisibility(a.exam);
  if (!vis.visible) throw errors.forbidden(vis.reason ?? 'Result not published yet.', 'RESULT_NOT_PUBLISHED');
  res.json({ data: await attemptQuestionReview(a.id, a.exam, a.examVersionId) });
});

resultRouter.get('/:id/scorecard.pdf', async (req, res) => {
  const a = await ownedAttemptWithExam(z.string().uuid().parse(req.params.id), req.auth!.user.id);
  const vis = resultVisibility(a.exam);
  if (!vis.visible || !a.result || a.result.status !== 'EVALUATED') throw errors.forbidden('Result not published yet.', 'RESULT_NOT_PUBLISHED');
  const settings = await getSettings();
  const r = a.result;
  const user = await prisma.user.findUniqueOrThrow({ where: { id: a.userId } });
  const pdf = await scorecardPdf({
    siteName: settings['site.name'],
    candidate: `${user.firstName} ${user.lastName ?? ''}`.trim(),
    email: user.email,
    examName: a.exam.name,
    examCode: a.exam.code,
    attemptNumber: a.attemptNumber,
    submittedAt: a.submittedAt,
    timeTakenSeconds: r.timeTakenSeconds,
    summary: { obtainedMarks: num(r.obtainedMarks), maxMarks: num(r.maxMarks), percentage: num(r.percentage), correct: r.correct, incorrect: r.incorrect, partial: r.partial, unattempted: r.unattempted, attempted: r.attempted, totalQuestions: r.totalQuestions, positiveMarks: num(r.positiveMarks), negativeMarks: num(r.negativeMarks), passed: r.passed },
    sections: r.sectionStats as never,
  });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="scorecard-${a.exam.code}-attempt-${a.attemptNumber}.pdf"`);
  res.send(pdf);
});

meRouter.get('/certificates', async (req, res) => {
  const certs = await prisma.certificate.findMany({ where: { userId: req.auth!.user.id }, orderBy: { issuedAt: 'desc' }, include: { exam: true } });
  res.json({
    data: certs
      .filter((c) => resultVisibility(c.exam).visible)
      .map((c) => ({
        id: c.id,
        certificateNo: c.certificateNo,
        verificationCode: c.verificationCode,
        verifyUrl: `${env.WEB_URL}/verify/${c.verificationCode}`,
        examName: c.examName,
        examSlug: c.exam.slug,
        attemptId: c.attemptId,
        obtainedMarks: num(c.obtainedMarks),
        maxMarks: num(c.maxMarks),
        percentage: num(c.percentage),
        issuedAt: c.issuedAt,
        status: c.status,
      })),
  });
});

/** Certificate PDF – owner (when result visible) or staff with certificate.read. */
export async function sendCertificatePdf(certId: string, viewer: { id: string; permissions: Set<string> }, res: import('express').Response) {
  const c = await prisma.certificate.findUnique({ where: { id: certId }, include: { exam: true, template: true } });
  if (!c) throw errors.notFound('Certificate');
  const staff = viewer.permissions.has('certificate.read') && viewer.permissions.has('admin.access');
  if (!staff && (c.userId !== viewer.id || !resultVisibility(c.exam).visible)) throw errors.notFound('Certificate');
  const settings = await getSettings();
  const tpl = c.template ?? (await prisma.certificateTemplate.findFirst({ where: { isDefault: true } }));
  const pdf = await certificatePdf({
    siteName: settings['site.name'],
    title: tpl?.title ?? 'Certificate of Achievement',
    body: tpl?.body ?? 'for successfully completing {{exam}} with a score of {{score}}/{{maxScore}} ({{percentage}}%).',
    accentColor: tpl?.accentColor ?? '#1d4ed8',
    signatoryName: tpl?.signatoryName ?? null,
    signatoryTitle: tpl?.signatoryTitle ?? null,
    showScore: tpl?.showScore ?? true,
    recipientName: c.recipientName,
    examName: c.examName,
    obtainedMarks: num(c.obtainedMarks),
    maxMarks: num(c.maxMarks),
    percentage: num(c.percentage),
    issuedAt: c.issuedAt,
    certificateNo: c.certificateNo,
    verifyUrl: `${env.WEB_URL}/verify/${c.verificationCode}`,
    revoked: c.status === 'REVOKED',
  });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${c.certificateNo}.pdf"`);
  res.send(pdf);
}

export const certificateRouter = Router();
certificateRouter.get('/verify/:code', async (req, res) => {
  const code = z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{6,40}$/).safeParse(req.params.code);
  if (!code.success) throw errors.notFound('Certificate');
  const c = await prisma.certificate.findFirst({ where: { OR: [{ verificationCode: code.data }, { certificateNo: code.data }] }, include: { template: true, exam: true } });
  if (!c || !resultVisibility(c.exam).visible) throw errors.notFound('Certificate');
  const showScore = c.template?.showScore ?? true;
  res.json({
    data: {
      certificateNo: c.certificateNo,
      status: c.status,
      recipientName: c.recipientName,
      examName: c.examName,
      issuedAt: c.issuedAt,
      revokedAt: c.revokedAt,
      score: showScore ? { obtainedMarks: num(c.obtainedMarks), maxMarks: num(c.maxMarks), percentage: num(c.percentage) } : null,
    },
  });
});
certificateRouter.get('/:id/pdf', requireAuth, async (req, res) => {
  await sendCertificatePdf(z.string().uuid().parse(req.params.id), { id: req.auth!.user.id, permissions: req.auth!.permissions }, res);
});

export type { ExamSnapshot };
