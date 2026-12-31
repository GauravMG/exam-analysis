import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { errors } from '../../lib/errors.js';
import { num } from '../../lib/decimal.js';
import { clientInfo, pageArgs, pageMeta, paginationSchema } from '../../lib/http.js';
import { limits } from '../../middleware/rateLimit.js';
import { getSettings, PUBLIC_SETTING_KEYS } from '../settings/service.js';
import { readSettings } from '../exams/settings.js';
import { availability, type ExamSnapshot } from '../exams/snapshot.js';
import { startEligibility } from '../attempts/service.js';
import { emailSchema } from '../auth/validators.js';

export const catalogRouter = Router();

const PUBLIC_STATUSES = ['PUBLISHED', 'ACTIVE', 'CLOSED'] as const;

catalogRouter.get('/public/settings', async (_req, res) => {
  const s = await getSettings();
  res.json({ data: Object.fromEntries(PUBLIC_SETTING_KEYS.map((k) => [k, s[k]])) });
});

catalogRouter.get('/categories', async (_req, res) => {
  const [cats, counts] = await Promise.all([
    prisma.category.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] }),
    prisma.exam.groupBy({ by: ['categoryId'], where: { status: { in: [...PUBLIC_STATUSES] }, isListed: true, deletedAt: null }, _count: { _all: true } }),
  ]);
  const countBy = new Map(counts.map((c) => [c.categoryId, c._count._all]));
  const roots = cats.filter((c) => !c.parentId);
  res.json({
    data: roots.map((r) => {
      const children = cats.filter((c) => c.parentId === r.id).map((c) => ({ id: c.id, name: c.name, slug: c.slug, description: c.description, icon: c.icon, examCount: countBy.get(c.id) ?? 0 }));
      return { id: r.id, name: r.name, slug: r.slug, description: r.description, icon: r.icon, examCount: (countBy.get(r.id) ?? 0) + children.reduce((s, c) => s + c.examCount, 0), children };
    }),
  });
});

catalogRouter.get('/subjects', async (_req, res) => {
  res.json({ data: await prisma.subject.findMany({ where: { isActive: true }, orderBy: { name: 'asc' }, select: { id: true, name: true, code: true } }) });
});

const listSchema = paginationSchema.extend({
  pageSize: z.coerce.number().int().min(1).max(50).default(12),
  q: z.string().trim().max(100).optional(),
  category: z.string().trim().max(100).optional(), // slug or id
  subject: z.string().uuid().optional(),
  isFree: z.enum(['true', 'false']).optional(),
  difficulty: z.enum(['EASY', 'MEDIUM', 'HARD', 'MIXED']).optional(),
  duration: z.enum(['short', 'medium', 'long', 'xlong']).optional(),
  availability: z.enum(['open', 'upcoming', 'closed']).optional(),
  language: z.string().max(10).optional(),
  examType: z.enum(['MOCK_TEST', 'PRACTICE_TEST', 'PREVIOUS_YEAR', 'SECTIONAL_TEST', 'QUIZ']).optional(),
  featured: z.enum(['true']).optional(),
  sort: z.enum(['newest', 'popular', 'duration_asc', 'duration_desc', 'price_asc', 'price_desc', 'name']).default('newest'),
});

export function examCard(e: Prisma.ExamGetPayload<{ include: { category: { include: { parent: true } }; currentVersion: true; tags: { include: { tag: true } }; _count: { select: { attempts: true } } } }>) {
  const snap = e.currentVersion?.snapshot as unknown as ExamSnapshot | undefined;
  const settings = readSettings(e.settings);
  return {
    id: e.id,
    name: e.name,
    slug: e.slug,
    code: e.code,
    description: e.description,
    category: { id: e.category.id, name: e.category.name, slug: e.category.slug, parent: e.category.parent ? { name: e.category.parent.name, slug: e.category.parent.slug } : null },
    examType: e.examType,
    language: e.language,
    difficulty: e.difficulty,
    isFree: e.isFree,
    price: num(e.price),
    currency: e.currency,
    durationMinutes: e.durationMinutes,
    totalQuestions: e.currentVersion?.totalQuestions ?? 0,
    maxMarks: e.currentVersion ? num(e.currentVersion.maxMarks) : 0,
    negativeMarking: snap ? snap.settings.negativeMarkingEnabled && snap.questions.some((q) => q.negativeMarks > 0) : settings.negativeMarkingEnabled,
    maxAttempts: e.maxAttempts,
    startAt: e.startAt,
    endAt: e.endAt,
    availability: availability(e),
    isFeatured: e.isFeatured,
    certificate: settings.certificate.enabled,
    tags: e.tags.map((t) => t.tag.name),
    attemptCount: e._count.attempts,
  };
}

const cardInclude = {
  category: { include: { parent: true } },
  currentVersion: true,
  tags: { include: { tag: true } },
  _count: { select: { attempts: true } },
} satisfies Prisma.ExamInclude;

catalogRouter.get('/exams', async (req, res) => {
  const q = listSchema.parse(req.query);
  const now = new Date();
  const and: Prisma.ExamWhereInput[] = [{ status: { in: [...PUBLIC_STATUSES] }, isListed: true, deletedAt: null, category: { isActive: true } }];
  if (q.q && q.q.length >= 1) {
    and.push({
      OR: [
        { name: { contains: q.q, mode: 'insensitive' } },
        { code: { contains: q.q, mode: 'insensitive' } },
        { description: { contains: q.q, mode: 'insensitive' } },
        { tags: { some: { tag: { name: { contains: q.q.toLowerCase() } } } } },
        { category: { name: { contains: q.q, mode: 'insensitive' } } },
      ],
    });
  }
  if (q.category) {
    const cat = await prisma.category.findFirst({ where: { OR: [{ slug: q.category }, ...(z.string().uuid().safeParse(q.category).success ? [{ id: q.category }] : [])] } });
    if (!cat) return res.json({ data: [], meta: pageMeta(q, 0) });
    and.push({ OR: [{ categoryId: cat.id }, { category: { parentId: cat.id } }] });
  }
  if (q.subject) and.push({ sections: { some: { OR: [{ subjectId: q.subject }, { questions: { some: { question: { subjectId: q.subject } } } }] } } });
  if (q.isFree) and.push({ isFree: q.isFree === 'true' });
  if (q.difficulty) and.push({ difficulty: q.difficulty });
  if (q.language) and.push({ language: q.language });
  if (q.examType) and.push({ examType: q.examType });
  if (q.featured) and.push({ isFeatured: true });
  if (q.duration === 'short') and.push({ durationMinutes: { lte: 30 } });
  if (q.duration === 'medium') and.push({ durationMinutes: { gt: 30, lte: 60 } });
  if (q.duration === 'long') and.push({ durationMinutes: { gt: 60, lte: 120 } });
  if (q.duration === 'xlong') and.push({ durationMinutes: { gt: 120 } });
  if (q.availability === 'open') and.push({ status: 'ACTIVE', OR: [{ endAt: null }, { endAt: { gt: now } }] });
  if (q.availability === 'upcoming') and.push({ status: 'PUBLISHED' });
  if (q.availability === 'closed') and.push({ OR: [{ status: 'CLOSED' }, { status: 'ACTIVE', endAt: { lte: now } }] });
  const where: Prisma.ExamWhereInput = { AND: and };
  const orderBy: Prisma.ExamOrderByWithRelationInput[] =
    q.sort === 'popular'
      ? [{ attempts: { _count: 'desc' } }]
      : q.sort === 'duration_asc'
        ? [{ durationMinutes: 'asc' }]
        : q.sort === 'duration_desc'
          ? [{ durationMinutes: 'desc' }]
          : q.sort === 'price_asc'
            ? [{ price: 'asc' }]
            : q.sort === 'price_desc'
              ? [{ price: 'desc' }]
              : q.sort === 'name'
                ? [{ name: 'asc' }]
                : [{ createdAt: 'desc' }];
  const [rows, total] = await Promise.all([prisma.exam.findMany({ where, orderBy: [...orderBy, { id: 'asc' }], ...pageArgs(q), include: cardInclude }), prisma.exam.count({ where })]);
  res.setHeader('Cache-Control', 'public, max-age=15, stale-while-revalidate=60');
  res.json({ data: rows.map(examCard), meta: pageMeta(q, total) });
});

async function findPublicExam(slug: string) {
  const exam = await prisma.exam.findFirst({
    where: { slug, deletedAt: null, status: { in: [...PUBLIC_STATUSES, 'ARCHIVED'] } },
    include: cardInclude,
  });
  if (!exam) throw errors.notFound('Exam');
  return exam;
}

catalogRouter.get('/exams/:slug', async (req, res) => {
  const exam = await findPublicExam(String(req.params.slug));
  const snap = exam.currentVersion?.snapshot as unknown as ExamSnapshot | undefined;
  const settings = readSettings(exam.settings);
  let viewer = null;
  if (req.auth) {
    const elig = await startEligibility(prisma, req.auth.user.id, exam.id);
    const entitled = exam.isFree || !!(await prisma.entitlement.findFirst({ where: { userId: req.auth.user.id, examId: exam.id, status: 'ACTIVE' } }));
    const pendingOrder = exam.isFree ? null : await prisma.order.findFirst({ where: { userId: req.auth.user.id, examId: exam.id, status: 'PENDING', expiresAt: { gt: new Date() } }, select: { id: true } });
    const lastAttempt = await prisma.attempt.findFirst({ where: { userId: req.auth.user.id, examId: exam.id, status: { in: ['SUBMITTED', 'AUTO_SUBMITTED'] } }, orderBy: { attemptNumber: 'desc' }, select: { id: true } });
    viewer = {
      attemptsUsed: elig.ok || 'attemptsUsed' in elig ? (elig as { attemptsUsed: number }).attemptsUsed : 0,
      inProgressAttemptId: (elig as { inProgressAttemptId?: string | null }).inProgressAttemptId ?? null,
      canStart: elig.ok,
      reasonCode: elig.ok ? null : elig.code,
      reason: elig.ok ? null : elig.reason,
      entitled,
      pendingOrderId: pendingOrder?.id ?? null,
      lastSubmittedAttemptId: lastAttempt?.id ?? null,
    };
  }
  res.json({
    data: {
      ...examCard(exam),
      instructions: snap?.exam.instructions ?? exam.instructions,
      status: exam.status,
      sections: (snap?.sections ?? [])
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((s) => {
          const qs = snap!.questions.filter((q) => q.sectionKey === s.key);
          return { name: s.name, description: s.description, subject: s.subjectName, questions: qs.length, marks: qs.reduce((t, q) => t + q.marks, 0) };
        }),
      marking: snap
        ? {
            negativeMarkingEnabled: snap.settings.negativeMarkingEnabled,
            schemes: [...new Set(snap.questions.map((q) => `+${q.marks}/-${q.negativeMarks}`))].slice(0, 6),
            unattemptedMarks: snap.settings.unattemptedMarks,
            partialMarking: snap.settings.partialMarkingEnabled,
          }
        : null,
      passing: { criteria: settings.passingCriteria, value: settings.passingValue },
      resultVisibility: settings.resultVisibility,
      resultPublishAt: settings.resultPublishAt,
      certificateCriteria: settings.certificate.enabled ? { criteria: settings.certificate.criteria, minPercentage: settings.certificate.minPercentage } : null,
      security: snap?.settings.security ?? settings.security,
      endBehavior: settings.endBehavior,
      timerWarnings: snap?.settings.timerWarnings ?? settings.timerWarnings,
      viewer,
    },
  });
});

const contactSchema = z.object({
  name: z.string().trim().min(2, 'Name is required.').max(100),
  email: emailSchema,
  subject: z.string().trim().min(3, 'Subject is required.').max(150),
  message: z.string().trim().min(20, 'Message must be at least 20 characters.').max(2000, 'Message must be at most 2000 characters.'),
});

catalogRouter.post('/contact', limits.contact, async (req, res) => {
  const body = contactSchema.parse(req.body);
  const m = await prisma.contactMessage.create({ data: { ...body, userId: req.auth?.user.id ?? null, ip: clientInfo(req).ip } });
  res.status(201).json({ data: { id: m.id } });
});
