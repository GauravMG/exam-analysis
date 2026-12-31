import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { errors } from '../../lib/errors.js';
import { num } from '../../lib/decimal.js';
import { pageArgs, pageMeta, paginationSchema } from '../../lib/http.js';
import { sendCsv, toCsv } from '../../lib/csv.js';
import { env } from '../../config/env.js';
import { requirePermission } from '../../middleware/auth.js';
import { auditReq } from '../audit/service.js';
import { getSettings, settingsSchema, updateSettings } from '../settings/service.js';
import { enqueueEmail, renderTemplate, templateVariables, textToHtml } from '../notifications/service.js';
import { DEFAULT_TEMPLATES } from '../notifications/templates.js';
import { submitAttempt } from '../attempts/service.js';
import { evaluateAttempt } from '../results/evaluate.js';
import { attemptQuestionReview, attemptResult } from '../results/service.js';
import { sendCertificatePdf } from '../me/routes.js';
import { certificatePdf } from '../results/pdf.js';

// ───────── Attempts ─────────
export const adminAttemptsRouter = Router();

adminAttemptsRouter.get('/', requirePermission('attempt.read'), async (req, res) => {
  const q = paginationSchema
    .extend({
      examId: z.string().uuid().optional(),
      userId: z.string().uuid().optional(),
      status: z.enum(['IN_PROGRESS', 'SUBMITTED', 'AUTO_SUBMITTED', 'INVALIDATED']).optional(),
      q: z.string().max(100).optional(),
      from: z.string().datetime({ offset: true }).optional(),
      to: z.string().datetime({ offset: true }).optional(),
      suspicious: z.enum(['true']).optional(),
    })
    .parse(req.query);
  const where: Prisma.AttemptWhereInput = {
    ...(q.examId ? { examId: q.examId } : {}),
    ...(q.userId ? { userId: q.userId } : {}),
    ...(q.status ? { status: q.status } : {}),
    ...(q.suspicious ? { tabSwitchCount: { gt: 0 } } : {}),
    ...(q.q ? { user: { OR: [{ email: { contains: q.q, mode: 'insensitive' } }, { firstName: { contains: q.q, mode: 'insensitive' } }, { mobile: { contains: q.q } }] } } : {}),
    ...(q.from || q.to ? { startedAt: { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(q.to) } : {}) } } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.attempt.findMany({
      where,
      orderBy: { startedAt: 'desc' },
      ...pageArgs(q),
      include: { user: { select: { id: true, firstName: true, lastName: true, email: true } }, exam: { select: { id: true, name: true, code: true } }, result: true, examVersion: { select: { versionNumber: true } } },
    }),
    prisma.attempt.count({ where }),
  ]);
  res.json({
    data: rows.map((a) => ({
      id: a.id,
      user: a.user,
      exam: a.exam,
      attemptNumber: a.attemptNumber,
      version: a.examVersion.versionNumber,
      status: a.status,
      submitType: a.submitType,
      startedAt: a.startedAt,
      deadlineAt: a.deadlineAt,
      submittedAt: a.submittedAt,
      tabSwitchCount: a.tabSwitchCount,
      ip: a.ip,
      score: a.result?.status === 'EVALUATED' ? { obtainedMarks: num(a.result.obtainedMarks), maxMarks: num(a.result.maxMarks), percentage: num(a.result.percentage) } : null,
      resultStatus: a.result?.status ?? null,
    })),
    meta: pageMeta(q, total),
  });
});

adminAttemptsRouter.get('/:id', requirePermission('attempt.read'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const a = await prisma.attempt.findUnique({ where: { id }, include: { exam: true, result: { include: { revisions: { orderBy: { revision: 'desc' } } } }, user: { select: { id: true, firstName: true, lastName: true, email: true, mobile: true } }, events: { orderBy: { createdAt: 'asc' }, take: 1000 } } });
  if (!a) throw errors.notFound('Attempt');
  const summary = await attemptResult({ ...a, result: a.result }, true);
  const questions = a.status === 'IN_PROGRESS' ? [] : await attemptQuestionReview(a.id, a.exam, a.examVersionId, true);
  const live = a.status === 'IN_PROGRESS' ? await prisma.attemptQuestion.findMany({ where: { attemptId: id }, select: { displayOrder: true, visited: true, markedForReview: true, response: true, answeredAt: true }, orderBy: { displayOrder: 'asc' } }) : [];
  res.json({
    data: {
      ...summary,
      user: a.user,
      ip: a.ip,
      userAgent: a.userAgent,
      tabSwitchCount: a.tabSwitchCount,
      extendedSeconds: a.extendedSeconds,
      lastActivityAt: a.lastActivityAt,
      events: a.events,
      revisions: a.result?.revisions ?? [],
      questions,
      liveProgress: live.length ? { answered: live.filter((x) => x.response !== null).length, visited: live.filter((x) => x.visited).length, marked: live.filter((x) => x.markedForReview).length, total: live.length } : null,
    },
  });
});

adminAttemptsRouter.post('/:id/force-submit', requirePermission('attempt.manage'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const { reason } = z.object({ reason: z.string().trim().min(3, 'Reason is required.').max(500) }).parse(req.body);
  const a = await prisma.attempt.findUnique({ where: { id } });
  if (!a) throw errors.notFound('Attempt');
  if (a.status !== 'IN_PROGRESS') throw errors.conflict('ATTEMPT_LOCKED', 'This attempt is not in progress.');
  await submitAttempt(id, { type: 'AUTO_ADMIN', clientToken: null, items: [], meta: { ip: req.ip ?? null, userAgent: null }, system: true, reason, actorId: req.auth!.user.id });
  await auditReq(req)({ action: 'ATTEMPT_FORCE_SUBMITTED', entityType: 'attempt', entityId: id, after: { reason } });
  res.json({ data: { ok: true } });
});

adminAttemptsRouter.post('/:id/extend', requirePermission('attempt.manage'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const { minutes, reason } = z.object({ minutes: z.number().int().min(1).max(240), reason: z.string().trim().min(3).max(500) }).parse(req.body);
  const updated = await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ status: string; deadline_at: Date }[]>`SELECT status, deadline_at FROM attempts WHERE id = ${id}::uuid FOR UPDATE`;
    if (!rows[0]) throw errors.notFound('Attempt');
    if (rows[0].status !== 'IN_PROGRESS') throw errors.conflict('ATTEMPT_LOCKED', 'Only in-progress attempts can be extended.');
    const a = await tx.attempt.update({ where: { id }, data: { deadlineAt: new Date(rows[0].deadline_at.getTime() + minutes * 60_000), extendedSeconds: { increment: minutes * 60 } } });
    await tx.attemptEvent.create({ data: { attemptId: id, type: 'TIME_EXTENDED', meta: { minutes, reason, by: req.auth!.user.id } } });
    return a;
  });
  await auditReq(req)({ action: 'ATTEMPT_EXTENDED', entityType: 'attempt', entityId: id, after: { minutes, reason, deadlineAt: updated.deadlineAt } });
  res.json({ data: { deadlineAt: updated.deadlineAt } });
});

adminAttemptsRouter.post('/:id/invalidate', requirePermission('attempt.manage'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const { reason } = z.object({ reason: z.string().trim().min(3, 'Reason is required.').max(500) }).parse(req.body);
  const a = await prisma.attempt.findUnique({ where: { id }, include: { certificate: true } });
  if (!a) throw errors.notFound('Attempt');
  if (a.status === 'INVALIDATED') throw errors.conflict('ALREADY_INVALIDATED', 'Attempt already invalidated.');
  await prisma.$transaction(async (tx) => {
    await tx.attempt.update({ where: { id }, data: { status: 'INVALIDATED', invalidatedReason: reason, lockedAt: a.lockedAt ?? new Date(), submittedAt: a.submittedAt ?? new Date(), activeClientToken: null } });
    if (a.certificate && a.certificate.status === 'ISSUED') await tx.certificate.update({ where: { id: a.certificate.id }, data: { status: 'REVOKED', revokedReason: `Attempt invalidated: ${reason}`, revokedAt: new Date() } });
    await tx.attemptEvent.create({ data: { attemptId: id, type: 'INVALIDATED', meta: { reason, by: req.auth!.user.id } } });
  });
  await auditReq(req)({ action: 'ATTEMPT_INVALIDATED', entityType: 'attempt', entityId: id, before: { status: a.status }, after: { reason } });
  res.json({ data: { ok: true } });
});

adminAttemptsRouter.post('/:id/reevaluate', requirePermission('result.modify'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const { reason } = z.object({ reason: z.string().trim().min(3).max(500) }).parse(req.body);
  const summary = await evaluateAttempt(id, { reason, actorId: req.auth!.user.id });
  await auditReq(req)({ action: 'RESULT_REEVALUATED', entityType: 'attempt', entityId: id, after: { reason, obtainedMarks: summary.obtainedMarks } });
  res.json({ data: { obtainedMarks: summary.obtainedMarks, percentage: summary.percentage } });
});

// ───────── Certificates ─────────
export const adminCertificatesRouter = Router();

adminCertificatesRouter.get('/', requirePermission('certificate.read'), async (req, res) => {
  const q = paginationSchema.extend({ q: z.string().max(100).optional(), status: z.enum(['ISSUED', 'REVOKED']).optional(), examId: z.string().uuid().optional() }).parse(req.query);
  const where: Prisma.CertificateWhereInput = {
    ...(q.status ? { status: q.status } : {}),
    ...(q.examId ? { examId: q.examId } : {}),
    ...(q.q ? { OR: [{ certificateNo: { contains: q.q, mode: 'insensitive' } }, { verificationCode: { contains: q.q.toUpperCase() } }, { recipientName: { contains: q.q, mode: 'insensitive' } }, { examName: { contains: q.q, mode: 'insensitive' } }] } : {}),
  };
  const [rows, total] = await Promise.all([prisma.certificate.findMany({ where, orderBy: { issuedAt: 'desc' }, ...pageArgs(q), include: { user: { select: { email: true } } } }), prisma.certificate.count({ where })]);
  res.json({ data: rows.map((c) => ({ ...c, obtainedMarks: num(c.obtainedMarks), maxMarks: num(c.maxMarks), percentage: num(c.percentage), verifyUrl: `${env.WEB_URL}/verify/${c.verificationCode}` })), meta: pageMeta(q, total) });
});

adminCertificatesRouter.get('/:id/pdf', requirePermission('certificate.read'), async (req, res) => {
  await sendCertificatePdf(z.string().uuid().parse(req.params.id), { id: req.auth!.user.id, permissions: req.auth!.permissions }, res);
});

adminCertificatesRouter.post('/:id/revoke', requirePermission('certificate.manage'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const { reason } = z.object({ reason: z.string().trim().min(3, 'Reason is required.').max(500) }).parse(req.body);
  const c = await prisma.certificate.update({ where: { id }, data: { status: 'REVOKED', revokedReason: reason, revokedAt: new Date() } });
  await auditReq(req)({ action: 'CERTIFICATE_REVOKED', entityType: 'certificate', entityId: id, after: { reason, certificateNo: c.certificateNo } });
  res.json({ data: c });
});

adminCertificatesRouter.post('/:id/restore', requirePermission('certificate.manage'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const c = await prisma.certificate.findUniqueOrThrow({ where: { id }, include: { attempt: true } });
  if (c.attempt.status === 'INVALIDATED') throw errors.conflict('ATTEMPT_INVALIDATED', 'The attempt was invalidated; the certificate cannot be restored.');
  const updated = await prisma.certificate.update({ where: { id }, data: { status: 'ISSUED', revokedReason: null, revokedAt: null } });
  await auditReq(req)({ action: 'CERTIFICATE_RESTORED', entityType: 'certificate', entityId: id });
  res.json({ data: updated });
});

export const adminCertificateTemplatesRouter = Router();
const templateSchema = z.object({
  name: z.string().trim().min(2).max(80),
  title: z.string().trim().min(2).max(80),
  body: z.string().trim().min(5).max(1000),
  signatoryName: z.string().trim().max(80).nullish(),
  signatoryTitle: z.string().trim().max(80).nullish(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a hex colour like #1d4ed8.').default('#1d4ed8'),
  showScore: z.boolean().default(true),
  isDefault: z.boolean().default(false),
});

adminCertificateTemplatesRouter.get('/', requirePermission('certificate.read'), async (_req, res) => {
  res.json({ data: await prisma.certificateTemplate.findMany({ orderBy: { createdAt: 'asc' }, include: { _count: { select: { certificates: true } } } }) });
});

adminCertificateTemplatesRouter.post('/', requirePermission('certificate.manage'), async (req, res) => {
  const body = templateSchema.parse(req.body);
  const t = await prisma.$transaction(async (tx) => {
    if (body.isDefault) await tx.certificateTemplate.updateMany({ data: { isDefault: false } });
    return tx.certificateTemplate.create({ data: body });
  });
  await auditReq(req)({ action: 'CERTIFICATE_TEMPLATE_CREATED', entityType: 'certificate_template', entityId: t.id, after: body });
  res.status(201).json({ data: t });
});

adminCertificateTemplatesRouter.patch('/:id', requirePermission('certificate.manage'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const body = templateSchema.partial().parse(req.body);
  const before = await prisma.certificateTemplate.findUniqueOrThrow({ where: { id } });
  const t = await prisma.$transaction(async (tx) => {
    if (body.isDefault) await tx.certificateTemplate.updateMany({ where: { id: { not: id } }, data: { isDefault: false } });
    return tx.certificateTemplate.update({ where: { id }, data: body });
  });
  await auditReq(req)({ action: 'TEMPLATE_UPDATED', entityType: 'certificate_template', entityId: id, before, after: body });
  res.json({ data: t });
});

adminCertificateTemplatesRouter.post('/preview', requirePermission('certificate.read'), async (req, res) => {
  const body = templateSchema.parse(req.body);
  const settings = await getSettings();
  const pdf = await certificatePdf({
    siteName: settings['site.name'],
    ...body,
    signatoryName: body.signatoryName ?? null,
    signatoryTitle: body.signatoryTitle ?? null,
    recipientName: 'Aarav Sharma',
    examName: 'SSC CGL Mock Test – 2025 Batch 1',
    obtainedMarks: 142.5,
    maxMarks: 200,
    percentage: 71.25,
    issuedAt: new Date(),
    certificateNo: 'CERT-PREVIEW-0000',
    verifyUrl: `${env.WEB_URL}/verify/PREVIEW`,
    revoked: false,
  });
  res.setHeader('Content-Type', 'application/pdf');
  res.send(pdf);
});

// ───────── Notifications ─────────
export const adminNotificationsRouter = Router();

adminNotificationsRouter.get('/templates', requirePermission('notification.manage'), async (_req, res) => {
  res.json({ data: await prisma.notificationTemplate.findMany({ orderBy: { code: 'asc' } }) });
});

adminNotificationsRouter.patch('/templates/:code', requirePermission('notification.manage'), async (req, res) => {
  const code = String(req.params.code);
  const body = z.object({ subject: z.string().trim().min(2).max(200), bodyText: z.string().trim().min(5).max(10000), isActive: z.boolean().optional() }).parse(req.body);
  const tpl = await prisma.notificationTemplate.findUnique({ where: { code } });
  if (!tpl) throw errors.notFound('Template');
  const unknown = [...templateVariables(body.subject), ...templateVariables(body.bodyText)].filter((v) => !tpl.variables.includes(v));
  if (unknown.length) throw errors.validation([{ path: 'bodyText', message: `Unknown variable(s): ${[...new Set(unknown)].join(', ')}. Allowed: ${tpl.variables.join(', ')}` }]);
  if (tpl.isSystem && body.isActive === false) throw errors.conflict('SYSTEM_TEMPLATE', 'Security emails (password setup/reset) cannot be disabled.');
  const updated = await prisma.notificationTemplate.update({ where: { code }, data: body });
  await auditReq(req)({ action: 'TEMPLATE_UPDATED', entityType: 'notification_template', entityId: code, before: { subject: tpl.subject, bodyText: tpl.bodyText, isActive: tpl.isActive }, after: body });
  res.json({ data: updated });
});

adminNotificationsRouter.post('/templates/:code/reset', requirePermission('notification.manage'), async (req, res) => {
  const def = DEFAULT_TEMPLATES.find((t) => t.code === req.params.code);
  if (!def) throw errors.notFound('Template');
  const updated = await prisma.notificationTemplate.update({ where: { code: def.code }, data: { subject: def.subject, bodyText: def.bodyText, isActive: true } });
  await auditReq(req)({ action: 'TEMPLATE_RESET', entityType: 'notification_template', entityId: def.code });
  res.json({ data: updated });
});

adminNotificationsRouter.post('/templates/:code/preview', requirePermission('notification.manage'), async (req, res) => {
  const body = z.object({ subject: z.string(), bodyText: z.string() }).parse(req.body);
  const settings = await getSettings();
  const sample: Record<string, string> = {
    firstName: 'Aarav', siteName: settings['site.name'], supportEmail: settings['site.supportEmail'], setupUrl: `${env.WEB_URL}/set-password?token=SAMPLE`, resetUrl: `${env.WEB_URL}/reset-password?token=SAMPLE`,
    expiresHours: '48', expiresMinutes: '30', time: new Date().toUTCString(), examName: 'SSC CGL Mock Test', resultUrl: `${env.WEB_URL}/results/sample`, certificateNo: 'CERT-2026-SAMPLE',
    downloadUrl: `${env.WEB_URL}/certificates`, verifyUrl: `${env.WEB_URL}/verify/SAMPLE`, subject: 'Important update', message: 'The exam window has been extended by one day.', orderNo: 'ORD-2026-000001', amount: '₹199.00', invoiceUrl: `${env.WEB_URL}/purchases`, retryUrl: `${env.WEB_URL}/exams/sample`,
  };
  const text = renderTemplate(body.bodyText, sample);
  res.json({ data: { subject: renderTemplate(body.subject, sample), bodyText: text, bodyHtml: textToHtml(text, settings['site.name']) } });
});

adminNotificationsRouter.post('/templates/:code/test', requirePermission('notification.manage'), async (req, res) => {
  const code = String(req.params.code);
  const { to } = z.object({ to: z.string().email().optional() }).parse(req.body ?? {});
  await enqueueEmail(prisma, { templateCode: code, to: to ?? req.auth!.user.email, userId: req.auth!.user.id, vars: { firstName: req.auth!.user.firstName, examName: 'Sample Exam', subject: 'Test email', message: 'This is a test message.', setupUrl: `${env.WEB_URL}/set-password?token=TEST`, resetUrl: `${env.WEB_URL}/reset-password?token=TEST`, expiresHours: 48, expiresMinutes: 30 } });
  res.json({ data: { ok: true } });
});

adminNotificationsRouter.get('/', requirePermission('notification.manage'), async (req, res) => {
  const q = paginationSchema.extend({ status: z.enum(['PENDING', 'SENT', 'FAILED', 'SKIPPED']).optional(), q: z.string().max(100).optional() }).parse(req.query);
  const where: Prisma.NotificationWhereInput = { ...(q.status ? { status: q.status } : {}), ...(q.q ? { OR: [{ toAddress: { contains: q.q, mode: 'insensitive' } }, { subject: { contains: q.q, mode: 'insensitive' } }] } : {}) };
  const [rows, total] = await Promise.all([
    prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, ...pageArgs(q), select: { id: true, toAddress: true, templateCode: true, subject: true, status: true, attempts: true, lastError: true, createdAt: true, sentAt: true, scheduledAt: true } }),
    prisma.notification.count({ where }),
  ]);
  res.json({ data: rows, meta: pageMeta(q, total) });
});

adminNotificationsRouter.post('/:id/retry', requirePermission('notification.manage'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const n = await prisma.notification.update({ where: { id }, data: { status: 'PENDING', scheduledAt: new Date(), attempts: 0, lastError: null } });
  await auditReq(req)({ action: 'NOTIFICATION_RETRIED', entityType: 'notification', entityId: id });
  res.json({ data: n });
});

// ───────── Audit logs ─────────
export const adminAuditRouter = Router();
adminAuditRouter.get('/', requirePermission('audit.read'), async (req, res) => {
  const q = paginationSchema
    .extend({
      action: z.string().max(60).optional(),
      entityType: z.string().max(40).optional(),
      entityId: z.string().max(60).optional(),
      actorId: z.string().uuid().optional(),
      q: z.string().max(100).optional(),
      from: z.string().datetime({ offset: true }).optional(),
      to: z.string().datetime({ offset: true }).optional(),
      format: z.enum(['json', 'csv']).default('json'),
    })
    .parse(req.query);
  const where: Prisma.AuditLogWhereInput = {
    ...(q.action ? { action: { contains: q.action.toUpperCase() } } : {}),
    ...(q.entityType ? { entityType: q.entityType } : {}),
    ...(q.entityId ? { entityId: q.entityId } : {}),
    ...(q.actorId ? { actorId: q.actorId } : {}),
    ...(q.q ? { actorLabel: { contains: q.q, mode: 'insensitive' } } : {}),
    ...(q.from || q.to ? { createdAt: { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(q.to) } : {}) } } : {}),
  };
  if (q.format === 'csv') {
    const rows = await prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, take: 50000 });
    return sendCsv(res, 'audit-logs.csv', toCsv(rows as never, ['createdAt', 'actorLabel', 'action', 'entityType', 'entityId', 'ip', 'userAgent', 'before', 'after']));
  }
  const [rows, total] = await Promise.all([prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, ...pageArgs(q) }), prisma.auditLog.count({ where })]);
  res.json({ data: rows, meta: pageMeta(q, total) });
});

// ───────── Settings ─────────
export const adminSettingsRouter = Router();
adminSettingsRouter.get('/', requirePermission('settings.manage'), async (_req, res) => {
  res.json({ data: await getSettings() });
});
adminSettingsRouter.put('/', requirePermission('settings.manage'), async (req, res) => {
  const patch = settingsSchema.partial().parse(req.body);
  for (const k of Object.keys(req.body ?? {})) if (!(k in settingsSchema.shape)) throw errors.validation([{ path: k, message: 'Unknown setting.' }]);
  let r;
  try {
    r = await updateSettings(patch, req.auth!.user.id);
  } catch (e) {
    throw errors.validation([{ path: 'question.minOptions', message: (e as Error).message }]);
  }
  await auditReq(req)({ action: 'SETTINGS_UPDATED', entityType: 'settings', before: r.before, after: r.after });
  res.json({ data: await getSettings() });
});

// ───────── Contact messages ─────────
export const adminContactRouter = Router();
adminContactRouter.get('/', requirePermission('contact.read'), async (req, res) => {
  const q = paginationSchema.extend({ status: z.enum(['NEW', 'RESOLVED']).optional() }).parse(req.query);
  const where = q.status ? { status: q.status } : {};
  const [rows, total] = await Promise.all([prisma.contactMessage.findMany({ where, orderBy: { createdAt: 'desc' }, ...pageArgs(q) }), prisma.contactMessage.count({ where })]);
  res.json({ data: rows, meta: pageMeta(q, total) });
});
adminContactRouter.patch('/:id', requirePermission('contact.read'), async (req, res) => {
  const { status } = z.object({ status: z.enum(['NEW', 'RESOLVED']) }).parse(req.body);
  const m = await prisma.contactMessage.update({ where: { id: z.string().uuid().parse(req.params.id) }, data: { status } });
  res.json({ data: m });
});
