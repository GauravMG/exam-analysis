/**
 * Exam engine – server side (PRD §17–§24).
 * The server is the source of truth for time, question order, responses and submission.
 */
import type { Attempt, Prisma, QuestionType, SubmitType } from '@prisma/client';
import { prisma, Prisma as PrismaNS, type Db, type Tx } from '../../lib/prisma.js';
import { errors } from '../../lib/errors.js';
import { randomInt32, randomToken } from '../../lib/crypto.js';
import { mulberry32, shuffle } from '../../lib/prng.js';
import { num } from '../../lib/decimal.js';
import { logger } from '../../lib/logger.js';
import { getSettings } from '../settings/service.js';
import { candidateView, defaultOptionOrder, normalizeResponse, SHUFFLEABLE_TYPES, type OptionOrder, type QuestionContent } from '../questions/types.js';
import type { ExamSnapshot, SnapshotQuestion } from '../exams/snapshot.js';
import { readSettings } from '../exams/settings.js';
import { evaluateAttempt } from '../results/evaluate.js';
import { hasActiveEntitlement } from '../commerce/entitlements.js';

export const ACTIVE_STATUSES = ['IN_PROGRESS'] as const;
const MIN_START_SECONDS = 60;

export interface ClientMeta {
  ip: string | null;
  userAgent: string | null;
}

async function lockKey(tx: Tx, key: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
}

/** Row-locks the attempt (serialises saves vs submission) and returns it via Prisma (camelCase fields). */
async function lockAttemptRow(tx: Tx, attemptId: string): Promise<Attempt | null> {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM attempts WHERE id = ${attemptId}::uuid FOR UPDATE`;
  if (!rows[0]) return null;
  return tx.attempt.findUnique({ where: { id: attemptId } });
}

/** Why the user can or cannot start the exam right now (used by catalog + start). */
export async function startEligibility(db: Db, userId: string, examId: string) {
  const exam = await db.exam.findUnique({ where: { id: examId }, include: { category: true } });
  if (!exam || exam.deletedAt) return { ok: false as const, code: 'NOT_FOUND', reason: 'Exam not found.' };
  const now = new Date();
  const inProgress = await db.attempt.findFirst({ where: { userId, examId, status: 'IN_PROGRESS' } });
  const used = await db.attempt.count({ where: { userId, examId, status: { not: 'INVALIDATED' } } });
  const base = { exam, attemptsUsed: used, inProgressAttemptId: inProgress?.id ?? null };
  if (inProgress) return { ...base, ok: true as const, resume: true };
  if (exam.status === 'PUBLISHED' || (exam.status === 'ACTIVE' && exam.startAt && exam.startAt > now)) {
    return { ...base, ok: false as const, code: 'EXAM_NOT_OPEN', reason: exam.startAt ? `This exam opens on ${exam.startAt.toISOString()}.` : 'This exam is not open yet.' };
  }
  if (exam.status !== 'ACTIVE' || (exam.endAt && exam.endAt <= now)) return { ...base, ok: false as const, code: 'EXAM_NOT_OPEN', reason: 'This exam has closed.' };
  if (!exam.currentVersionId) return { ...base, ok: false as const, code: 'EXAM_NOT_OPEN', reason: 'This exam is not available.' };
  if (!exam.category.isActive) return { ...base, ok: false as const, code: 'EXAM_NOT_OPEN', reason: 'This exam is currently unavailable.' };
  const settings = readSettings(exam.settings);
  if (settings.endBehavior === 'CUT_OFF_AT_END' && exam.endAt && exam.endAt.getTime() - now.getTime() < MIN_START_SECONDS * 1000) {
    return { ...base, ok: false as const, code: 'EXAM_NOT_OPEN', reason: 'This exam closes in less than a minute and can no longer be started.' };
  }
  if (exam.maxAttempts !== null && used >= exam.maxAttempts) {
    return { ...base, ok: false as const, code: 'MAX_ATTEMPTS_REACHED', reason: `Attempt limit reached (${used}/${exam.maxAttempts}).` };
  }
  if (!exam.isFree && !(await hasActiveEntitlement(db, userId, examId))) {
    return { ...base, ok: false as const, code: 'NOT_ENTITLED', reason: 'Purchase this exam to attempt it.' };
  }
  return { ...base, ok: true as const, resume: false };
}

/** Builds per-attempt order (PRD §20.2): sections fixed, questions & options shuffled per config, passages contiguous. */
export function planAttemptQuestions(snapshot: ExamSnapshot, seed: number, contents: Map<string, { type: QuestionType; content: QuestionContent }>) {
  const rand = mulberry32(seed);
  const out: { q: SnapshotQuestion; displayOrder: number; optionOrder: OptionOrder }[] = [];
  let order = 0;
  for (const section of [...snapshot.sections].sort((a, b) => a.sortOrder - b.sortOrder)) {
    const qs = snapshot.questions.filter((q) => q.sectionKey === section.key).sort((a, b) => a.sortOrder - b.sortOrder);
    // group by passage to keep comprehension questions contiguous
    const groups: SnapshotQuestion[][] = [];
    const byPassage = new Map<string, SnapshotQuestion[]>();
    for (const q of qs) {
      if (q.passageCode) {
        if (!byPassage.has(q.passageCode)) {
          const g: SnapshotQuestion[] = [];
          byPassage.set(q.passageCode, g);
          groups.push(g);
        }
        byPassage.get(q.passageCode)!.push(q);
      } else groups.push([q]);
    }
    const orderedGroups = section.randomizeQuestions ? shuffle(groups, rand) : groups;
    for (const g of orderedGroups) {
      const inner = section.randomizeQuestions && g.length > 1 ? shuffle(g, rand) : g;
      for (const q of inner) {
        const c = contents.get(q.questionVersionId)!;
        let optionOrder = defaultOptionOrder(c.type, c.content);
        if (c.type === 'MATCH_FOLLOWING' && optionOrder && !Array.isArray(optionOrder)) {
          optionOrder = { left: section.randomizeOptions ? shuffle(optionOrder.left, rand) : optionOrder.left, right: shuffle(optionOrder.right, rand) };
        } else if (Array.isArray(optionOrder) && section.randomizeOptions && SHUFFLEABLE_TYPES.has(c.type) && !q.lockOptionOrder) {
          optionOrder = shuffle(optionOrder, rand);
        }
        out.push({ q, displayOrder: ++order, optionOrder });
      }
    }
  }
  return out;
}

export async function startAttempt(userId: string, examId: string, meta: ClientMeta) {
  return prisma.$transaction(
    async (tx) => {
      await lockKey(tx, `attempt-start:${userId}:${examId}`);
      const elig = await startEligibility(tx, userId, examId);
      if (elig.ok && elig.resume) return { attemptId: elig.inProgressAttemptId!, resumed: true };
      if (!elig.ok) {
        if (elig.code === 'NOT_FOUND') throw errors.notFound('Exam');
        if (elig.code === 'NOT_ENTITLED') throw errors.forbidden(elig.reason, 'NOT_ENTITLED');
        throw errors.conflict(elig.code, elig.reason);
      }
      const exam = elig.exam;
      const version = await tx.examVersion.findUniqueOrThrow({ where: { id: exam.currentVersionId! } });
      const snapshot = version.snapshot as unknown as ExamSnapshot;
      const versions = await tx.questionVersion.findMany({ where: { id: { in: snapshot.questions.map((q) => q.questionVersionId) } }, include: { question: { select: { type: true } } } });
      const contents = new Map(versions.map((v) => [v.id, { type: v.question.type, content: v.content as unknown as QuestionContent }]));
      const seed = randomInt32();
      const startedAt = new Date();
      let deadline = startedAt.getTime() + snapshot.exam.durationMinutes * 60_000;
      if (snapshot.settings.endBehavior === 'CUT_OFF_AT_END' && exam.endAt) deadline = Math.min(deadline, exam.endAt.getTime());
      const last = await tx.attempt.aggregate({ where: { userId, examId }, _max: { attemptNumber: true } });
      const attempt = await tx.attempt.create({
        data: {
          userId,
          examId,
          examVersionId: version.id,
          attemptNumber: (last._max.attemptNumber ?? 0) + 1,
          seed,
          startedAt,
          deadlineAt: new Date(deadline),
          ip: meta.ip,
          userAgent: meta.userAgent,
        },
      });
      const plan = planAttemptQuestions(snapshot, seed, contents);
      await tx.attemptQuestion.createMany({
        data: plan.map((p) => ({
          attemptId: attempt.id,
          questionVersionId: p.q.questionVersionId,
          sectionKey: p.q.sectionKey,
          displayOrder: p.displayOrder,
          optionOrder: (p.optionOrder ?? undefined) as never,
          marks: p.q.marks,
          negativeMarks: p.q.negativeMarks,
          partialAllowed: p.q.partialAllowed,
        })),
      });
      await tx.attemptEvent.create({ data: { attemptId: attempt.id, type: 'STARTED', ip: meta.ip, userAgent: meta.userAgent, meta: { versionNumber: version.versionNumber } } });
      return { attemptId: attempt.id, resumed: false };
    },
    { timeout: 30000 },
  );
}

export async function getOwnedAttempt(attemptId: string, userId: string) {
  const a = await prisma.attempt.findUnique({ where: { id: attemptId } });
  if (!a || a.userId !== userId) throw errors.notFound('Attempt');
  return a;
}

/** Auto-submits an attempt whose deadline (+grace) has passed. Returns true if it did. */
export async function autoSubmitIfExpired(attempt: Pick<Attempt, 'id' | 'status' | 'deadlineAt'>) {
  if (attempt.status !== 'IN_PROGRESS') return false;
  const grace = (await getSettings())['exam.saveGraceSeconds'] * 1000;
  if (Date.now() <= attempt.deadlineAt.getTime() + grace) return false;
  await submitAttempt(attempt.id, { type: 'AUTO_TIMEOUT', clientToken: null, items: [], meta: { ip: null, userAgent: null }, system: true });
  return true;
}

export async function claimAttempt(attemptId: string, userId: string, meta: ClientMeta) {
  const a = await getOwnedAttempt(attemptId, userId);
  if (await autoSubmitIfExpired(a)) throw errors.conflict('ATTEMPT_LOCKED', 'This exam has already been submitted.');
  if (a.status !== 'IN_PROGRESS') throw errors.conflict('ATTEMPT_LOCKED', 'This exam has already been submitted.');
  const token = randomToken(18);
  await prisma.$transaction([
    prisma.attempt.update({ where: { id: a.id }, data: { activeClientToken: token, lastActivityAt: new Date() } }),
    prisma.attemptEvent.create({
      data: { attemptId: a.id, type: 'CLIENT_CLAIMED', ip: meta.ip, userAgent: meta.userAgent, meta: { previousClient: !!a.activeClientToken, ipChanged: !!a.ip && a.ip !== meta.ip } },
    }),
  ]);
  return { clientToken: token };
}

export async function attemptPayload(attemptId: string, userId: string) {
  let a = await getOwnedAttempt(attemptId, userId);
  if (await autoSubmitIfExpired(a)) a = await getOwnedAttempt(attemptId, userId);
  const [exam, version, aqs, sys] = await Promise.all([
    prisma.exam.findUniqueOrThrow({ where: { id: a.examId }, select: { id: true, name: true, slug: true, code: true } }),
    prisma.examVersion.findUniqueOrThrow({ where: { id: a.examVersionId } }),
    prisma.attemptQuestion.findMany({ where: { attemptId: a.id }, orderBy: { displayOrder: 'asc' }, include: { questionVersion: { include: { question: { select: { type: true } } } } } }),
    getSettings(),
  ]);
  const snapshot = version.snapshot as unknown as ExamSnapshot;
  const s = snapshot.settings;
  return {
    attempt: {
      id: a.id,
      status: a.status,
      attemptNumber: a.attemptNumber,
      startedAt: a.startedAt,
      deadlineAt: a.deadlineAt,
      submittedAt: a.submittedAt,
      submitType: a.submitType,
      serverNow: new Date(),
      exam: { ...exam, durationMinutes: snapshot.exam.durationMinutes, instructions: snapshot.exam.instructions },
    },
    settings: {
      timerWarnings: s.timerWarnings,
      autosaveIntervalSeconds: s.autosaveIntervalSeconds,
      saveGraceSeconds: sys['exam.saveGraceSeconds'],
      negativeMarkingEnabled: s.negativeMarkingEnabled,
      security: s.security,
      navigationMode: s.navigationMode,
    },
    sections: [...snapshot.sections].sort((x, y) => x.sortOrder - y.sortOrder).map((sec) => ({ key: sec.key, name: sec.name, instructions: sec.instructions, subjectName: sec.subjectName })),
    questions:
      a.status === 'IN_PROGRESS'
        ? aqs.map((aq) => {
            const type = aq.questionVersion.question.type;
            const content = aq.questionVersion.content as unknown as QuestionContent;
            return {
              id: aq.id,
              number: aq.displayOrder,
              sectionKey: aq.sectionKey,
              type,
              marks: num(aq.marks),
              negativeMarks: num(aq.negativeMarks),
              partialAllowed: aq.partialAllowed,
              ...candidateView(type, content, aq.optionOrder as OptionOrder),
              state: { visited: aq.visited, markedForReview: aq.markedForReview, response: aq.response, seq: aq.clientSeq },
            };
          })
        : [],
  };
}

export interface SaveItem {
  attemptQuestionId: string;
  seq: number;
  response?: unknown;
  markedForReview?: boolean;
  visited?: boolean;
  timeSpentDelta?: number;
}

export interface SaveResult {
  attemptQuestionId: string;
  status: 'saved' | 'stale' | 'invalid';
  seq: number;
  error?: string;
}

/** Applies a batch of saves inside a transaction that already holds the attempt row lock. */
async function applyItems(tx: Tx, attempt: Attempt, items: SaveItem[]): Promise<SaveResult[]> {
  if (!items.length) return [];
  const ids = [...new Set(items.map((i) => i.attemptQuestionId))];
  const aqs = await tx.attemptQuestion.findMany({ where: { attemptId: attempt.id, id: { in: ids } }, include: { questionVersion: { include: { question: { select: { type: true } } } } } });
  const byId = new Map(aqs.map((a) => [a.id, a]));
  const results: SaveResult[] = [];
  const now = new Date();
  for (const item of items) {
    const aq = byId.get(item.attemptQuestionId);
    if (!aq) {
      results.push({ attemptQuestionId: item.attemptQuestionId, status: 'invalid', seq: 0, error: 'Question not found in this attempt.' });
      continue;
    }
    if (item.seq <= aq.clientSeq) {
      results.push({ attemptQuestionId: aq.id, status: 'stale', seq: aq.clientSeq });
      continue;
    }
    const data: Prisma.AttemptQuestionUpdateInput = { clientSeq: item.seq };
    if ('response' in item) {
      try {
        const normalized = normalizeResponse(aq.questionVersion.question.type, aq.questionVersion.content as unknown as QuestionContent, item.response);
        data.response = normalized === null ? PrismaNS.DbNull : (normalized as Prisma.InputJsonValue);
        data.answeredAt = normalized ? now : null;
      } catch (msg) {
        results.push({ attemptQuestionId: aq.id, status: 'invalid', seq: aq.clientSeq, error: String(msg) });
        continue;
      }
    }
    if (typeof item.markedForReview === 'boolean') data.markedForReview = item.markedForReview;
    if (item.visited === true) data.visited = true;
    if (item.timeSpentDelta && item.timeSpentDelta > 0) data.timeSpentSeconds = { increment: Math.min(Math.round(item.timeSpentDelta), 900) };
    await tx.attemptQuestion.update({ where: { id: aq.id }, data });
    aq.clientSeq = item.seq;
    results.push({ attemptQuestionId: aq.id, status: 'saved', seq: item.seq });
  }
  await tx.attempt.update({ where: { id: attempt.id }, data: { lastActivityAt: now } });
  return results;
}

function assertClient(attempt: Attempt, clientToken: string | null) {
  if (!attempt.activeClientToken || attempt.activeClientToken !== clientToken) {
    throw errors.conflict('ATTEMPT_CLIENT_REPLACED', 'This exam is open in another window or device.');
  }
}

export async function saveAnswers(attemptId: string, userId: string, clientToken: string | null, items: SaveItem[]) {
  const owned = await getOwnedAttempt(attemptId, userId);
  const grace = (await getSettings())['exam.saveGraceSeconds'] * 1000;
  let timeOver = false;
  const results = await prisma.$transaction(async (tx) => {
    const a = (await lockAttemptRow(tx, owned.id))!;
    if (a.status !== 'IN_PROGRESS') throw errors.conflict('ATTEMPT_LOCKED', 'This exam has already been submitted. Answers can no longer be changed.');
    assertClient(a, clientToken);
    if (Date.now() > a.deadlineAt.getTime() + grace) {
      timeOver = true;
      return null;
    }
    return applyItems(tx, a, items);
  });
  if (timeOver) {
    await autoSubmitIfExpired(owned);
    throw errors.conflict('ATTEMPT_TIME_OVER', 'Time is up. Your exam has been submitted.');
  }
  const fresh = await prisma.attempt.findUniqueOrThrow({ where: { id: owned.id }, select: { deadlineAt: true } });
  return { results: results!, serverNow: new Date(), deadlineAt: fresh.deadlineAt };
}

export interface SubmitInput {
  type: SubmitType;
  clientToken: string | null;
  items: SaveItem[];
  meta: ClientMeta;
  system?: boolean; // server-initiated (job/admin): skips client check
  reason?: string;
  actorId?: string | null;
}

/**
 * Idempotent submission (PRD §24.3). First submission wins under a row lock; evaluation
 * runs after the lock commits so that a scoring failure never un-submits an attempt.
 */
export async function submitAttempt(attemptId: string, input: SubmitInput) {
  const grace = (await getSettings())['exam.saveGraceSeconds'] * 1000;
  const outcome = await prisma.$transaction(async (tx) => {
    const a = await lockAttemptRow(tx, attemptId);
    if (!a) throw errors.notFound('Attempt');
    if (a.status === 'SUBMITTED' || a.status === 'AUTO_SUBMITTED') return { alreadySubmitted: true, attempt: a };
    if (a.status === 'INVALIDATED') throw errors.conflict('ATTEMPT_LOCKED', 'This attempt has been invalidated.');
    if (!input.system) assertClient(a, input.clientToken);
    const now = Date.now();
    if (input.items.length && now <= a.deadlineAt.getTime() + grace) await applyItems(tx, a, input.items);
    const timedOut = now > a.deadlineAt.getTime();
    const type: SubmitType = input.type === 'MANUAL' && timedOut && now > a.deadlineAt.getTime() + grace ? 'AUTO_TIMEOUT' : input.type;
    const submittedAt = type === 'AUTO_TIMEOUT' ? new Date(Math.min(now, a.deadlineAt.getTime())) : new Date(now);
    const updated = await tx.attempt.update({
      where: { id: a.id },
      data: { status: type === 'MANUAL' ? 'SUBMITTED' : 'AUTO_SUBMITTED', submitType: type, submittedAt, lockedAt: new Date(now), activeClientToken: null },
    });
    await tx.attemptEvent.create({ data: { attemptId: a.id, type: 'SUBMITTED', ip: input.meta.ip, userAgent: input.meta.userAgent, meta: { submitType: type, reason: input.reason ?? null, actorId: input.actorId ?? null } } });
    await tx.result.upsert({
      where: { attemptId: a.id },
      create: { attemptId: a.id, userId: a.userId, examId: a.examId, examVersionId: a.examVersionId, status: 'PENDING' },
      update: {},
    });
    return { alreadySubmitted: false, attempt: updated };
  });
  if (!outcome.alreadySubmitted) {
    try {
      await evaluateAttempt(attemptId, { reason: 'Initial evaluation' });
    } catch (err) {
      logger.error({ err, attemptId }, 'result evaluation failed; will retry');
      await prisma.result.update({ where: { attemptId }, data: { status: 'FAILED', error: (err as Error).message.slice(0, 500) } });
    }
  }
  return outcome.attempt;
}

const EVENT_TYPES = new Set(['TAB_SWITCH', 'FULLSCREEN_EXIT', 'FULLSCREEN_ENTER', 'COPY_BLOCKED', 'PASTE_BLOCKED', 'CONTEXT_MENU_BLOCKED', 'MEDIA_ERROR', 'OFFLINE', 'ONLINE', 'MULTI_TAB_DETECTED', 'WARNING_SHOWN']);

export async function recordEvent(attemptId: string, userId: string, type: string, meta: unknown, client: ClientMeta) {
  const a = await getOwnedAttempt(attemptId, userId);
  if (!EVENT_TYPES.has(type)) throw errors.validation([{ path: 'type', message: 'Unknown event type.' }]);
  if (a.status !== 'IN_PROGRESS') return { autoSubmitted: false };
  const json = meta && typeof meta === 'object' ? JSON.stringify(meta) : null;
  const safeMeta = json ? (json.length <= 2000 ? JSON.parse(json) : { truncated: true }) : null;
  await prisma.attemptEvent.create({ data: { attemptId: a.id, type, meta: safeMeta ?? undefined, ip: client.ip, userAgent: client.userAgent } });
  if (type === 'TAB_SWITCH') {
    const updated = await prisma.attempt.update({ where: { id: a.id }, data: { tabSwitchCount: { increment: 1 } } });
    const version = await prisma.examVersion.findUniqueOrThrow({ where: { id: a.examVersionId } });
    const limit = (version.snapshot as unknown as ExamSnapshot).settings.security.maxTabSwitches;
    if (limit && updated.tabSwitchCount > limit) {
      await submitAttempt(a.id, { type: 'AUTO_POLICY', clientToken: null, items: [], meta: client, system: true, reason: `Exceeded ${limit} tab switches` });
      return { autoSubmitted: true, tabSwitchCount: updated.tabSwitchCount };
    }
    return { autoSubmitted: false, tabSwitchCount: updated.tabSwitchCount, limit };
  }
  return { autoSubmitted: false };
}

/** Background job: auto-submit expired attempts (PRD §17.3). */
export async function autoSubmitExpiredAttempts(limit = 100) {
  const grace = (await getSettings())['exam.saveGraceSeconds'] * 1000;
  const due = await prisma.attempt.findMany({
    where: { status: 'IN_PROGRESS', deadlineAt: { lt: new Date(Date.now() - grace) } },
    select: { id: true },
    take: limit,
    orderBy: { deadlineAt: 'asc' },
  });
  for (const a of due) {
    try {
      await submitAttempt(a.id, { type: 'AUTO_TIMEOUT', clientToken: null, items: [], meta: { ip: null, userAgent: null }, system: true });
    } catch (err) {
      logger.error({ err, attemptId: a.id }, 'auto-submit failed');
    }
  }
  return due.length;
}

export async function forceSubmitExamAttempts(examId: string, actorId: string | null) {
  const open = await prisma.attempt.findMany({ where: { examId, status: 'IN_PROGRESS' }, select: { id: true } });
  for (const a of open) {
    await submitAttempt(a.id, { type: 'AUTO_EXAM_CLOSED', clientToken: null, items: [], meta: { ip: null, userAgent: null }, system: true, reason: 'Exam closed by administrator', actorId });
  }
  return open.length;
}
