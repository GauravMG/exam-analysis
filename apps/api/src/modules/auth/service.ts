import type { Request, Response } from 'express';
import type { AuthTokenType, User } from '@prisma/client';
import { prisma, type Db } from '../../lib/prisma.js';
import { randomToken, sha256 } from '../../lib/crypto.js';
import { errors } from '../../lib/errors.js';
import { env } from '../../config/env.js';
import { getSettings } from '../settings/service.js';
import { enqueueEmail } from '../notifications/service.js';
import { audit } from '../audit/service.js';
import { loadUserAccess, setSessionCookie } from '../../middleware/auth.js';

/** Issues a single-use token, superseding earlier unused tokens of the same type (PRD §6.2). */
export async function issueToken(db: Db, userId: string, type: AuthTokenType, ttlMs: number) {
  await db.authToken.deleteMany({ where: { userId, type, usedAt: null } });
  const raw = randomToken(32);
  await db.authToken.create({ data: { userId, type, tokenHash: sha256(raw), expiresAt: new Date(Date.now() + ttlMs) } });
  return raw;
}

export async function inspectToken(raw: string, type: AuthTokenType) {
  if (!raw || raw.length > 200) throw errors.badRequest('TOKEN_INVALID', 'This link is invalid.');
  const token = await prisma.authToken.findUnique({ where: { tokenHash: sha256(raw) }, include: { user: true } });
  if (!token || token.type !== type) throw errors.badRequest('TOKEN_INVALID', 'This link is invalid.');
  if (token.usedAt) throw errors.gone('TOKEN_USED', 'This link has already been used. Please log in.');
  if (token.expiresAt.getTime() < Date.now()) throw errors.gone('TOKEN_EXPIRED', 'This link has expired.');
  if (token.user.status === 'INACTIVE' || token.user.deletedAt) throw errors.forbidden('Your account has been deactivated. Contact support.', 'ACCOUNT_INACTIVE');
  if (type === 'PASSWORD_SETUP' && token.user.status === 'ACTIVE') throw errors.gone('TOKEN_USED', 'This link has already been used. Please log in.');
  return token;
}

/** Atomically marks a token as used; protects against concurrent reuse. */
export async function consumeToken(db: Db, tokenId: string) {
  const res = await db.authToken.updateMany({ where: { id: tokenId, usedAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date() } });
  if (res.count !== 1) throw errors.gone('TOKEN_USED', 'This link has already been used. Please log in.');
}

export async function sendSetupEmail(db: Db, user: Pick<User, 'id' | 'firstName' | 'email'>, template: 'REGISTRATION_WELCOME_SETUP' | 'PASSWORD_SETUP') {
  const settings = await getSettings();
  const hours = settings['auth.setupTokenTtlHours'];
  const raw = await issueToken(db, user.id, 'PASSWORD_SETUP', hours * 3600_000);
  await enqueueEmail(db, {
    templateCode: template,
    to: user.email,
    userId: user.id,
    vars: { firstName: user.firstName, setupUrl: `${env.WEB_URL}/set-password?token=${raw}`, expiresHours: hours },
  });
  return raw;
}

export async function sendResetEmail(db: Db, user: Pick<User, 'id' | 'firstName' | 'email'>) {
  const settings = await getSettings();
  const minutes = settings['auth.resetTokenTtlMinutes'];
  const raw = await issueToken(db, user.id, 'PASSWORD_RESET', minutes * 60_000);
  await enqueueEmail(db, {
    templateCode: 'PASSWORD_RESET',
    to: user.email,
    userId: user.id,
    vars: { firstName: user.firstName, resetUrl: `${env.WEB_URL}/reset-password?token=${raw}`, expiresMinutes: minutes },
  });
  return raw;
}

export async function sendPasswordChangedEmail(db: Db, user: Pick<User, 'id' | 'firstName' | 'email'>) {
  await enqueueEmail(db, {
    templateCode: 'PASSWORD_CHANGED',
    to: user.email,
    userId: user.id,
    vars: { firstName: user.firstName, time: new Date().toUTCString() },
  });
}

export async function createSession(req: Request, res: Response, userId: string) {
  const settings = await getSettings();
  const maxSessions = settings['auth.maxSessions'];
  const active = await prisma.session.findMany({
    where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { lastSeenAt: 'asc' },
    select: { id: true },
  });
  if (active.length >= maxSessions) {
    const toRevoke = active.slice(0, active.length - maxSessions + 1).map((s) => s.id);
    await prisma.session.updateMany({ where: { id: { in: toRevoke } }, data: { revokedAt: new Date() } });
  }
  const raw = randomToken(32);
  const absoluteMs = settings['auth.sessionAbsoluteDays'] * 86400_000;
  await prisma.session.create({
    data: {
      userId,
      tokenHash: sha256(raw),
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent']?.slice(0, 500) ?? null,
      expiresAt: new Date(Date.now() + absoluteMs),
    },
  });
  setSessionCookie(res, raw, absoluteMs);
}

export async function mePayload(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const access = await loadUserAccess(userId);
  return {
    user: { id: user.id, firstName: user.firstName, lastName: user.lastName, email: user.email, mobile: user.mobile, createdAt: user.createdAt },
    roles: access.roles,
    permissions: [...access.permissions].sort(),
    isStaff: access.permissions.has('admin.access'),
  };
}

export async function revokeSessions(db: Db, userId: string, exceptSessionId?: string) {
  await db.session.updateMany({
    where: { userId, revokedAt: null, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) },
    data: { revokedAt: new Date() },
  });
}

export async function auditAuth(req: Request, action: string, userId: string | null, extra?: Record<string, unknown>) {
  const u = userId ? await prisma.user.findUnique({ where: { id: userId }, select: { firstName: true, email: true } }) : null;
  await audit(prisma, {
    action,
    entityType: 'user',
    entityId: userId,
    actorId: userId,
    actorLabel: u ? `${u.firstName} <${u.email}>` : 'Anonymous',
    after: extra,
    ip: req.ip ?? null,
    userAgent: req.headers['user-agent']?.slice(0, 500) ?? null,
  });
}
