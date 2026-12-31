import { describe, expect, it } from 'vitest';
import { Client, createUser, mobile, prisma, tokenFromEmail, uniq } from './helpers.js';

describe('registration & password setup (PRD §5–6)', () => {
  it('registers, emails a setup link, activates and logs in by email and mobile', async () => {
    const c = await new Client().init();
    const email = `reg${uniq()}@test.local`;
    const mob = mobile();
    const reg = await c.post('/api/auth/register', { firstName: 'Asha', lastName: '', email: email.toUpperCase(), mobile: `+91 ${mob.slice(0, 5)} ${mob.slice(5)}`, acceptTerms: true });
    expect(reg.status).toBe(201);
    expect(reg.body.data.emailMasked).toMatch(/\*\*\*@/);
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(user.status).toBe('PENDING_ACTIVATION');
    expect(user.mobile).toBe(`+91${mob}`);

    // cannot log in before activation – generic message
    const early = await c.post('/api/auth/login', { identifier: email, password: 'Whatever1' });
    expect(early.status).toBe(401);
    expect(early.body.error.code).toBe('INVALID_CREDENTIALS');

    const token = await tokenFromEmail(email, 'REGISTRATION_WELCOME_SETUP');
    expect((await c.post('/api/auth/password/setup/validate', { token })).body.data.firstName).toBe('Asha');
    const weak = await c.post('/api/auth/password/setup', { token, password: 'password1', confirmPassword: 'password1' });
    expect(weak.status).toBe(422);
    const mismatch = await c.post('/api/auth/password/setup', { token, password: 'Strong#Pass9', confirmPassword: 'Strong#Pass8' });
    expect(mismatch.status).toBe(422);
    const ok = await c.post('/api/auth/password/setup', { token, password: 'Strong#Pass9', confirmPassword: 'Strong#Pass9' });
    expect(ok.status).toBe(200);
    const reuse = await c.post('/api/auth/password/setup', { token, password: 'Strong#Pass9', confirmPassword: 'Strong#Pass9' });
    expect(reuse.status).toBe(410);
    expect(reuse.body.error.code).toBe('TOKEN_USED');

    const byEmail = await c.post('/api/auth/login', { identifier: email, password: 'Strong#Pass9' });
    expect(byEmail.status).toBe(200);
    expect(byEmail.body.data.roles).toContain('CANDIDATE');
    expect(byEmail.body.data.isStaff).toBe(false);
    const c2 = await new Client().init();
    const byMobile = await c2.post('/api/auth/login', { identifier: `0${mob}`, password: 'Strong#Pass9' });
    expect(byMobile.status).toBe(200);
  });

  it('rejects duplicates and invalid input with field errors', async () => {
    const c = await new Client().init();
    const existing = await createUser();
    const dupEmail = await c.post('/api/auth/register', { firstName: 'X', email: existing.email, mobile: mobile(), acceptTerms: true });
    expect(dupEmail.status).toBe(409);
    expect(dupEmail.body.error.code).toBe('EMAIL_TAKEN');
    const dupMobile = await c.post('/api/auth/register', { firstName: 'X', email: `n${uniq()}@test.local`, mobile: existing.user.mobile, acceptTerms: true });
    expect(dupMobile.body.error.code).toBe('MOBILE_TAKEN');
    const pending = await createUser({ status: 'PENDING_ACTIVATION' });
    const dupPending = await c.post('/api/auth/register', { firstName: 'X', email: pending.email, mobile: mobile(), acceptTerms: true });
    expect(dupPending.body.error.code).toBe('EMAIL_PENDING_ACTIVATION');
    const bad = await c.post('/api/auth/register', { firstName: '', email: 'not-an-email', mobile: '12345', acceptTerms: false });
    expect(bad.status).toBe(422);
    const paths = bad.body.error.details.map((d: { path: string }) => d.path);
    expect(paths).toEqual(expect.arrayContaining(['firstName', 'email', 'mobile', 'acceptTerms']));
  });

  it('expired and superseded setup links are rejected', async () => {
    const c = await new Client().init();
    const u = await createUser({ status: 'PENDING_ACTIVATION' });
    await c.post('/api/auth/password/setup/resend', { email: u.email });
    const first = await tokenFromEmail(u.email);
    await c.post('/api/auth/password/setup/resend', { email: u.email });
    const second = await tokenFromEmail(u.email);
    expect(second).not.toBe(first);
    expect((await c.post('/api/auth/password/setup/validate', { token: first })).body.error.code).toBe('TOKEN_INVALID');
    await prisma.authToken.updateMany({ where: { userId: u.user.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const expired = await c.post('/api/auth/password/setup/validate', { token: second });
    expect(expired.status).toBe(410);
    expect(expired.body.error.code).toBe('TOKEN_EXPIRED');
  });
});

describe('login security (PRD §7)', () => {
  it('locks after 5 failed attempts and unlocks via reset', async () => {
    const u = await createUser();
    const c = await new Client().init();
    for (let i = 0; i < 4; i++) expect((await c.post('/api/auth/login', { identifier: u.email, password: 'wrong-pass1' })).status).toBe(401);
    const fifth = await c.post('/api/auth/login', { identifier: u.email, password: 'wrong-pass1' });
    expect(fifth.status).toBe(423);
    const correctWhileLocked = await c.post('/api/auth/login', { identifier: u.email, password: u.password });
    expect(correctWhileLocked.status).toBe(423);

    const forgot = await c.post('/api/auth/password/forgot', { email: u.email });
    expect(forgot.status).toBe(200);
    const token = await tokenFromEmail(u.email, 'PASSWORD_RESET');
    const reset = await c.post('/api/auth/password/reset', { token, password: 'Another#Pass7', confirmPassword: 'Another#Pass7' });
    expect(reset.status).toBe(200);
    expect((await c.post('/api/auth/login', { identifier: u.email, password: 'Another#Pass7' })).status).toBe(200);
  });

  it('forgot password never reveals whether an account exists', async () => {
    const c = await new Client().init();
    const a = await c.post('/api/auth/password/forgot', { email: `nobody${uniq()}@test.local` });
    const u = await createUser();
    const b = await c.post('/api/auth/password/forgot', { email: u.email });
    expect(a.status).toBe(200);
    expect(a.body).toEqual(b.body);
  });

  it('inactive users are told they are deactivated; reset revokes sessions', async () => {
    const u = await createUser();
    const c = await new Client().init();
    expect((await c.post('/api/auth/login', { identifier: u.email, password: u.password })).status).toBe(200);
    expect((await c.get('/api/me/profile')).status).toBe(200);
    await c.post('/api/auth/password/forgot', { email: u.email });
    const token = await tokenFromEmail(u.email, 'PASSWORD_RESET');
    await new Client().init().then((x) => x.post('/api/auth/password/reset', { token, password: 'Brand#New55', confirmPassword: 'Brand#New55' }));
    expect((await c.get('/api/me/profile')).status).toBe(401);

    await prisma.user.update({ where: { id: u.user.id }, data: { status: 'INACTIVE' } });
    const res = await c.post('/api/auth/login', { identifier: u.email, password: 'Brand#New55' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('ACCOUNT_INACTIVE');
  });

  it('enforces CSRF on state-changing requests', async () => {
    const c = await new Client().init();
    const res = await c.agent.post('/api/auth/login').send({ identifier: 'a@b.com', password: 'x' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_INVALID');
  });

  it('change password requires the current password and logout ends the session', async () => {
    const u = await createUser();
    const c = await new Client().init();
    await c.post('/api/auth/login', { identifier: u.email, password: u.password });
    expect((await c.post('/api/me/password', { currentPassword: 'nope', newPassword: 'Next#Pass11', confirmPassword: 'Next#Pass11' })).body.error.code).toBe('INVALID_CURRENT_PASSWORD');
    expect((await c.post('/api/me/password', { currentPassword: u.password, newPassword: 'Next#Pass11', confirmPassword: 'Next#Pass11' })).status).toBe(200);
    expect((await c.post('/api/auth/logout')).status).toBe(204);
    expect((await c.get('/api/auth/me')).body.data).toBeNull();
  });
});
