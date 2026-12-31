import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { errors } from '../../lib/errors.js';
import { slugify } from '../../lib/http.js';
import { requireAnyPermission, requirePermission } from '../../middleware/auth.js';
import { auditReq } from '../audit/service.js';

export const adminCategoriesRouter = Router();

const categorySchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters.').max(80),
  parentId: z.string().uuid().nullish(),
  description: z.string().trim().max(500).nullish(),
  icon: z.string().trim().max(16).nullish(),
  sortOrder: z.number().int().min(0).max(10000).default(0),
  isActive: z.boolean().default(true),
});

adminCategoriesRouter.get('/', requireAnyPermission('category.manage', 'exam.read', 'question.read'), async (_req, res) => {
  const cats = await prisma.category.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], include: { _count: { select: { exams: { where: { deletedAt: null } }, questions: true, children: true } } } });
  const roots = cats.filter((c) => !c.parentId);
  res.json({
    data: roots.map((r) => ({ ...r, children: cats.filter((c) => c.parentId === r.id) })),
    flat: cats.map((c) => ({ id: c.id, name: c.name, parentId: c.parentId, label: c.parentId ? `${cats.find((p) => p.id === c.parentId)?.name} › ${c.name}` : c.name, isActive: c.isActive })),
  });
});

async function uniqueSlug(base: string, excludeId?: string) {
  let slug = base || 'category';
  for (let i = 2; await prisma.category.findFirst({ where: { slug, ...(excludeId ? { id: { not: excludeId } } : {}) } }); i++) slug = `${base}-${i}`;
  return slug;
}

async function validateParent(parentId: string | null | undefined, selfId?: string) {
  if (!parentId) return;
  if (parentId === selfId) throw errors.validation([{ path: 'parentId', message: 'A category cannot be its own parent.' }]);
  const parent = await prisma.category.findUnique({ where: { id: parentId } });
  if (!parent) throw errors.validation([{ path: 'parentId', message: 'Parent category not found.' }]);
  if (parent.parentId) throw errors.validation([{ path: 'parentId', message: 'Only two levels are supported (category › subcategory).' }]);
  if (selfId && (await prisma.category.count({ where: { parentId: selfId } })) > 0) throw errors.validation([{ path: 'parentId', message: 'This category has subcategories and cannot become a subcategory.' }]);
}

adminCategoriesRouter.post('/', requirePermission('category.manage'), async (req, res) => {
  const body = categorySchema.parse(req.body);
  await validateParent(body.parentId);
  if (await prisma.category.findFirst({ where: { parentId: body.parentId ?? null, name: { equals: body.name, mode: 'insensitive' } } })) {
    throw errors.conflict('DUPLICATE', 'A category with this name already exists at this level.', [{ path: 'name', message: 'Name already used.' }]);
  }
  const c = await prisma.category.create({ data: { ...body, parentId: body.parentId ?? null, slug: await uniqueSlug(slugify(body.name)) } });
  await auditReq(req)({ action: 'CATEGORY_CREATED', entityType: 'category', entityId: c.id, after: body });
  res.status(201).json({ data: c });
});

adminCategoriesRouter.patch('/:id', requirePermission('category.manage'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const body = categorySchema.partial().parse(req.body);
  const before = await prisma.category.findUnique({ where: { id } });
  if (!before) throw errors.notFound('Category');
  if (body.parentId !== undefined) await validateParent(body.parentId, id);
  if (body.name && body.name.toLowerCase() !== before.name.toLowerCase()) {
    const parentId = body.parentId === undefined ? before.parentId : body.parentId ?? null;
    if (await prisma.category.findFirst({ where: { parentId, name: { equals: body.name, mode: 'insensitive' }, id: { not: id } } })) throw errors.conflict('DUPLICATE', 'Name already used at this level.', [{ path: 'name', message: 'Name already used.' }]);
  }
  const c = await prisma.category.update({ where: { id }, data: { ...body, parentId: body.parentId === undefined ? undefined : body.parentId ?? null } });
  let affectedExams = 0;
  if (body.isActive === false && before.isActive) affectedExams = await prisma.exam.count({ where: { OR: [{ categoryId: id }, { category: { parentId: id } }], status: { in: ['PUBLISHED', 'ACTIVE'] } } });
  if (body.isActive === false) await prisma.category.updateMany({ where: { parentId: id }, data: { isActive: false } });
  await auditReq(req)({ action: 'CATEGORY_UPDATED', entityType: 'category', entityId: id, before, after: body });
  res.json({ data: { ...c, affectedExams } });
});

adminCategoriesRouter.delete('/:id', requirePermission('category.manage'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const c = await prisma.category.findUnique({ where: { id }, include: { _count: { select: { children: true, exams: true, questions: true } } } });
  if (!c) throw errors.notFound('Category');
  if (c._count.children || c._count.exams || c._count.questions) throw errors.conflict('IN_USE', 'This category has subcategories, exams or questions. Deactivate it instead.');
  await prisma.category.delete({ where: { id } });
  await auditReq(req)({ action: 'CATEGORY_DELETED', entityType: 'category', entityId: id, before: { name: c.name } });
  res.status(204).end();
});

export const adminSubjectsRouter = Router();
const subjectSchema = z.object({
  name: z.string().trim().min(2).max(80),
  code: z
    .string()
    .trim()
    .min(2)
    .max(20)
    .transform((s) => s.toUpperCase())
    .refine((s) => /^[A-Z0-9_-]+$/.test(s), 'Code may contain only letters, numbers, - and _.'),
  description: z.string().trim().max(500).nullish(),
  isActive: z.boolean().default(true),
});

adminSubjectsRouter.get('/', requireAnyPermission('subject.manage', 'exam.read', 'question.read'), async (_req, res) => {
  const rows = await prisma.subject.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { questions: true, sections: true } } } });
  res.json({ data: rows });
});

adminSubjectsRouter.post('/', requirePermission('subject.manage'), async (req, res) => {
  const body = subjectSchema.parse(req.body);
  const clash = await prisma.subject.findFirst({ where: { OR: [{ code: body.code }, { name: { equals: body.name, mode: 'insensitive' } }] } });
  if (clash) throw errors.conflict('DUPLICATE', 'A subject with this name or code already exists.', [{ path: clash.code === body.code ? 'code' : 'name', message: 'Already used.' }]);
  const s = await prisma.subject.create({ data: body });
  await auditReq(req)({ action: 'SUBJECT_CREATED', entityType: 'subject', entityId: s.id, after: body });
  res.status(201).json({ data: s });
});

adminSubjectsRouter.patch('/:id', requirePermission('subject.manage'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const body = subjectSchema.partial().parse(req.body);
  const before = await prisma.subject.findUnique({ where: { id } });
  if (!before) throw errors.notFound('Subject');
  const s = await prisma.subject.update({ where: { id }, data: body });
  await auditReq(req)({ action: 'SUBJECT_UPDATED', entityType: 'subject', entityId: id, before, after: body });
  res.json({ data: s });
});

adminSubjectsRouter.delete('/:id', requirePermission('subject.manage'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const s = await prisma.subject.findUnique({ where: { id }, include: { _count: { select: { questions: true, sections: true } } } });
  if (!s) throw errors.notFound('Subject');
  if (s._count.questions || s._count.sections) throw errors.conflict('IN_USE', 'This subject is used by questions or sections. Deactivate it instead.');
  await prisma.subject.delete({ where: { id } });
  await auditReq(req)({ action: 'SUBJECT_DELETED', entityType: 'subject', entityId: id, before: { name: s.name } });
  res.status(204).end();
});
