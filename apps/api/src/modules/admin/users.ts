import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { errors } from '../../lib/errors.js';
import { num } from '../../lib/decimal.js';
import { pageArgs, pageMeta, paginationSchema } from '../../lib/http.js';
import { sendCsv, toCsv } from '../../lib/csv.js';
import { requirePermission } from '../../middleware/auth.js';
import { auditReq } from '../audit/service.js';
import { emailSchema, mobileSchema, nameSchema } from '../auth/validators.js';
import { revokeSessions, sendSetupEmail } from '../auth/service.js';
import { PERMISSIONS, type PermissionCode } from '../rbac/permissions.js';

export const adminUsersRouter = Router();

const listSchema = paginationSchema.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(['PENDING_ACTIVATION', 'ACTIVE', 'INACTIVE', 'LOCKED']).optional(),
  roleId: z.string().uuid().optional(),
  staff: z.enum(['true', 'false']).optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  format: z.enum(['json', 'csv']).default('json'),
});

function userWhere(q: z.infer<typeof listSchema>): Prisma.UserWhereInput {
  const where: Prisma.UserWhereInput = { deletedAt: null };
  if (q.q) where.OR = [{ firstName: { contains: q.q, mode: 'insensitive' } }, { lastName: { contains: q.q, mode: 'insensitive' } }, { email: { contains: q.q, mode: 'insensitive' } }, { mobile: { contains: q.q.replace(/\s/g, '') } }];
  if (q.status === 'LOCKED') where.lockedUntil = { gt: new Date() };
  else if (q.status) where.status = q.status;
  if (q.roleId) where.roles = { some: { roleId: q.roleId } };
  if (q.staff === 'true') where.roles = { some: { role: { permissions: { some: { permission: { code: 'admin.access' } } } } } };
  if (q.staff === 'false') where.roles = { none: { role: { permissions: { some: { permission: { code: 'admin.access' } } } } } };
  if (q.from || q.to) where.createdAt = { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(q.to) } : {}) };
  return where;
}

const userRow = (u: Prisma.UserGetPayload<{ include: { roles: { include: { role: true } } } }>) => ({
  id: u.id,
  firstName: u.firstName,
  lastName: u.lastName,
  email: u.email,
  mobile: u.mobile,
  status: u.status,
  locked: !!u.lockedUntil && u.lockedUntil > new Date(),
  lockedUntil: u.lockedUntil,
  roles: u.roles.map((r) => ({ id: r.role.id, code: r.role.code, name: r.role.name })),
  lastLoginAt: u.lastLoginAt,
  createdAt: u.createdAt,
});

adminUsersRouter.get('/', requirePermission('user.read'), async (req, res) => {
  const q = listSchema.parse(req.query);
  const where = userWhere(q);
  if (q.format === 'csv') {
    const rows = await prisma.user.findMany({ where, orderBy: { createdAt: 'desc' }, include: { roles: { include: { role: true } } }, take: 50000 });
    if (!req.auth!.permissions.has('report.export')) throw errors.forbidden();
    return sendCsv(res, 'users.csv', toCsv(rows.map((u) => ({ ...userRow(u), roles: u.roles.map((r) => r.role.code).join('|') })), ['id', 'firstName', 'lastName', 'email', 'mobile', 'status', 'locked', 'roles', 'lastLoginAt', 'createdAt']));
  }
  const [rows, total] = await Promise.all([
    prisma.user.findMany({ where, orderBy: { createdAt: 'desc' }, ...pageArgs(q), include: { roles: { include: { role: true } } } }),
    prisma.user.count({ where }),
  ]);
  res.json({ data: rows.map(userRow), meta: pageMeta(q, total) });
});

adminUsersRouter.get('/:id', requirePermission('user.read'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const u = await prisma.user.findUnique({ where: { id }, include: { roles: { include: { role: true } } } });
  if (!u || u.deletedAt) throw errors.notFound('User');
  const [sessions, attempts, orders] = await Promise.all([
    prisma.session.findMany({ where: { userId: id, revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { lastSeenAt: 'desc' } }),
    prisma.attempt.findMany({ where: { userId: id }, orderBy: { startedAt: 'desc' }, take: 50, include: { exam: { select: { name: true, code: true } }, result: true } }),
    prisma.order.findMany({ where: { userId: id }, orderBy: { createdAt: 'desc' }, take: 50, include: { exam: { select: { name: true } } } }),
  ]);
  res.json({
    data: {
      ...userRow(u),
      termsAcceptedAt: u.termsAcceptedAt,
      deactivatedReason: u.deactivatedReason,
      failedLoginCount: u.failedLoginCount,
      sessions: sessions.map((s) => ({ id: s.id, ip: s.ip, userAgent: s.userAgent, createdAt: s.createdAt, lastSeenAt: s.lastSeenAt })),
      attempts: attempts.map((a) => ({ id: a.id, exam: a.exam, attemptNumber: a.attemptNumber, status: a.status, startedAt: a.startedAt, submittedAt: a.submittedAt, obtainedMarks: a.result ? num(a.result.obtainedMarks) : null, maxMarks: a.result ? num(a.result.maxMarks) : null })),
      orders: orders.map((o) => ({ id: o.id, orderNo: o.orderNo, exam: o.exam.name, status: o.status, total: num(o.total), createdAt: o.createdAt })),
    },
  });
});

const createSchema = z.object({
  firstName: nameSchema('First name'),
  lastName: z.string().trim().max(50).optional().transform((v) => v || null),
  email: emailSchema,
  mobile: mobileSchema,
  roleIds: z.array(z.string().uuid()).default([]),
  sendSetupEmail: z.boolean().default(true),
});

async function assertCanAssign(req: Express.Request, roleIds: string[]) {
  const roles = await prisma.role.findMany({ where: { id: { in: roleIds } }, include: { permissions: { include: { permission: true } } } });
  if (roles.length !== roleIds.length) throw errors.validation([{ path: 'roleIds', message: 'One or more roles were not found.' }]);
  // Prevent privilege escalation: you cannot grant permissions you do not hold
  const mine = req.auth!.permissions;
  for (const r of roles) for (const rp of r.permissions) if (!mine.has(rp.permission.code)) throw errors.forbidden(`You cannot assign role "${r.name}" because it grants permissions you do not have.`);
  return roles;
}

adminUsersRouter.post('/', requirePermission('user.create'), async (req, res) => {
  const body = createSchema.parse(req.body);
  if (body.roleIds.length && !req.auth!.permissions.has('user.assign_roles')) throw errors.forbidden('You cannot assign roles.');
  await assertCanAssign(req, body.roleIds);
  if (await prisma.user.findUnique({ where: { email: body.email } })) throw errors.conflict('EMAIL_TAKEN', 'An account with this email already exists.', [{ path: 'email', message: 'Email already registered.' }]);
  if (await prisma.user.findUnique({ where: { mobile: body.mobile } })) throw errors.conflict('MOBILE_TAKEN', 'This mobile number is already registered.', [{ path: 'mobile', message: 'Mobile already registered.' }]);
  const candidate = await prisma.role.findUniqueOrThrow({ where: { code: 'CANDIDATE' } });
  const roleIds = [...new Set([candidate.id, ...body.roleIds])];
  const user = await prisma.$transaction(async (tx) => {
    const u = await tx.user.create({
      data: { firstName: body.firstName, lastName: body.lastName, email: body.email, mobile: body.mobile, status: 'PENDING_ACTIVATION', roles: { create: roleIds.map((roleId) => ({ roleId, assignedBy: req.auth!.user.id })) } },
      include: { roles: { include: { role: true } } },
    });
    if (body.sendSetupEmail) await sendSetupEmail(tx, u, 'PASSWORD_SETUP');
    return u;
  });
  await auditReq(req)({ action: 'USER_CREATED', entityType: 'user', entityId: user.id, after: { email: user.email, roles: user.roles.map((r) => r.role.code) } });
  res.status(201).json({ data: userRow(user) });
});

adminUsersRouter.patch('/:id', requirePermission('user.update'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const body = z.object({ firstName: nameSchema('First name').optional(), lastName: z.string().trim().max(50).nullish(), email: emailSchema.optional(), mobile: mobileSchema.optional() }).parse(req.body);
  const before = await prisma.user.findUnique({ where: { id } });
  if (!before || before.deletedAt) throw errors.notFound('User');
  if (body.email && body.email !== before.email && (await prisma.user.findUnique({ where: { email: body.email } }))) throw errors.conflict('EMAIL_TAKEN', 'Email already registered.', [{ path: 'email', message: 'Email already registered.' }]);
  if (body.mobile && body.mobile !== before.mobile && (await prisma.user.findUnique({ where: { mobile: body.mobile } }))) throw errors.conflict('MOBILE_TAKEN', 'Mobile already registered.', [{ path: 'mobile', message: 'Mobile already registered.' }]);
  const u = await prisma.user.update({ where: { id }, data: { ...body, lastName: body.lastName === undefined ? undefined : body.lastName || null }, include: { roles: { include: { role: true } } } });
  await auditReq(req)({ action: 'USER_UPDATED', entityType: 'user', entityId: id, before: { firstName: before.firstName, lastName: before.lastName, email: before.email, mobile: before.mobile }, after: body });
  res.json({ data: userRow(u) });
});

async function superAdminGuard(userId: string) {
  const sa = await prisma.role.findUniqueOrThrow({ where: { code: 'SUPER_ADMIN' } });
  const isSa = await prisma.userRole.findUnique({ where: { userId_roleId: { userId, roleId: sa.id } } });
  if (!isSa) return;
  const others = await prisma.userRole.count({ where: { roleId: sa.id, userId: { not: userId }, user: { status: 'ACTIVE', deletedAt: null } } });
  if (others === 0) throw errors.conflict('LAST_SUPER_ADMIN', 'This is the last active Super Admin and cannot be deactivated or demoted.');
}

adminUsersRouter.post('/:id/deactivate', requirePermission('user.deactivate'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const { reason } = z.object({ reason: z.string().trim().min(3, 'Reason is required.').max(500) }).parse(req.body);
  if (id === req.auth!.user.id) throw errors.conflict('SELF_ACTION', 'You cannot deactivate your own account.');
  await superAdminGuard(id);
  const u = await prisma.$transaction(async (tx) => {
    const updated = await tx.user.update({ where: { id }, data: { status: 'INACTIVE', deactivatedReason: reason } });
    await revokeSessions(tx, id);
    return updated;
  });
  await auditReq(req)({ action: 'USER_DEACTIVATED', entityType: 'user', entityId: id, after: { reason } });
  res.json({ data: { id: u.id, status: u.status } });
});

adminUsersRouter.post('/:id/activate', requirePermission('user.deactivate'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const u = await prisma.user.findUniqueOrThrow({ where: { id } });
  const updated = await prisma.user.update({ where: { id }, data: { status: u.passwordHash ? 'ACTIVE' : 'PENDING_ACTIVATION', deactivatedReason: null } });
  await auditReq(req)({ action: 'USER_ACTIVATED', entityType: 'user', entityId: id });
  res.json({ data: { id: updated.id, status: updated.status } });
});

adminUsersRouter.post('/:id/unlock', requirePermission('user.update'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  await prisma.user.update({ where: { id }, data: { lockedUntil: null, failedLoginCount: 0 } });
  await auditReq(req)({ action: 'USER_UNLOCKED', entityType: 'user', entityId: id });
  res.json({ data: { ok: true } });
});

adminUsersRouter.post('/:id/resend-setup', requirePermission('user.update'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const u = await prisma.user.findUniqueOrThrow({ where: { id } });
  if (u.status !== 'PENDING_ACTIVATION') throw errors.conflict('ALREADY_ACTIVE', 'This user has already set a password. Ask them to use "Forgot password".');
  await prisma.$transaction((tx) => sendSetupEmail(tx, u, 'PASSWORD_SETUP'));
  await auditReq(req)({ action: 'USER_SETUP_LINK_RESENT', entityType: 'user', entityId: id });
  res.json({ data: { ok: true } });
});

adminUsersRouter.post('/:id/revoke-sessions', requirePermission('user.update'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  await revokeSessions(prisma, id);
  await auditReq(req)({ action: 'USER_SESSIONS_REVOKED', entityType: 'user', entityId: id });
  res.json({ data: { ok: true } });
});

adminUsersRouter.put('/:id/roles', requirePermission('user.assign_roles'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const { roleIds } = z.object({ roleIds: z.array(z.string().uuid()) }).parse(req.body);
  const candidate = await prisma.role.findUniqueOrThrow({ where: { code: 'CANDIDATE' } });
  const target = [...new Set([candidate.id, ...roleIds])];
  await assertCanAssign(req, target);
  const before = await prisma.userRole.findMany({ where: { userId: id }, include: { role: true } });
  const sa = await prisma.role.findUniqueOrThrow({ where: { code: 'SUPER_ADMIN' } });
  if (before.some((r) => r.roleId === sa.id) && !target.includes(sa.id)) await superAdminGuard(id);
  // Removing roles requires holding their permissions as well
  const removed = before.filter((r) => !target.includes(r.roleId)).map((r) => r.roleId);
  if (removed.length) await assertCanAssign(req, removed);
  if (id === req.auth!.user.id && removed.length) {
    const removedRoles = await prisma.role.findMany({ where: { id: { in: removed } }, include: { permissions: { include: { permission: true } } } });
    if (removedRoles.some((r) => r.permissions.some((p) => p.permission.code === 'role.manage' || p.permission.code === 'user.assign_roles'))) {
      throw errors.conflict('SELF_ACTION', 'You cannot remove your own role-management access.');
    }
  }
  await prisma.$transaction([
    prisma.userRole.deleteMany({ where: { userId: id, roleId: { notIn: target } } }),
    prisma.userRole.createMany({ data: target.map((roleId) => ({ userId: id, roleId, assignedBy: req.auth!.user.id })), skipDuplicates: true }),
  ]);
  const after = await prisma.userRole.findMany({ where: { userId: id }, include: { role: true } });
  await auditReq(req)({ action: 'USER_ROLES_CHANGED', entityType: 'user', entityId: id, before: before.map((r) => r.role.code), after: after.map((r) => r.role.code) });
  res.json({ data: after.map((r) => ({ id: r.role.id, code: r.role.code, name: r.role.name })) });
});

// ───── Roles & permissions ─────
export const adminRolesRouter = Router();

adminRolesRouter.get('/permissions', requirePermission('role.read'), async (_req, res) => {
  const perms = await prisma.permission.findMany({ orderBy: [{ module: 'asc' }, { code: 'asc' }] });
  res.json({ data: perms });
});

adminRolesRouter.get('/', requirePermission('role.read'), async (_req, res) => {
  const roles = await prisma.role.findMany({ orderBy: [{ isSystem: 'desc' }, { name: 'asc' }], include: { permissions: { include: { permission: true } }, _count: { select: { users: true } } } });
  res.json({ data: roles.map((r) => ({ id: r.id, code: r.code, name: r.name, description: r.description, isSystem: r.isSystem, userCount: r._count.users, permissions: r.permissions.map((p) => p.permission.code).sort() })) });
});

const roleSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).nullish(),
  permissionCodes: z.array(z.string()).refine((arr) => arr.every((c) => c in PERMISSIONS), 'Unknown permission code.'),
});

adminRolesRouter.post('/', requirePermission('role.manage'), async (req, res) => {
  const body = roleSchema.parse(req.body);
  const code = body.name.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'ROLE';
  if (await prisma.role.findUnique({ where: { code } })) throw errors.conflict('ROLE_EXISTS', 'A role with this name already exists.', [{ path: 'name', message: 'Role already exists.' }]);
  const perms = await prisma.permission.findMany({ where: { code: { in: body.permissionCodes } } });
  const role = await prisma.role.create({ data: { code, name: body.name, description: body.description ?? null, permissions: { create: perms.map((p) => ({ permissionId: p.id })) } } });
  await auditReq(req)({ action: 'ROLE_CREATED', entityType: 'role', entityId: role.id, after: { code, name: body.name, permissions: body.permissionCodes } });
  res.status(201).json({ data: role });
});

adminRolesRouter.patch('/:id', requirePermission('role.manage'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const body = roleSchema.parse(req.body);
  const role = await prisma.role.findUnique({ where: { id }, include: { permissions: { include: { permission: true } } } });
  if (!role) throw errors.notFound('Role');
  if (role.code === 'SUPER_ADMIN') {
    const missing = Object.keys(PERMISSIONS).filter((p) => !body.permissionCodes.includes(p));
    if (missing.length) throw errors.conflict('SYSTEM_ROLE', "The Super Admin role's permissions cannot be reduced.");
  }
  if (role.code === 'CANDIDATE' && body.permissionCodes.length) throw errors.conflict('SYSTEM_ROLE', 'The Candidate role cannot have admin permissions.');
  // Self-lockout guard
  const mine = await prisma.userRole.findUnique({ where: { userId_roleId: { userId: req.auth!.user.id, roleId: id } } });
  if (mine && !body.permissionCodes.includes('role.manage')) {
    const otherGrant = await prisma.userRole.findFirst({ where: { userId: req.auth!.user.id, roleId: { not: id }, role: { permissions: { some: { permission: { code: 'role.manage' } } } } } });
    if (!otherGrant) throw errors.conflict('SELF_ACTION', 'You cannot remove role management from your own role.');
  }
  const perms = await prisma.permission.findMany({ where: { code: { in: body.permissionCodes } } });
  await prisma.$transaction([
    prisma.role.update({ where: { id }, data: { name: body.name, description: body.description ?? null } }),
    prisma.rolePermission.deleteMany({ where: { roleId: id } }),
    prisma.rolePermission.createMany({ data: perms.map((p) => ({ roleId: id, permissionId: p.id })) }),
  ]);
  await auditReq(req)({
    action: 'ROLE_UPDATED',
    entityType: 'role',
    entityId: id,
    before: { name: role.name, permissions: role.permissions.map((p) => p.permission.code).sort() },
    after: { name: body.name, permissions: [...body.permissionCodes].sort() },
  });
  res.json({ data: { id } });
});

adminRolesRouter.delete('/:id', requirePermission('role.manage'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const role = await prisma.role.findUnique({ where: { id }, include: { _count: { select: { users: true } } } });
  if (!role) throw errors.notFound('Role');
  if (role.isSystem) throw errors.conflict('SYSTEM_ROLE', 'System roles cannot be deleted.');
  if (role._count.users > 0) throw errors.conflict('IN_USE', `This role is assigned to ${role._count.users} user(s). Reassign them first.`);
  await prisma.role.delete({ where: { id } });
  await auditReq(req)({ action: 'ROLE_DELETED', entityType: 'role', entityId: id, before: { code: role.code, name: role.name } });
  res.status(204).end();
});

export type { PermissionCode };
