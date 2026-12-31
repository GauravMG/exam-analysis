import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../lib/prisma.js';
import { randomToken, safeEqual, sha256 } from '../lib/crypto.js';
import { errors } from '../lib/errors.js';
import { env } from '../config/env.js';
import { getSettings } from '../modules/settings/service.js';
import type { PermissionCode } from '../modules/rbac/permissions.js';

export const SESSION_COOKIE = 'sid';
export const CSRF_COOKIE = 'csrf';

export interface AuthUser {
  id: string;
  firstName: string;
  lastName: string | null;
  email: string;
  mobile: string;
  status: string;
}

export interface AuthContext {
  user: AuthUser;
  sessionId: string;
  roles: string[];
  permissions: Set<string>;
}

export async function loadUserAccess(userId: string) {
  const roles = await prisma.userRole.findMany({
    where: { userId },
    include: { role: { include: { permissions: { include: { permission: true } } } } },
  });
  const permissions = new Set<string>();
  for (const ur of roles) for (const rp of ur.role.permissions) permissions.add(rp.permission.code);
  return { roles: roles.map((r) => r.role.code), permissions };
}

/** Loads the session (if any) into req.auth. Never throws for anonymous requests. */
export async function sessionMiddleware(req: Request, res: Response, next: NextFunction) {
  const raw = req.cookies?.[SESSION_COOKIE] as string | undefined;
  if (!raw) return next();
  const session = await prisma.session.findUnique({ where: { tokenHash: sha256(raw) }, include: { user: true } });
  const settings = await getSettings();
  const now = Date.now();
  const idleMs = settings['auth.sessionIdleMinutes'] * 60_000;
  const valid =
    session &&
    !session.revokedAt &&
    session.expiresAt.getTime() > now &&
    now - session.lastSeenAt.getTime() < idleMs &&
    session.user.status === 'ACTIVE' &&
    !session.user.deletedAt;
  if (!valid) {
    if (session && !session.revokedAt) {
      await prisma.session.update({ where: { id: session.id }, data: { revokedAt: new Date() } }).catch(() => undefined);
    }
    clearSessionCookie(res);
    return next();
  }
  if (now - session.lastSeenAt.getTime() > 60_000) {
    await prisma.session.update({ where: { id: session.id }, data: { lastSeenAt: new Date() } });
  }
  const access = await loadUserAccess(session.userId);
  const u = session.user;
  req.auth = {
    user: { id: u.id, firstName: u.firstName, lastName: u.lastName, email: u.email, mobile: u.mobile, status: u.status },
    sessionId: session.id,
    roles: access.roles,
    permissions: access.permissions,
  };
  next();
}

export function setSessionCookie(res: Response, token: string, maxAgeMs: number) {
  res.cookie(SESSION_COOKIE, token, { httpOnly: true, secure: env.cookieSecure, sameSite: 'lax', path: '/', maxAge: maxAgeMs });
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

/** Double-submit CSRF protection for state-changing requests (PRD §33.1). */
export function csrfMiddleware(req: Request, res: Response, next: NextFunction) {
  let token = req.cookies?.[CSRF_COOKIE] as string | undefined;
  if (!token) {
    token = randomToken(24);
    res.cookie(CSRF_COOKIE, token, { httpOnly: false, secure: env.cookieSecure, sameSite: 'lax', path: '/' });
    req.cookies[CSRF_COOKIE] = token;
  }
  const safe = ['GET', 'HEAD', 'OPTIONS'].includes(req.method);
  const exempt = req.path.startsWith('/api/payments/webhooks/');
  if (safe || exempt) return next();
  const header = req.headers['x-csrf-token'];
  if (typeof header !== 'string' || !req.cookies[CSRF_COOKIE] || !safeEqual(header, req.cookies[CSRF_COOKIE])) {
    return next(errors.forbidden('Security token missing or invalid. Please refresh the page and try again.', 'CSRF_INVALID'));
  }
  next();
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.auth) return next(errors.unauthenticated());
  next();
}

export function hasPermission(req: Request, code: PermissionCode) {
  return !!req.auth?.permissions.has(code);
}

export function requirePermission(...codes: PermissionCode[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) return next(errors.unauthenticated());
    if (!req.auth.permissions.has('admin.access')) return next(errors.forbidden());
    for (const c of codes) if (!req.auth.permissions.has(c)) return next(errors.forbidden());
    next();
  };
}

export function requireAnyPermission(...codes: PermissionCode[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) return next(errors.unauthenticated());
    if (!req.auth.permissions.has('admin.access')) return next(errors.forbidden());
    if (!codes.some((c) => req.auth!.permissions.has(c))) return next(errors.forbidden());
    next();
  };
}

export const authUser = (req: Request) => {
  if (!req.auth) throw errors.unauthenticated();
  return req.auth.user;
};
