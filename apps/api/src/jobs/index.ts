/**
 * In-process background jobs. Each job runs under a Postgres advisory lock so that
 * multiple API instances never process the same job concurrently (PRD §53).
 */
import { prisma, Prisma } from '../lib/prisma.js';
import { logger } from '../lib/logger.js';
import { env } from '../config/env.js';
import { audit } from '../modules/audit/service.js';
import { autoSubmitExpiredAttempts } from '../modules/attempts/service.js';
import { processOutbox, enqueueEmail } from '../modules/notifications/service.js';
import { retryFailedEvaluations } from '../modules/results/evaluate.js';
import { resultVisibility } from '../modules/results/visibility.js';
import { readSettings } from '../modules/exams/settings.js';
import { reconcilePayments } from '../modules/commerce/service.js';

const LOCK_IDS: Record<string, number> = { autoSubmit: 7001, examTransitions: 7002, outbox: 7003, resultNotifications: 7004, retryEvaluations: 7005, reconcile: 7006, cleanup: 7007 };

/**
 * Runs `fn` while holding a transaction-scoped advisory lock. The lock lives on the
 * transaction's connection and is released automatically at commit/rollback, so it can
 * never leak onto another pooled connection (session-level locks would).
 */
async function withLock(name: string, fn: () => Promise<unknown>) {
  const id = LOCK_IDS[name];
  try {
    await prisma.$transaction(
      async (tx) => {
        const rows = await tx.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(${id}) AS locked`;
        if (!rows[0]?.locked) return;
        await fn();
      },
      { timeout: 15 * 60_000, maxWait: 10_000 },
    );
  } catch (err) {
    logger.error({ err, job: name }, 'job failed');
  }
}

export async function examTransitions() {
  const now = new Date();
  const toActive = await prisma.exam.findMany({ where: { status: 'PUBLISHED', deletedAt: null, OR: [{ startAt: null }, { startAt: { lte: now } }] }, select: { id: true } });
  for (const e of toActive) {
    await prisma.exam.update({ where: { id: e.id }, data: { status: 'ACTIVE' } });
    await audit(prisma, { action: 'EXAM_STATUS_CHANGED', entityType: 'exam', entityId: e.id, actorLabel: 'system', before: { status: 'PUBLISHED' }, after: { status: 'ACTIVE', reason: 'Start time reached' } });
  }
  const toClose = await prisma.exam.findMany({ where: { status: { in: ['ACTIVE', 'PUBLISHED'] }, deletedAt: null, endAt: { lte: now } }, select: { id: true, status: true, endAt: true } });
  for (const e of toClose) {
    await prisma.exam.update({ where: { id: e.id }, data: { status: 'CLOSED', closedAt: e.endAt } });
    await audit(prisma, { action: 'EXAM_STATUS_CHANGED', entityType: 'exam', entityId: e.id, actorLabel: 'system', before: { status: e.status }, after: { status: 'CLOSED', reason: 'End time reached' } });
  }
  return { activated: toActive.length, closed: toClose.length };
}

/** Notifies candidates when results/certificates become visible (PRD §40). */
export async function resultNotifications() {
  const pending = await prisma.result.findMany({
    where: { status: 'EVALUATED', notifiedAt: null },
    include: { exam: true, user: true, attempt: { include: { certificate: true } } },
    take: 200,
    orderBy: { evaluatedAt: 'asc' },
  });
  let sent = 0;
  for (const r of pending) {
    const vis = resultVisibility(r.exam);
    if (!vis.visible) continue;
    const mode = readSettings(r.exam.settings).resultVisibility;
    await prisma.$transaction(async (tx) => {
      if (r.attempt.status === 'INVALIDATED') {
        await tx.result.update({ where: { id: r.id }, data: { notifiedAt: new Date() } });
        return;
      }
      if (mode !== 'IMMEDIATE') {
        await enqueueEmail(tx, { templateCode: 'RESULT_PUBLISHED', to: r.user.email, userId: r.userId, vars: { firstName: r.user.firstName, examName: r.exam.name, resultUrl: `${env.WEB_URL}/results/${r.attemptId}` } });
      }
      const cert = r.attempt.certificate;
      if (cert && cert.status === 'ISSUED') {
        await enqueueEmail(tx, {
          templateCode: 'CERTIFICATE_AVAILABLE',
          to: r.user.email,
          userId: r.userId,
          vars: { firstName: r.user.firstName, examName: cert.examName, certificateNo: cert.certificateNo, downloadUrl: `${env.WEB_URL}/certificates`, verifyUrl: `${env.WEB_URL}/verify/${cert.verificationCode}` },
        });
      }
      await tx.result.update({ where: { id: r.id }, data: { notifiedAt: new Date() } });
    });
    sent++;
  }
  return sent;
}

export async function cleanup() {
  const now = Date.now();
  await prisma.session.deleteMany({ where: { OR: [{ expiresAt: { lt: new Date(now - 30 * 86400_000) } }, { revokedAt: { lt: new Date(now - 30 * 86400_000) } }] } });
  await prisma.authToken.deleteMany({ where: { expiresAt: { lt: new Date(now - 7 * 86400_000) } } });
  await prisma.questionImport.updateMany({ where: { status: 'VALIDATED', expiresAt: { lt: new Date() } }, data: { status: 'EXPIRED', rows: Prisma.DbNull } });
  await prisma.questionImport.updateMany({ where: { committedAt: { lt: new Date(now - 7 * 86400_000) }, NOT: { rows: { equals: Prisma.DbNull } } }, data: { rows: Prisma.DbNull, rawRows: Prisma.DbNull } });
  await prisma.notification.deleteMany({ where: { createdAt: { lt: new Date(now - 180 * 86400_000) } } });
}

const timers: NodeJS.Timeout[] = [];

export function startJobs() {
  const every = (name: string, ms: number, fn: () => Promise<unknown>) => {
    const run = () => withLock(name, fn);
    timers.push(setInterval(run, ms));
    setTimeout(run, 2000);
  };
  every('autoSubmit', 15_000, () => autoSubmitExpiredAttempts());
  every('examTransitions', 30_000, examTransitions);
  every('outbox', 5_000, () => processOutbox());
  every('resultNotifications', 60_000, resultNotifications);
  every('retryEvaluations', 5 * 60_000, retryFailedEvaluations);
  every('reconcile', 2 * 60_000, reconcilePayments);
  every('cleanup', 60 * 60_000, cleanup);
  logger.info('background jobs started');
}

export function stopJobs() {
  for (const t of timers) clearInterval(t);
  timers.length = 0;
}
