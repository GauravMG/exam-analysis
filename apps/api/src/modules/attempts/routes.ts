import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { errors } from '../../lib/errors.js';
import { clientInfo } from '../../lib/http.js';
import { requireAuth } from '../../middleware/auth.js';
import { limits } from '../../middleware/rateLimit.js';
import { attemptPayload, claimAttempt, getOwnedAttempt, recordEvent, saveAnswers, startAttempt, submitAttempt } from './service.js';

const itemSchema = z.object({
  attemptQuestionId: z.string().uuid(),
  seq: z.number().int().min(1).max(2_000_000_000),
  response: z.unknown().optional(),
  markedForReview: z.boolean().optional(),
  visited: z.boolean().optional(),
  timeSpentDelta: z.number().min(0).max(3600).optional(),
});
const itemsSchema = z.array(itemSchema).max(200);

export const examAttemptRouter = Router();
/** POST /api/exams/:examId/attempts – start or resume */
examAttemptRouter.post('/:examId/attempts', requireAuth, async (req, res) => {
  const examId = z.string().uuid().parse(req.params.examId);
  const body = z.object({ acceptInstructions: z.literal(true, { errorMap: () => ({ message: 'Please confirm you have read the instructions.' }) }) }).safeParse(req.body ?? {});
  const existing = await prisma.attempt.findFirst({ where: { userId: req.auth!.user.id, examId, status: 'IN_PROGRESS' } });
  if (!existing && !body.success) throw errors.validation([{ path: 'acceptInstructions', message: 'Please confirm you have read the instructions.' }]);
  const r = await startAttempt(req.auth!.user.id, examId, clientInfo(req));
  res.status(r.resumed ? 200 : 201).json({ data: r });
});

export const attemptRouter = Router();
attemptRouter.use(requireAuth);

const clientHeader = (req: { headers: Record<string, unknown> }) => (typeof req.headers['x-attempt-client'] === 'string' ? (req.headers['x-attempt-client'] as string) : null);

attemptRouter.get('/:id', async (req, res) => {
  res.json({ data: await attemptPayload(z.string().uuid().parse(req.params.id), req.auth!.user.id) });
});

attemptRouter.get('/:id/questions/:aqId', async (req, res) => {
  const data = await attemptPayload(z.string().uuid().parse(req.params.id), req.auth!.user.id);
  const q = data.questions.find((x) => x.id === req.params.aqId);
  if (!q) throw errors.notFound('Question');
  res.json({ data: q });
});

attemptRouter.get('/:id/time', async (req, res) => {
  const a = await getOwnedAttempt(z.string().uuid().parse(req.params.id), req.auth!.user.id);
  res.json({ data: { serverNow: new Date(), deadlineAt: a.deadlineAt, status: a.status } });
});

attemptRouter.post('/:id/claim', async (req, res) => {
  res.json({ data: await claimAttempt(z.string().uuid().parse(req.params.id), req.auth!.user.id, clientInfo(req)) });
});

attemptRouter.put('/:id/answers', limits.attemptWrite, async (req, res) => {
  const { items } = z.object({ items: itemsSchema.min(1) }).parse(req.body);
  res.json({ data: await saveAnswers(z.string().uuid().parse(req.params.id), req.auth!.user.id, clientHeader(req), items) });
});

attemptRouter.post('/:id/events', limits.attemptWrite, async (req, res) => {
  const body = z.object({ type: z.string().max(40), meta: z.unknown().optional() }).parse(req.body);
  res.json({ data: await recordEvent(z.string().uuid().parse(req.params.id), req.auth!.user.id, body.type, body.meta, clientInfo(req)) });
});

attemptRouter.post('/:id/submit', async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const body = z.object({ items: itemsSchema.default([]), reason: z.enum(['MANUAL', 'AUTO_TIMEOUT']).default('MANUAL') }).parse(req.body ?? {});
  await getOwnedAttempt(id, req.auth!.user.id);
  const a = await submitAttempt(id, { type: body.reason, clientToken: clientHeader(req), items: body.items, meta: clientInfo(req) });
  res.json({ data: { status: a.status, submitType: a.submitType, submittedAt: a.submittedAt } });
});
