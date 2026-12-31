import { Router } from 'express';
import { z } from 'zod';
import type { Prisma, QuestionType } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { errors } from '../../lib/errors.js';
import { paginationSchema, pageArgs, pageMeta } from '../../lib/http.js';
import { sendCsv, toCsv } from '../../lib/csv.js';
import { requirePermission } from '../../middleware/auth.js';
import { auditReq } from '../audit/service.js';
import { createQuestion, deleteQuestion, propagatePassage, questionInputSchema, questionUsage, updateQuestion } from './service.js';
import { answerKey, QUESTION_TYPES, TYPE_LABELS, type QuestionContent } from './types.js';
import { contentToCsvRow, CSV_COLUMNS } from '../imports/csv-format.js';

export const adminQuestionsRouter = Router();

const listSchema = paginationSchema.extend({
  q: z.string().trim().max(200).optional(),
  type: z.enum(QUESTION_TYPES as [QuestionType, ...QuestionType[]]).optional(),
  subjectId: z.string().uuid().optional(),
  categoryId: z.string().uuid().optional(),
  difficulty: z.enum(['EASY', 'MEDIUM', 'HARD']).optional(),
  status: z.enum(['DRAFT', 'ACTIVE', 'RETIRED']).optional(),
  tag: z.string().trim().toLowerCase().max(30).optional(),
  importId: z.string().uuid().optional(),
  excludeExamId: z.string().uuid().optional(),
  sort: z.enum(['newest', 'oldest', 'code']).default('newest'),
});

function buildWhere(q: z.infer<typeof listSchema>): Prisma.QuestionWhereInput {
  const where: Prisma.QuestionWhereInput = { deletedAt: null };
  if (q.type) where.type = q.type;
  if (q.subjectId) where.subjectId = q.subjectId;
  if (q.categoryId) where.categoryId = q.categoryId;
  if (q.difficulty) where.difficulty = q.difficulty;
  if (q.status) where.status = q.status;
  if (q.importId) where.importId = q.importId;
  if (q.tag) where.tags = { some: { tag: { name: q.tag } } };
  if (q.excludeExamId) where.examQuestions = { none: { examId: q.excludeExamId } };
  if (q.q) {
    where.OR = [
      { code: { contains: q.q, mode: 'insensitive' } },
      { currentVersion: { content: { path: ['text'], string_contains: q.q } } },
    ];
  }
  return where;
}

adminQuestionsRouter.get('/', requirePermission('question.read'), async (req, res) => {
  const q = listSchema.parse(req.query);
  const where = buildWhere(q);
  const orderBy = q.sort === 'code' ? { code: 'asc' as const } : { createdAt: q.sort === 'oldest' ? ('asc' as const) : ('desc' as const) };
  const [rows, total] = await Promise.all([
    prisma.question.findMany({
      where,
      orderBy,
      ...pageArgs(q),
      include: {
        subject: { select: { id: true, name: true } },
        category: { select: { id: true, name: true } },
        currentVersion: { select: { id: true, versionNumber: true, content: true, defaultMarks: true, defaultNegativeMarks: true, isLocked: true } },
        tags: { include: { tag: true } },
        _count: { select: { examQuestions: true } },
      },
    }),
    prisma.question.count({ where }),
  ]);
  res.json({
    data: rows.map((r) => ({
      id: r.id,
      code: r.code,
      type: r.type,
      typeLabel: TYPE_LABELS[r.type],
      difficulty: r.difficulty,
      status: r.status,
      subject: r.subject,
      category: r.category,
      text: (r.currentVersion?.content as unknown as QuestionContent | undefined)?.text ?? '',
      version: r.currentVersion?.versionNumber ?? null,
      isLocked: r.currentVersion?.isLocked ?? false,
      defaultMarks: Number(r.currentVersion?.defaultMarks ?? 0),
      defaultNegativeMarks: Number(r.currentVersion?.defaultNegativeMarks ?? 0),
      tags: r.tags.map((t) => t.tag.name),
      usedInExams: r._count.examQuestions,
      createdAt: r.createdAt,
    })),
    meta: pageMeta(q, total),
  });
});

adminQuestionsRouter.get('/export', requirePermission('question.export'), async (req, res) => {
  const q = listSchema.extend({ pageSize: z.coerce.number().default(5000) }).parse(req.query);
  const rows = await prisma.question.findMany({
    where: buildWhere(q),
    orderBy: { code: 'asc' },
    take: 20000,
    include: { subject: true, category: true, currentVersion: true, tags: { include: { tag: true } } },
  });
  const media = await prisma.mediaAsset.findMany({ where: { usages: { some: { questionVersionId: { in: rows.map((r) => r.currentVersionId!).filter(Boolean) } } } } });
  const mediaNames = new Map(media.map((m) => [m.id, m.originalName]));
  const out = rows.filter((r) => r.currentVersion).map((r) => contentToCsvRow(r, mediaNames));
  sendCsv(res, `questions-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(out, [...CSV_COLUMNS]));
});

adminQuestionsRouter.post('/', requirePermission('question.create'), async (req, res) => {
  const input = questionInputSchema.parse(req.body);
  const q = await prisma.$transaction((tx) => createQuestion(tx, input, req.auth!.user.id), { timeout: 20000 });
  await auditReq(req)({ action: 'QUESTION_CREATED', entityType: 'question', entityId: q.id, after: { code: q.code, type: q.type } });
  res.status(201).json({ data: q });
});

adminQuestionsRouter.get('/:id', requirePermission('question.read'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const q = await prisma.question.findUnique({
    where: { id },
    include: {
      subject: true,
      category: true,
      passage: true,
      currentVersion: true,
      versions: { orderBy: { versionNumber: 'desc' }, include: { media: { include: { media: true } } } },
      tags: { include: { tag: true } },
    },
  });
  if (!q || q.deletedAt) throw errors.notFound('Question');
  const usage = await questionUsage(prisma, id);
  res.json({
    data: {
      ...q,
      tags: q.tags.map((t) => t.tag.name),
      typeLabel: TYPE_LABELS[q.type],
      versions: q.versions.map((v) => ({
        ...v,
        defaultMarks: Number(v.defaultMarks),
        defaultNegativeMarks: Number(v.defaultNegativeMarks),
        answerKey: answerKey(q.type, v.content as unknown as QuestionContent),
        media: v.media.map((m) => m.media),
      })),
      usage,
    },
  });
});

adminQuestionsRouter.patch('/:id', requirePermission('question.update'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const input = questionInputSchema.parse(req.body);
  const result = await prisma.$transaction((tx) => updateQuestion(tx, id, input, req.auth!.user.id), { timeout: 20000 });
  await auditReq(req)({
    action: result.versionCreated ? 'QUESTION_VERSIONED' : 'QUESTION_UPDATED',
    entityType: 'question',
    entityId: id,
    before: { version: result.before.currentVersion?.versionNumber, content: result.before.currentVersion?.content },
    after: { version: result.question.currentVersion?.versionNumber, content: result.question.currentVersion?.content },
  });
  res.json({ data: { question: result.question, versionCreated: result.versionCreated } });
});

adminQuestionsRouter.post('/:id/retire', requirePermission('question.update'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const q = await prisma.question.update({ where: { id }, data: { status: 'RETIRED', updatedById: req.auth!.user.id } });
  await auditReq(req)({ action: 'QUESTION_RETIRED', entityType: 'question', entityId: id });
  res.json({ data: q });
});

adminQuestionsRouter.post('/:id/activate', requirePermission('question.update'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const q = await prisma.question.update({ where: { id }, data: { status: 'ACTIVE', updatedById: req.auth!.user.id } });
  await auditReq(req)({ action: 'QUESTION_ACTIVATED', entityType: 'question', entityId: id });
  res.json({ data: q });
});

adminQuestionsRouter.post('/bulk', requirePermission('question.update'), async (req, res) => {
  const body = z.object({ ids: z.array(z.string().uuid()).min(1).max(500), action: z.enum(['activate', 'retire', 'tag']), tag: z.string().trim().toLowerCase().max(30).optional() }).parse(req.body);
  if (body.action === 'tag') {
    if (!body.tag) throw errors.validation([{ path: 'tag', message: 'Tag is required.' }]);
    const tag = await prisma.tag.upsert({ where: { name: body.tag }, create: { name: body.tag }, update: {} });
    await prisma.questionTag.createMany({ data: body.ids.map((questionId) => ({ questionId, tagId: tag.id })), skipDuplicates: true });
  } else {
    await prisma.question.updateMany({ where: { id: { in: body.ids }, deletedAt: null }, data: { status: body.action === 'activate' ? 'ACTIVE' : 'RETIRED' } });
  }
  await auditReq(req)({ action: `QUESTION_BULK_${body.action.toUpperCase()}`, entityType: 'question', after: { ids: body.ids, tag: body.tag } });
  res.json({ data: { updated: body.ids.length } });
});

adminQuestionsRouter.post('/:id/duplicate', requirePermission('question.create'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const src = await prisma.question.findUnique({ where: { id }, include: { currentVersion: { include: { media: true } }, tags: { include: { tag: true } } } });
  if (!src || !src.currentVersion) throw errors.notFound('Question');
  const c = src.currentVersion.content as unknown as QuestionContent;
  const copy = await prisma.$transaction((tx) =>
    createQuestion(
      tx,
      questionInputSchema.parse({
        type: src.type,
        subjectId: src.subjectId,
        categoryId: src.categoryId,
        difficulty: src.difficulty === 'MIXED' ? 'MEDIUM' : src.difficulty,
        status: 'DRAFT',
        tags: src.tags.map((t) => t.tag.name),
        defaultMarks: Number(src.currentVersion!.defaultMarks),
        defaultNegativeMarks: Number(src.currentVersion!.defaultNegativeMarks),
        partialMarking: src.currentVersion!.partialMarking,
        lockOptionOrder: src.currentVersion!.lockOptionOrder,
        content: {
          text: c.text,
          media: (c.media ?? []).map((m) => m.id),
          explanation: c.explanation,
          solution: c.solution,
          reference: c.reference,
          videoExplanationUrl: c.videoExplanationUrl,
          options: c.options?.map((o) => ({ text: o.text, mediaId: o.mediaId ?? null })),
          correct: c.correct,
          selectionMode: c.selectionMode,
          reason: c.reason,
          passageId: src.passageId,
          answer: c.answer,
          blanks: c.blanks,
          caseSensitive: c.caseSensitive,
          pairs: c.pairs?.map((p) => ({ left: p.left, right: p.right })),
        },
      }),
      req.auth!.user.id,
    ),
  );
  await auditReq(req)({ action: 'QUESTION_CREATED', entityType: 'question', entityId: copy.id, after: { duplicatedFrom: src.code, code: copy.code } });
  res.status(201).json({ data: copy });
});

adminQuestionsRouter.delete('/:id', requirePermission('question.delete'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const q = await prisma.question.findUnique({ where: { id } });
  if (!q || q.deletedAt) throw errors.notFound('Question');
  const usage = await prisma.$transaction((tx) => deleteQuestion(tx, id));
  await auditReq(req)({ action: 'QUESTION_DELETED', entityType: 'question', entityId: id, before: { code: q.code, removedFromExams: usage.exams.map((e) => e.examCode) } });
  res.status(204).end();
});

// ───── Passages ─────
export const adminPassagesRouter = Router();
const passageSchema = z.object({
  code: z.string().trim().min(1).max(40).regex(/^[A-Za-z0-9_.-]+$/, 'Code may contain letters, numbers, _ . -'),
  title: z.string().trim().max(200).nullish(),
  body: z.string().trim().min(1, 'Passage text is required.').max(20000),
});

adminPassagesRouter.get('/', requirePermission('question.read'), async (req, res) => {
  const q = paginationSchema.extend({ q: z.string().max(100).optional() }).parse(req.query);
  const where = q.q ? { OR: [{ code: { contains: q.q, mode: 'insensitive' as const } }, { title: { contains: q.q, mode: 'insensitive' as const } }] } : {};
  const [rows, total] = await Promise.all([
    prisma.passage.findMany({ where, orderBy: { createdAt: 'desc' }, ...pageArgs(q), include: { _count: { select: { questions: true } } } }),
    prisma.passage.count({ where }),
  ]);
  res.json({ data: rows, meta: pageMeta(q, total) });
});

adminPassagesRouter.post('/', requirePermission('question.create'), async (req, res) => {
  const body = passageSchema.parse(req.body);
  const p = await prisma.passage.create({ data: { ...body, code: body.code.toUpperCase() } });
  await auditReq(req)({ action: 'PASSAGE_CREATED', entityType: 'passage', entityId: p.id, after: body });
  res.status(201).json({ data: p });
});

adminPassagesRouter.patch('/:id', requirePermission('question.update'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const body = passageSchema.omit({ code: true }).parse(req.body);
  const before = await prisma.passage.findUnique({ where: { id } });
  if (!before) throw errors.notFound('Passage');
  const updated = await prisma.$transaction(async (tx) => {
    const p = await tx.passage.update({ where: { id }, data: body });
    const n = await propagatePassage(tx, id, req.auth!.user.id);
    return { p, n };
  });
  await auditReq(req)({ action: 'PASSAGE_UPDATED', entityType: 'passage', entityId: id, before, after: { ...body, questionsUpdated: updated.n } });
  res.json({ data: { ...updated.p, questionsUpdated: updated.n } });
});
