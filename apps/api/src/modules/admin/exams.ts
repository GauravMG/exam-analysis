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
import { enqueueEmail } from '../notifications/service.js';
import {
  archiveExam,
  closeExam,
  createExam,
  deleteExam,
  duplicateExam,
  publishExam,
  rejectReview,
  reopenExam,
  submitForReview,
  touchExam,
  unarchiveExam,
  unpublishExam,
  updateExam,
} from '../exams/service.js';
import { buildSnapshot, loadWorkingCopy, validateForPublish, type ExamSnapshot } from '../exams/snapshot.js';
import { readSettings } from '../exams/settings.js';
import { forceSubmitExamAttempts } from '../attempts/service.js';
import { answerKey, candidateView, defaultOptionOrder, TYPE_LABELS, type QuestionContent } from '../questions/types.js';
import { evaluateAttempt } from '../results/evaluate.js';
import { resultVisibility } from '../results/visibility.js';

export const adminExamsRouter = Router();

const listSchema = paginationSchema.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(['DRAFT', 'IN_REVIEW', 'PUBLISHED', 'ACTIVE', 'CLOSED', 'ARCHIVED']).optional(),
  categoryId: z.string().uuid().optional(),
  isFree: z.enum(['true', 'false']).optional(),
});

adminExamsRouter.get('/', requirePermission('exam.read'), async (req, res) => {
  const q = listSchema.parse(req.query);
  const and: Prisma.ExamWhereInput[] = [{ deletedAt: null }];
  if (q.q) and.push({ OR: [{ name: { contains: q.q, mode: 'insensitive' } }, { code: { contains: q.q, mode: 'insensitive' } }] });
  if (q.status) and.push({ status: q.status });
  if (q.categoryId) and.push({ OR: [{ categoryId: q.categoryId }, { category: { parentId: q.categoryId } }] });
  const where: Prisma.ExamWhereInput = { AND: and };
  if (q.isFree) and.push({ isFree: q.isFree === 'true' });
  const [rows, total] = await Promise.all([
    prisma.exam.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      ...pageArgs(q),
      include: {
        category: { select: { name: true } },
        currentVersion: { select: { versionNumber: true, totalQuestions: true, maxMarks: true } },
        _count: { select: { attempts: true, examQuestions: true, sections: true } },
      },
    }),
    prisma.exam.count({ where }),
  ]);
  res.json({
    data: rows.map((e) => ({
      id: e.id,
      name: e.name,
      code: e.code,
      slug: e.slug,
      status: e.status,
      category: e.category.name,
      isFree: e.isFree,
      price: num(e.price),
      durationMinutes: e.durationMinutes,
      startAt: e.startAt,
      endAt: e.endAt,
      version: e.currentVersion?.versionNumber ?? null,
      hasUnpublishedChanges: e.hasUnpublishedChanges,
      questionCount: e._count.examQuestions,
      sectionCount: e._count.sections,
      attemptCount: e._count.attempts,
      updatedAt: e.updatedAt,
    })),
    meta: pageMeta(q, total),
  });
});

adminExamsRouter.post('/', requirePermission('exam.create'), async (req, res) => {
  const exam = await prisma.$transaction((tx) => createExam(tx, req.body, req.auth!.user.id));
  await auditReq(req)({ action: 'EXAM_CREATED', entityType: 'exam', entityId: exam.id, after: { code: exam.code, name: exam.name } });
  res.status(201).json({ data: exam });
});

async function examDetail(id: string) {
  const exam = await loadWorkingCopy(prisma, id);
  if (exam.deletedAt) throw errors.notFound('Exam');
  const [tags, versions, attemptCounts, currentVersion] = await Promise.all([
    prisma.examTag.findMany({ where: { examId: id }, include: { tag: true } }),
    prisma.examVersion.findMany({ where: { examId: id }, orderBy: { versionNumber: 'desc' }, select: { id: true, versionNumber: true, totalQuestions: true, maxMarks: true, publishedAt: true, publishedById: true, _count: { select: { attempts: true } } } }),
    prisma.attempt.groupBy({ by: ['status'], where: { examId: id }, _count: { _all: true } }),
    exam.currentVersionId ? prisma.examVersion.findUnique({ where: { id: exam.currentVersionId } }) : null,
  ]);
  const snap = buildSnapshot(exam);
  const publishedVersionIds = new Set(((currentVersion?.snapshot as unknown as ExamSnapshot | undefined)?.questions ?? []).map((q) => q.questionVersionId));
  const problems = await validateForPublish(prisma, exam);
  const effective = new Map(snap.questions.map((q) => [q.questionVersionId, q]));
  return {
    id: exam.id,
    name: exam.name,
    code: exam.code,
    slug: exam.slug,
    description: exam.description,
    categoryId: exam.categoryId,
    category: { id: exam.category.id, name: exam.category.name },
    examType: exam.examType,
    language: exam.language,
    difficulty: exam.difficulty,
    isFree: exam.isFree,
    price: num(exam.price),
    currency: exam.currency,
    durationMinutes: exam.durationMinutes,
    maxAttempts: exam.maxAttempts,
    startAt: exam.startAt,
    endAt: exam.endAt,
    instructions: exam.instructions,
    status: exam.status,
    settings: readSettings(exam.settings),
    isFeatured: exam.isFeatured,
    isListed: exam.isListed,
    tags: tags.map((t) => t.tag.name),
    currentVersionId: exam.currentVersionId,
    hasUnpublishedChanges: exam.hasUnpublishedChanges,
    resultsPublishedAt: exam.resultsPublishedAt,
    closedAt: exam.closedAt,
    reviewComment: exam.reviewComment,
    createdAt: exam.createdAt,
    updatedAt: exam.updatedAt,
    totals: snap.totals,
    validation: problems,
    attemptStats: Object.fromEntries(attemptCounts.map((a) => [a.status, a._count._all])),
    versions: versions.map((v) => ({ ...v, maxMarks: num(v.maxMarks), attemptCount: v._count.attempts })),
    sections: exam.sections.map((s) => ({
      id: s.id,
      name: s.name,
      description: s.description,
      instructions: s.instructions,
      subjectId: s.subjectId,
      subjectName: s.subject?.name ?? null,
      sortOrder: s.sortOrder,
      defaultMarks: s.defaultMarks === null ? null : num(s.defaultMarks),
      defaultNegativeMarks: s.defaultNegativeMarks === null ? null : num(s.defaultNegativeMarks),
      randomizeQuestions: s.randomizeQuestions,
      randomizeOptions: s.randomizeOptions,
      questions: s.questions.map((eq) => {
        const v = eq.question.currentVersion;
        const eff = v ? effective.get(v.id) : undefined;
        return {
          id: eq.id,
          questionId: eq.questionId,
          code: eq.question.code,
          type: eq.question.type,
          typeLabel: TYPE_LABELS[eq.question.type],
          status: eq.question.status,
          difficulty: eq.question.difficulty,
          text: (v?.content as unknown as QuestionContent | undefined)?.text ?? '',
          version: v?.versionNumber ?? null,
          newerThanPublished: exam.currentVersionId ? !!v && !publishedVersionIds.has(v.id) : false,
          sortOrder: eq.sortOrder,
          marks: eq.marks === null ? null : num(eq.marks),
          negativeMarks: eq.negativeMarks === null ? null : num(eq.negativeMarks),
          effectiveMarks: eff?.marks ?? null,
          effectiveNegativeMarks: eff?.negativeMarks ?? null,
        };
      }),
    })),
  };
}

adminExamsRouter.get('/:id', requirePermission('exam.read'), async (req, res) => {
  res.json({ data: await examDetail(z.string().uuid().parse(req.params.id)) });
});

adminExamsRouter.patch('/:id', requirePermission('exam.update'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const r = await prisma.$transaction((tx) => updateExam(tx, id, req.body));
  await auditReq(req)({
    action: 'EXAM_UPDATED',
    entityType: 'exam',
    entityId: id,
    before: { ...r.before, tags: r.before.tags.map((t) => t.tag.name), price: num(r.before.price) },
    after: { ...req.body, versionedChanges: r.versionedChanged },
  });
  res.json({ data: await examDetail(id) });
});

adminExamsRouter.delete('/:id', requirePermission('exam.delete'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const e = await deleteExam(prisma, id);
  await auditReq(req)({ action: 'EXAM_DELETED', entityType: 'exam', entityId: id, before: { name: e.name } });
  res.status(204).end();
});

adminExamsRouter.post('/:id/duplicate', requirePermission('exam.create'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const copy = await prisma.$transaction((tx) => duplicateExam(tx, id, req.auth!.user.id), { timeout: 30000 });
  await auditReq(req)({ action: 'EXAM_CREATED', entityType: 'exam', entityId: copy.id, after: { duplicatedFrom: id, code: copy.code } });
  res.status(201).json({ data: copy });
});

adminExamsRouter.get('/:id/validate', requirePermission('exam.read'), async (req, res) => {
  const exam = await loadWorkingCopy(prisma, z.string().uuid().parse(req.params.id));
  res.json({ data: { problems: await validateForPublish(prisma, exam) } });
});

// ───── Lifecycle ─────
async function statusAudit(req: Parameters<typeof auditReq>[0], id: string, from: string, to: string, extra?: Record<string, unknown>) {
  await auditReq(req)({ action: 'EXAM_STATUS_CHANGED', entityType: 'exam', entityId: id, before: { status: from }, after: { status: to, ...extra } });
}

adminExamsRouter.post('/:id/submit-review', requirePermission('exam.submit_review'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const e = await submitForReview(prisma, id);
  await statusAudit(req, id, 'DRAFT', e.status);
  res.json({ data: await examDetail(id) });
});

adminExamsRouter.post('/:id/reject', requirePermission('exam.publish'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const { comment } = z.object({ comment: z.string().trim().min(3, 'A comment is required.').max(2000) }).parse(req.body);
  await rejectReview(prisma, id, comment);
  await statusAudit(req, id, 'IN_REVIEW', 'DRAFT', { comment });
  res.json({ data: await examDetail(id) });
});

adminExamsRouter.post('/:id/publish', requirePermission('exam.publish'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const r = await prisma.$transaction((tx) => publishExam(tx, id, req.auth!.user.id), { timeout: 30000 });
  await auditReq(req)({ action: 'EXAM_VERSION_PUBLISHED', entityType: 'exam', entityId: id, after: { version: r.version.versionNumber, totalQuestions: r.version.totalQuestions, maxMarks: num(r.version.maxMarks) } });
  if (r.fromStatus !== r.exam.status) await statusAudit(req, id, r.fromStatus, r.exam.status);
  res.json({ data: await examDetail(id) });
});

adminExamsRouter.post('/:id/unpublish', requirePermission('exam.publish'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const before = await prisma.exam.findUniqueOrThrow({ where: { id } });
  await unpublishExam(prisma, id);
  await statusAudit(req, id, before.status, 'DRAFT');
  res.json({ data: await examDetail(id) });
});

adminExamsRouter.post('/:id/close', requirePermission('exam.close'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const { forceSubmit } = z.object({ forceSubmit: z.boolean().default(false) }).parse(req.body ?? {});
  const before = await prisma.exam.findUniqueOrThrow({ where: { id } });
  await closeExam(prisma, id);
  const forced = forceSubmit ? await forceSubmitExamAttempts(id, req.auth!.user.id) : 0;
  await statusAudit(req, id, before.status, 'CLOSED', { forceSubmit, forcedAttempts: forced });
  res.json({ data: { ...(await examDetail(id)), forcedAttempts: forced } });
});

adminExamsRouter.post('/:id/reopen', requirePermission('exam.publish'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const { endAt } = z.object({ endAt: z.string().datetime({ offset: true }).nullable().optional() }).parse(req.body ?? {});
  await reopenExam(prisma, id, endAt === undefined ? (undefined as never) : endAt ? new Date(endAt) : null);
  await statusAudit(req, id, 'CLOSED', 'ACTIVE', { endAt });
  res.json({ data: await examDetail(id) });
});

adminExamsRouter.post('/:id/archive', requirePermission('exam.archive'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  await archiveExam(prisma, id);
  await statusAudit(req, id, 'CLOSED', 'ARCHIVED');
  res.json({ data: await examDetail(id) });
});

adminExamsRouter.post('/:id/unarchive', requirePermission('exam.archive'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  await unarchiveExam(prisma, id);
  await statusAudit(req, id, 'ARCHIVED', 'CLOSED');
  res.json({ data: await examDetail(id) });
});

adminExamsRouter.get('/:id/versions/:versionId', requirePermission('exam.read'), async (req, res) => {
  const v = await prisma.examVersion.findFirst({ where: { id: z.string().uuid().parse(req.params.versionId), examId: z.string().uuid().parse(req.params.id) }, include: { corrections: true } });
  if (!v) throw errors.notFound('Version');
  res.json({ data: { ...v, maxMarks: num(v.maxMarks) } });
});

/** Candidate preview of the working copy (no saving), with answer keys for staff. */
adminExamsRouter.get('/:id/preview', requirePermission('exam.read'), async (req, res) => {
  const exam = await loadWorkingCopy(prisma, z.string().uuid().parse(req.params.id));
  const snap = buildSnapshot(exam);
  const versions = await prisma.questionVersion.findMany({ where: { id: { in: snap.questions.map((q) => q.questionVersionId) } }, include: { question: { select: { type: true, code: true } } } });
  const byId = new Map(versions.map((v) => [v.id, v]));
  let n = 0;
  res.json({
    data: {
      exam: { id: exam.id, name: exam.name, durationMinutes: exam.durationMinutes, instructions: exam.instructions },
      settings: snap.settings,
      sections: snap.sections.map((s) => ({ key: s.key, name: s.name, instructions: s.instructions, subjectName: s.subjectName })),
      totals: snap.totals,
      questions: snap.questions.map((q) => {
        const v = byId.get(q.questionVersionId)!;
        const c = v.content as unknown as QuestionContent;
        return {
          id: q.questionVersionId,
          number: ++n,
          sectionKey: q.sectionKey,
          type: v.question.type,
          code: v.question.code,
          marks: q.marks,
          negativeMarks: q.negativeMarks,
          partialAllowed: q.partialAllowed,
          ...candidateView(v.question.type, c, defaultOptionOrder(v.question.type, c)),
          answerKey: answerKey(v.question.type, c),
          explanation: c.explanation ?? null,
          state: { visited: false, markedForReview: false, response: null, seq: 0 },
        };
      }),
    },
  });
});

// ───── Sections ─────
const sectionSchema = z.object({
  name: z.string().trim().min(2, 'Section name must be at least 2 characters.').max(100),
  description: z.string().trim().max(2000).nullish(),
  instructions: z.string().trim().max(5000).nullish(),
  subjectId: z.string().uuid().nullish(),
  defaultMarks: z.number().min(0).max(100).nullish(),
  defaultNegativeMarks: z.number().min(0).max(100).nullish(),
  randomizeQuestions: z.boolean().nullish(),
  randomizeOptions: z.boolean().nullish(),
});

adminExamsRouter.post('/:id/sections', requirePermission('exam.update'), async (req, res) => {
  const examId = z.string().uuid().parse(req.params.id);
  const body = sectionSchema.parse(req.body);
  await touchExam(prisma, examId);
  if (await prisma.examSection.findFirst({ where: { examId, name: { equals: body.name, mode: 'insensitive' } } })) throw errors.conflict('DUPLICATE', 'A section with this name already exists in the exam.', [{ path: 'name', message: 'Name already used.' }]);
  const max = await prisma.examSection.aggregate({ where: { examId }, _max: { sortOrder: true } });
  const s = await prisma.examSection.create({ data: { ...body, examId, sortOrder: (max._max.sortOrder ?? 0) + 1 } });
  await auditReq(req)({ action: 'SECTION_CREATED', entityType: 'exam', entityId: examId, after: { sectionId: s.id, ...body } });
  res.status(201).json({ data: s });
});

adminExamsRouter.put('/:id/sections/order', requirePermission('exam.update'), async (req, res) => {
  const examId = z.string().uuid().parse(req.params.id);
  const { ids } = z.object({ ids: z.array(z.string().uuid()) }).parse(req.body);
  await touchExam(prisma, examId);
  await prisma.$transaction(ids.map((sid, i) => prisma.examSection.updateMany({ where: { id: sid, examId }, data: { sortOrder: i + 1 } })));
  await auditReq(req)({ action: 'SECTION_REORDERED', entityType: 'exam', entityId: examId, after: { ids } });
  res.json({ data: { ok: true } });
});

export const adminSectionsRouter = Router();
adminSectionsRouter.patch('/:sid', requirePermission('exam.update'), async (req, res) => {
  const sid = z.string().uuid().parse(req.params.sid);
  const body = sectionSchema.partial().parse(req.body);
  const before = await prisma.examSection.findUnique({ where: { id: sid } });
  if (!before) throw errors.notFound('Section');
  await touchExam(prisma, before.examId);
  if (body.name && body.name.toLowerCase() !== before.name.toLowerCase() && (await prisma.examSection.findFirst({ where: { examId: before.examId, name: { equals: body.name, mode: 'insensitive' }, id: { not: sid } } }))) {
    throw errors.conflict('DUPLICATE', 'A section with this name already exists in the exam.', [{ path: 'name', message: 'Name already used.' }]);
  }
  const s = await prisma.examSection.update({ where: { id: sid }, data: body });
  await auditReq(req)({ action: 'SECTION_UPDATED', entityType: 'exam', entityId: before.examId, before, after: body });
  res.json({ data: s });
});

adminSectionsRouter.delete('/:sid', requirePermission('exam.update'), async (req, res) => {
  const sid = z.string().uuid().parse(req.params.sid);
  const s = await prisma.examSection.findUnique({ where: { id: sid }, include: { _count: { select: { questions: true } } } });
  if (!s) throw errors.notFound('Section');
  await touchExam(prisma, s.examId);
  await prisma.examSection.delete({ where: { id: sid } });
  await auditReq(req)({ action: 'SECTION_DELETED', entityType: 'exam', entityId: s.examId, before: { name: s.name, questions: s._count.questions } });
  res.status(204).end();
});

adminSectionsRouter.post('/:sid/questions', requirePermission('exam.update'), async (req, res) => {
  const sid = z.string().uuid().parse(req.params.sid);
  const { questionIds } = z.object({ questionIds: z.array(z.string().uuid()).min(1).max(500) }).parse(req.body);
  const section = await prisma.examSection.findUnique({ where: { id: sid } });
  if (!section) throw errors.notFound('Section');
  await touchExam(prisma, section.examId);
  const existing = await prisma.examQuestion.findMany({ where: { examId: section.examId, questionId: { in: questionIds } }, select: { questionId: true } });
  const skip = new Set(existing.map((e) => e.questionId));
  const valid = await prisma.question.findMany({ where: { id: { in: questionIds.filter((q) => !skip.has(q)) }, deletedAt: null }, select: { id: true } });
  const validSet = new Set(valid.map((v) => v.id));
  const toAdd = questionIds.filter((q) => validSet.has(q));
  const max = await prisma.examQuestion.aggregate({ where: { sectionId: sid }, _max: { sortOrder: true } });
  let order = max._max.sortOrder ?? 0;
  await prisma.examQuestion.createMany({ data: toAdd.map((questionId) => ({ examId: section.examId, sectionId: sid, questionId, sortOrder: ++order })) });
  await auditReq(req)({ action: 'EXAM_QUESTIONS_ADDED', entityType: 'exam', entityId: section.examId, after: { sectionId: sid, added: toAdd.length, skipped: skip.size } });
  res.status(201).json({ data: { added: toAdd.length, skippedAlreadyInExam: skip.size, notFound: questionIds.length - toAdd.length - skip.size } });
});

adminSectionsRouter.put('/:sid/questions/order', requirePermission('exam.update'), async (req, res) => {
  const sid = z.string().uuid().parse(req.params.sid);
  const { ids } = z.object({ ids: z.array(z.string().uuid()) }).parse(req.body);
  const section = await prisma.examSection.findUnique({ where: { id: sid } });
  if (!section) throw errors.notFound('Section');
  await touchExam(prisma, section.examId);
  await prisma.$transaction(ids.map((id, i) => prisma.examQuestion.updateMany({ where: { id, sectionId: sid }, data: { sortOrder: i + 1 } })));
  res.json({ data: { ok: true } });
});

export const adminExamQuestionsRouter = Router();
adminExamQuestionsRouter.patch('/:eqid', requirePermission('exam.update'), async (req, res) => {
  const eqid = z.string().uuid().parse(req.params.eqid);
  const body = z.object({ marks: z.number().min(0).max(100).nullable().optional(), negativeMarks: z.number().min(0).max(100).nullable().optional(), sectionId: z.string().uuid().optional() }).parse(req.body);
  const eq = await prisma.examQuestion.findUnique({ where: { id: eqid } });
  if (!eq) throw errors.notFound('Exam question');
  await touchExam(prisma, eq.examId);
  if (body.sectionId && !(await prisma.examSection.findFirst({ where: { id: body.sectionId, examId: eq.examId } }))) throw errors.validation([{ path: 'sectionId', message: 'Section does not belong to this exam.' }]);
  const updated = await prisma.examQuestion.update({ where: { id: eqid }, data: body });
  await auditReq(req)({ action: 'EXAM_QUESTION_UPDATED', entityType: 'exam', entityId: eq.examId, before: { marks: eq.marks, negativeMarks: eq.negativeMarks, sectionId: eq.sectionId }, after: body });
  res.json({ data: updated });
});

adminExamQuestionsRouter.delete('/:eqid', requirePermission('exam.update'), async (req, res) => {
  const eqid = z.string().uuid().parse(req.params.eqid);
  const eq = await prisma.examQuestion.findUnique({ where: { id: eqid } });
  if (!eq) throw errors.notFound('Exam question');
  await touchExam(prisma, eq.examId);
  await prisma.examQuestion.delete({ where: { id: eqid } });
  await auditReq(req)({ action: 'EXAM_QUESTION_REMOVED', entityType: 'exam', entityId: eq.examId, before: { questionId: eq.questionId } });
  res.status(204).end();
});

// ───── Results management ─────
adminExamsRouter.get('/:id/results', requirePermission('result.read'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const q = paginationSchema.extend({ format: z.enum(['json', 'csv']).default('json'), versionId: z.string().uuid().optional(), q: z.string().max(100).optional() }).parse(req.query);
  const exam = await prisma.exam.findUnique({ where: { id } });
  if (!exam) throw errors.notFound('Exam');
  const where: Prisma.ResultWhereInput = {
    examId: id,
    attempt: { status: { in: ['SUBMITTED', 'AUTO_SUBMITTED'] } },
    ...(q.versionId ? { examVersionId: q.versionId } : {}),
    ...(q.q ? { user: { OR: [{ email: { contains: q.q, mode: 'insensitive' } }, { firstName: { contains: q.q, mode: 'insensitive' } }] } } : {}),
  };
  const include = { user: { select: { id: true, firstName: true, lastName: true, email: true } }, attempt: { select: { attemptNumber: true, submittedAt: true, submitType: true, startedAt: true } }, examVersion: { select: { versionNumber: true } } } as const;
  const map = (r: Prisma.ResultGetPayload<{ include: typeof include }>) => ({
    attemptId: r.attemptId,
    user: r.user,
    candidate: `${r.user.firstName} ${r.user.lastName ?? ''}`.trim(),
    email: r.user.email,
    attemptNumber: r.attempt.attemptNumber,
    version: r.examVersion.versionNumber,
    status: r.status,
    obtainedMarks: num(r.obtainedMarks),
    maxMarks: num(r.maxMarks),
    percentage: num(r.percentage),
    correct: r.correct,
    incorrect: r.incorrect,
    unattempted: r.unattempted,
    passed: r.passed,
    timeTakenSeconds: r.timeTakenSeconds,
    submittedAt: r.attempt.submittedAt,
    submitType: r.attempt.submitType,
    revision: r.revision,
  });
  if (q.format === 'csv') {
    if (!req.auth!.permissions.has('report.export')) throw errors.forbidden();
    const rows = await prisma.result.findMany({ where, include, orderBy: { obtainedMarks: 'desc' }, take: 100000 });
    return sendCsv(res, `results-${exam.code}.csv`, toCsv(rows.map((r) => { const m = map(r); return { ...m, user: undefined }; }), ['attemptId', 'candidate', 'email', 'attemptNumber', 'version', 'status', 'obtainedMarks', 'maxMarks', 'percentage', 'correct', 'incorrect', 'unattempted', 'passed', 'timeTakenSeconds', 'submittedAt', 'submitType', 'revision']));
  }
  const [rows, total, agg] = await Promise.all([
    prisma.result.findMany({ where, include, orderBy: { obtainedMarks: 'desc' }, ...pageArgs(q) }),
    prisma.result.count({ where }),
    prisma.result.aggregate({ where: { ...where, status: 'EVALUATED' }, _avg: { obtainedMarks: true, percentage: true }, _max: { obtainedMarks: true }, _min: { obtainedMarks: true }, _count: { _all: true } }),
  ]);
  const passCount = await prisma.result.count({ where: { ...where, passed: true } });
  const failedEvaluations = await prisma.result.count({ where: { examId: id, status: 'FAILED' } });
  res.json({
    data: rows.map(map),
    meta: pageMeta(q, total),
    summary: {
      evaluated: agg._count._all,
      averageMarks: agg._avg.obtainedMarks === null ? null : num(agg._avg.obtainedMarks),
      averagePercentage: agg._avg.percentage === null ? null : num(agg._avg.percentage),
      highest: agg._max.obtainedMarks === null ? null : num(agg._max.obtainedMarks),
      lowest: agg._min.obtainedMarks === null ? null : num(agg._min.obtainedMarks),
      passCount,
      failedEvaluations,
      visibility: resultVisibility(exam),
      resultsPublishedAt: exam.resultsPublishedAt,
      mode: readSettings(exam.settings).resultVisibility,
    },
  });
});

adminExamsRouter.post('/:id/results/publish', requirePermission('result.publish'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const e = await prisma.exam.update({ where: { id }, data: { resultsPublishedAt: new Date() } });
  await auditReq(req)({ action: 'RESULT_PUBLISHED', entityType: 'exam', entityId: id, after: { resultsPublishedAt: e.resultsPublishedAt } });
  res.json({ data: { resultsPublishedAt: e.resultsPublishedAt, visibility: resultVisibility(e) } });
});

adminExamsRouter.post('/:id/results/unpublish', requirePermission('result.publish'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const before = await prisma.exam.findUniqueOrThrow({ where: { id } });
  const e = await prisma.exam.update({ where: { id }, data: { resultsPublishedAt: null } });
  await auditReq(req)({ action: 'RESULT_UNPUBLISHED', entityType: 'exam', entityId: id, before: { resultsPublishedAt: before.resultsPublishedAt } });
  res.json({ data: { resultsPublishedAt: null, visibility: resultVisibility(e) } });
});

/** Answer-key corrections per exam version (PRD §29 #15, P2). */
export const adminExamVersionsRouter = Router();
adminExamVersionsRouter.get('/:vid/corrections', requirePermission('result.read'), async (req, res) => {
  const vid = z.string().uuid().parse(req.params.vid);
  const v = await prisma.examVersion.findUnique({ where: { id: vid }, include: { corrections: true } });
  if (!v) throw errors.notFound('Version');
  const snap = v.snapshot as unknown as ExamSnapshot;
  const qvs = await prisma.questionVersion.findMany({ where: { id: { in: snap.questions.map((q) => q.questionVersionId) } }, include: { question: { select: { code: true, type: true } } } });
  const byId = new Map(qvs.map((x) => [x.id, x]));
  res.json({
    data: {
      versionNumber: v.versionNumber,
      corrections: v.corrections,
      questions: snap.questions.map((q, i) => {
        const qv = byId.get(q.questionVersionId)!;
        const c = qv.content as unknown as QuestionContent;
        return { number: i + 1, questionVersionId: q.questionVersionId, code: qv.question.code, type: qv.question.type, text: c.text, options: c.options ?? null, answerKey: answerKey(qv.question.type, c), correction: v.corrections.find((x) => x.questionVersionId === q.questionVersionId) ?? null };
      }),
    },
  });
});

adminExamVersionsRouter.post('/:vid/corrections', requirePermission('result.modify'), async (req, res) => {
  const vid = z.string().uuid().parse(req.params.vid);
  const body = z
    .object({
      questionVersionId: z.string().uuid(),
      action: z.enum(['CORRECT_ANSWER', 'BONUS', 'DROP', 'REMOVE']),
      correctedAnswer: z.object({ correct: z.array(z.string()).optional(), answer: z.object({ min: z.number(), max: z.number() }).optional(), blanks: z.array(z.array(z.string())).optional() }).optional(),
      reason: z.string().trim().min(3, 'Reason is required.').max(1000),
    })
    .parse(req.body);
  const v = await prisma.examVersion.findUnique({ where: { id: vid } });
  if (!v) throw errors.notFound('Version');
  const snap = v.snapshot as unknown as ExamSnapshot;
  if (!snap.questions.some((q) => q.questionVersionId === body.questionVersionId)) throw errors.validation([{ path: 'questionVersionId', message: 'Question is not part of this exam version.' }]);
  const before = await prisma.answerKeyCorrection.findUnique({ where: { examVersionId_questionVersionId: { examVersionId: vid, questionVersionId: body.questionVersionId } } });
  if (body.action === 'REMOVE') {
    if (before) await prisma.answerKeyCorrection.delete({ where: { id: before.id } });
  } else {
    if (body.action === 'CORRECT_ANSWER' && !body.correctedAnswer) throw errors.validation([{ path: 'correctedAnswer', message: 'Provide the corrected answer.' }]);
    if (body.action === 'CORRECT_ANSWER') {
      const qv = await prisma.questionVersion.findUniqueOrThrow({ where: { id: body.questionVersionId }, include: { question: true } });
      const c = qv.content as unknown as QuestionContent;
      if (body.correctedAnswer?.correct) {
        const keys = new Set((c.options ?? []).map((o) => o.key));
        if (!body.correctedAnswer.correct.length || body.correctedAnswer.correct.some((k) => !keys.has(k.toUpperCase()))) throw errors.validation([{ path: 'correctedAnswer', message: 'Corrected answer must reference existing options.' }]);
      }
    }
    await prisma.answerKeyCorrection.upsert({
      where: { examVersionId_questionVersionId: { examVersionId: vid, questionVersionId: body.questionVersionId } },
      create: { examVersionId: vid, questionVersionId: body.questionVersionId, action: body.action, correctedAnswer: (body.correctedAnswer ?? undefined) as never, reason: body.reason, createdById: req.auth!.user.id },
      update: { action: body.action, correctedAnswer: (body.correctedAnswer ?? undefined) as never, reason: body.reason, createdById: req.auth!.user.id },
    });
  }
  await auditReq(req)({ action: 'ANSWER_KEY_CORRECTED', entityType: 'exam_version', entityId: vid, before, after: body });
  res.json({ data: { ok: true, note: 'Run re-evaluation to apply corrections to submitted attempts.' } });
});

adminExamVersionsRouter.post('/:vid/reevaluate', requirePermission('result.modify'), async (req, res) => {
  const vid = z.string().uuid().parse(req.params.vid);
  const { reason } = z.object({ reason: z.string().trim().min(3, 'Reason is required.').max(1000) }).parse(req.body);
  const attempts = await prisma.attempt.findMany({ where: { examVersionId: vid, status: { in: ['SUBMITTED', 'AUTO_SUBMITTED'] } }, select: { id: true } });
  let ok = 0;
  const failed: string[] = [];
  for (const a of attempts) {
    try {
      await evaluateAttempt(a.id, { reason, actorId: req.auth!.user.id });
      ok++;
    } catch {
      failed.push(a.id);
    }
  }
  await auditReq(req)({ action: 'RESULT_REEVALUATED', entityType: 'exam_version', entityId: vid, after: { reason, reevaluated: ok, failed: failed.length } });
  res.json({ data: { reevaluated: ok, failed } });
});

adminExamsRouter.post('/:id/announce', requirePermission('notification.manage'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const body = z.object({ subject: z.string().trim().min(3).max(150), message: z.string().trim().min(5).max(5000), audience: z.enum(['ATTEMPTED', 'ENTITLED', 'ALL']).default('ALL') }).parse(req.body);
  const exam = await prisma.exam.findUnique({ where: { id } });
  if (!exam) throw errors.notFound('Exam');
  const userIds = new Set<string>();
  if (body.audience !== 'ENTITLED') (await prisma.attempt.findMany({ where: { examId: id }, select: { userId: true }, distinct: ['userId'] })).forEach((a) => userIds.add(a.userId));
  if (body.audience !== 'ATTEMPTED') (await prisma.entitlement.findMany({ where: { examId: id, status: 'ACTIVE' }, select: { userId: true } })).forEach((a) => userIds.add(a.userId));
  const users = await prisma.user.findMany({ where: { id: { in: [...userIds] }, status: 'ACTIVE' } });
  await prisma.$transaction(async (tx) => {
    for (const u of users) await enqueueEmail(tx, { templateCode: 'EXAM_ANNOUNCEMENT', to: u.email, userId: u.id, vars: { firstName: u.firstName, examName: exam.name, subject: body.subject, message: `${body.message}\n\n${env.WEB_URL}/exams/${exam.slug}` } });
  });
  await auditReq(req)({ action: 'EXAM_ANNOUNCEMENT_SENT', entityType: 'exam', entityId: id, after: { ...body, recipients: users.length } });
  res.json({ data: { recipients: users.length } });
});
