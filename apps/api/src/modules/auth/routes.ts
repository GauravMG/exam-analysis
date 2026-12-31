import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { errors } from '../../lib/errors.js';
import { limits } from '../../middleware/rateLimit.js';
import { clearSessionCookie, requireAuth } from '../../middleware/auth.js';
import { getSettings } from '../settings/service.js';
import { captcha } from './captcha.js';
import { DUMMY_HASH, hashPassword, verifyPassword } from './passwords.js';
import { emailSchema, maskEmail, newPasswordSchema, normalizeMobile, passwordIssues, registerSchema } from './validators.js';
import {
  auditAuth,
  consumeToken,
  createSession,
  inspectToken,
  mePayload,
  revokeSessions,
  sendPasswordChangedEmail,
  sendResetEmail,
  sendSetupEmail,
} from './service.js';

export const authRouter = Router();

authRouter.post('/register', limits.register, async (req, res) => {
  const settings = await getSettings();
  if (!settings['auth.registrationOpen']) throw errors.forbidden('Registrations are temporarily closed.', 'REGISTRATION_CLOSED');
  if (!(await captcha.verify(req.body?.captchaToken, req.ip))) throw errors.badRequest('CAPTCHA_FAILED', 'Please complete the CAPTCHA.');
  const input = registerSchema.parse(req.body);

  const existingEmail = await prisma.user.findUnique({ where: { email: input.email } });
  if (existingEmail) {
    if (existingEmail.status === 'PENDING_ACTIVATION') {
      throw errors.conflict('EMAIL_PENDING_ACTIVATION', 'This email is registered but not activated. We can resend the password setup link.', [
        { path: 'email', message: 'This email is registered but not activated.' },
      ]);
    }
    throw errors.conflict('EMAIL_TAKEN', 'An account with this email already exists. Log in or reset your password.', [
      { path: 'email', message: 'An account with this email already exists.' },
    ]);
  }
  const existingMobile = await prisma.user.findUnique({ where: { mobile: input.mobile } });
  if (existingMobile) {
    throw errors.conflict('MOBILE_TAKEN', 'This mobile number is already registered.', [{ path: 'mobile', message: 'This mobile number is already registered.' }]);
  }

  const user = await prisma.$transaction(async (tx) => {
    const candidate = await tx.role.findUniqueOrThrow({ where: { code: 'CANDIDATE' } });
    const u = await tx.user.create({
      data: {
        firstName: input.firstName,
        lastName: input.lastName,
        email: input.email,
        mobile: input.mobile,
        status: 'PENDING_ACTIVATION',
        termsAcceptedAt: new Date(),
        roles: { create: { roleId: candidate.id } },
      },
    });
    await sendSetupEmail(tx, u, 'REGISTRATION_WELCOME_SETUP');
    return u;
  });
  await auditAuth(req, 'USER_REGISTERED', user.id, { email: user.email });
  res.status(201).json({ data: { userId: user.id, emailMasked: maskEmail(user.email) } });
});

authRouter.post('/password/setup/validate', async (req, res) => {
  const { token } = z.object({ token: z.string() }).parse(req.body);
  const t = await inspectToken(token, 'PASSWORD_SETUP');
  res.json({ data: { valid: true, firstName: t.user.firstName } });
});

authRouter.post('/password/setup', async (req, res) => {
  const body = z.object({ token: z.string() }).and(newPasswordSchema).parse(req.body);
  const t = await inspectToken(body.token, 'PASSWORD_SETUP');
  const ctxIssues = passwordIssues(body.password, { email: t.user.email, mobile: t.user.mobile });
  if (ctxIssues.length) throw errors.validation(ctxIssues.map((m) => ({ path: 'password', message: m })));
  const hash = await hashPassword(body.password);
  await prisma.$transaction(async (tx) => {
    await consumeToken(tx, t.id);
    await tx.user.update({ where: { id: t.userId }, data: { passwordHash: hash, status: 'ACTIVE', failedLoginCount: 0, lockedUntil: null } });
    await revokeSessions(tx, t.userId);
  });
  await auditAuth(req, 'ACCOUNT_ACTIVATED', t.userId);
  res.json({ data: { ok: true } });
});

authRouter.post('/password/setup/resend', limits.passwordEmail, async (req, res) => {
  const parsed = z.object({ email: emailSchema }).safeParse(req.body);
  if (parsed.success) {
    const user = await prisma.user.findUnique({ where: { email: parsed.data.email } });
    if (user && user.status === 'PENDING_ACTIVATION' && !user.deletedAt) {
      await prisma.$transaction((tx) => sendSetupEmail(tx, user, 'PASSWORD_SETUP'));
    }
  } else {
    throw errors.validation([{ path: 'email', message: 'Enter a valid email address.' }]);
  }
  res.json({ data: { message: 'If a pending account exists for this email, a new link has been sent.' } });
});

authRouter.post('/login', limits.login, async (req, res) => {
  const body = z.object({ identifier: z.string().trim().min(1, 'Email or mobile is required.').max(254), password: z.string().min(1, 'Password is required.').max(200) }).parse(req.body);
  if (!(await captcha.verify(req.body?.captchaToken, req.ip))) throw errors.badRequest('CAPTCHA_FAILED', 'Please complete the CAPTCHA.');
  const settings = await getSettings();
  const invalid = () => errors.unauthenticated('Invalid email/mobile or password.');
  const invalidErr = Object.assign(invalid(), { code: 'INVALID_CREDENTIALS' });

  let user = null;
  if (body.identifier.includes('@')) {
    user = await prisma.user.findUnique({ where: { email: body.identifier.toLowerCase() } });
  } else {
    const mobile = normalizeMobile(body.identifier, settings['auth.defaultCountryCode']);
    if (mobile) user = await prisma.user.findUnique({ where: { mobile } });
  }

  if (!user || user.deletedAt || !user.passwordHash) {
    await verifyPassword(body.password, DUMMY_HASH);
    await auditAuth(req, 'AUTH_LOGIN_FAILED', user?.id ?? null, { identifier: body.identifier.slice(0, 80), reason: user ? 'NO_PASSWORD' : 'NOT_FOUND' });
    throw invalidErr;
  }

  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    const mins = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60000);
    throw errors.locked('ACCOUNT_LOCKED', `Too many failed attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'} or reset your password.`);
  }

  const ok = await verifyPassword(body.password, user.passwordHash);
  if (!ok) {
    const count = user.failedLoginCount + 1;
    const max = settings['auth.maxFailedLogins'];
    if (count >= max) {
      const lockedUntil = new Date(Date.now() + settings['auth.lockMinutes'] * 60_000);
      await prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil } });
      await auditAuth(req, 'AUTH_LOCKED', user.id, { lockedUntil });
      throw errors.locked('ACCOUNT_LOCKED', `Too many failed attempts. Try again in ${settings['auth.lockMinutes']} minutes or reset your password.`);
    }
    await prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: count } });
    await auditAuth(req, 'AUTH_LOGIN_FAILED', user.id, { reason: 'BAD_PASSWORD', count });
    throw invalidErr;
  }

  if (user.status === 'INACTIVE') throw errors.forbidden('Your account has been deactivated. Contact support.', 'ACCOUNT_INACTIVE');
  if (user.status !== 'ACTIVE') throw invalidErr;

  await prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() } });
  await createSession(req, res, user.id);
  await auditAuth(req, 'AUTH_LOGIN_SUCCESS', user.id);
  res.json({ data: await mePayload(user.id) });
});

authRouter.post('/logout', async (req, res) => {
  if (req.auth) {
    await prisma.session.update({ where: { id: req.auth.sessionId }, data: { revokedAt: new Date() } });
    await auditAuth(req, 'AUTH_LOGOUT', req.auth.user.id);
  }
  clearSessionCookie(res);
  res.status(204).end();
});

authRouter.post('/logout-all', requireAuth, async (req, res) => {
  await revokeSessions(prisma, req.auth!.user.id);
  await auditAuth(req, 'AUTH_LOGOUT_ALL', req.auth!.user.id);
  clearSessionCookie(res);
  res.status(204).end();
});

authRouter.get('/me', async (req, res) => {
  res.json({ data: req.auth ? await mePayload(req.auth.user.id) : null });
});

authRouter.post('/password/forgot', limits.passwordEmail, async (req, res) => {
  const { email } = z.object({ email: emailSchema }).parse(req.body);
  const user = await prisma.user.findUnique({ where: { email } });
  if (user && !user.deletedAt) {
    if (user.status === 'ACTIVE') await prisma.$transaction((tx) => sendResetEmail(tx, user));
    else if (user.status === 'PENDING_ACTIVATION') await prisma.$transaction((tx) => sendSetupEmail(tx, user, 'PASSWORD_SETUP'));
  }
  res.json({ data: { message: 'If an account exists for this email, a reset link has been sent.' } });
});

authRouter.post('/password/reset/validate', async (req, res) => {
  const { token } = z.object({ token: z.string() }).parse(req.body);
  const t = await inspectToken(token, 'PASSWORD_RESET');
  res.json({ data: { valid: true, firstName: t.user.firstName } });
});

authRouter.post('/password/reset', async (req, res) => {
  const body = z.object({ token: z.string() }).and(newPasswordSchema).parse(req.body);
  const t = await inspectToken(body.token, 'PASSWORD_RESET');
  const ctxIssues = passwordIssues(body.password, { email: t.user.email, mobile: t.user.mobile });
  if (ctxIssues.length) throw errors.validation(ctxIssues.map((m) => ({ path: 'password', message: m })));
  const hash = await hashPassword(body.password);
  await prisma.$transaction(async (tx) => {
    await consumeToken(tx, t.id);
    await tx.user.update({ where: { id: t.userId }, data: { passwordHash: hash, failedLoginCount: 0, lockedUntil: null } });
    await revokeSessions(tx, t.userId);
    await sendPasswordChangedEmail(tx, t.user);
  });
  await auditAuth(req, 'PASSWORD_RESET', t.userId);
  res.json({ data: { ok: true } });
});
