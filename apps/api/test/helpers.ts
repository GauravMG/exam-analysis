import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { hashPassword } from '../src/modules/auth/passwords.js';
import { invalidateSettings, updateSettings } from '../src/modules/settings/service.js';

let app: Express | null = null;
export const getApp = () => (app ??= createApp());

let seq = 0;
export const uniq = () => `${Date.now().toString(36)}${(seq++).toString(36)}`;
let mobileSeq = Math.floor(Math.random() * 400_000_000);
/** Unique valid Indian mobile number (10 digits starting with 9). */
export const mobile = () => `9${String(mobileSeq++).padStart(9, '0').slice(-9)}`;

/** A cookie-aware client that sends the CSRF header automatically. */
export class Client {
  agent = request.agent(getApp());
  csrf = '';
  async init() {
    const res = await this.agent.get('/api/auth/me');
    const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
    const c = cookies.find((x) => x.startsWith('csrf='));
    if (c) this.csrf = decodeURIComponent(c.split(';')[0].slice(5));
    return this;
  }
  get(url: string) {
    return this.agent.get(url);
  }
  post(url: string, body?: unknown, headers: Record<string, string> = {}) {
    return this.agent.post(url).set('X-CSRF-Token', this.csrf).set(headers).send(body as object);
  }
  put(url: string, body?: unknown, headers: Record<string, string> = {}) {
    return this.agent.put(url).set('X-CSRF-Token', this.csrf).set(headers).send(body as object);
  }
  patch(url: string, body?: unknown) {
    return this.agent.patch(url).set('X-CSRF-Token', this.csrf).send(body as object);
  }
  delete(url: string) {
    return this.agent.delete(url).set('X-CSRF-Token', this.csrf);
  }
}

export async function createUser(opts: { roles?: string[]; password?: string; email?: string; status?: 'ACTIVE' | 'PENDING_ACTIVATION' } = {}) {
  const roles = await prisma.role.findMany({ where: { code: { in: ['CANDIDATE', ...(opts.roles ?? [])] } } });
  const email = opts.email ?? `u${uniq()}@test.local`;
  const password = opts.password ?? 'Passw0rd!x';
  const user = await prisma.user.create({
    data: {
      firstName: 'Test',
      lastName: 'User',
      email,
      mobile: `+91${mobile()}`,
      status: opts.status ?? 'ACTIVE',
      passwordHash: opts.status === 'PENDING_ACTIVATION' ? null : await hashPassword(password),
      roles: { create: roles.map((r) => ({ roleId: r.id })) },
    },
  });
  return { user, email, password };
}

export async function login(roles: string[] = []) {
  const u = await createUser({ roles });
  const c = await new Client().init();
  const res = await c.post('/api/auth/login', { identifier: u.email, password: u.password });
  if (res.status !== 200) throw new Error(`login failed ${res.status} ${JSON.stringify(res.body)}`);
  return Object.assign(c, { user: u.user });
}

export async function setSettings(patch: Record<string, unknown>) {
  await updateSettings(patch as never, null);
  invalidateSettings();
}

/** Extracts a token from the latest email sent to an address. */
export async function tokenFromEmail(email: string, template?: string) {
  const n = await prisma.notification.findFirst({ where: { toAddress: email, ...(template ? { templateCode: template } : {}) }, orderBy: { createdAt: 'desc' } });
  const m = n?.bodyText.match(/token=([A-Za-z0-9_-]+)/);
  if (!m) throw new Error(`no token email for ${email}`);
  return m[1];
}

/** Builds and publishes an exam through the admin API. Returns ids. */
export async function buildPublishedExam(
  admin: Client,
  opts: {
    settings?: Record<string, unknown>;
    questions?: Record<string, unknown>[];
    exam?: Record<string, unknown>;
  } = {},
) {
  const cat = await admin.post('/api/admin/categories', { name: `Cat ${uniq()}` });
  const subject = await admin.post('/api/admin/subjects', { name: `Subj ${uniq()}`, code: `S${uniq()}`.slice(0, 18) });
  const questions = opts.questions ?? [
    { type: 'SINGLE_CHOICE', content: { text: 'Capital of India?', options: [{ text: 'Mumbai' }, { text: 'New Delhi' }, { text: 'Pune' }, { text: 'Goa' }], correct: ['B'], explanation: 'New Delhi.' } },
    { type: 'NUMERICAL', content: { text: '15% of 80?', answer: { min: 12, max: 12 } } },
    { type: 'TRUE_FALSE', content: { text: 'Sky is blue.', correct: ['A'] } },
  ];
  const qids: string[] = [];
  for (const q of questions) {
    const r = await admin.post('/api/admin/questions', { subjectId: subject.body.data.id, defaultMarks: 2, defaultNegativeMarks: 0.5, ...q });
    if (r.status !== 201) throw new Error(`question create failed ${JSON.stringify(r.body)}`);
    qids.push(r.body.data.id);
  }
  const code = `EX-${uniq()}`.toUpperCase();
  const exam = await admin.post('/api/admin/exams', { name: `Exam ${code}`, code, categoryId: cat.body.data.id, durationMinutes: 30, maxAttempts: 2, settings: opts.settings ?? {}, ...(opts.exam ?? {}) });
  if (exam.status !== 201) throw new Error(`exam create failed ${JSON.stringify(exam.body)}`);
  const examId = exam.body.data.id as string;
  const sec = await admin.post(`/api/admin/exams/${examId}/sections`, { name: 'Section A', subjectId: subject.body.data.id });
  await admin.post(`/api/admin/sections/${sec.body.data.id}/questions`, { questionIds: qids });
  const rv = await admin.post(`/api/admin/exams/${examId}/submit-review`);
  if (rv.status !== 200) throw new Error(`review failed ${JSON.stringify(rv.body)}`);
  const pub = await admin.post(`/api/admin/exams/${examId}/publish`);
  if (pub.status !== 200) throw new Error(`publish failed ${JSON.stringify(pub.body)}`);
  return { examId, slug: pub.body.data.slug as string, sectionId: sec.body.data.id as string, questionIds: qids, subjectId: subject.body.data.id as string, categoryId: cat.body.data.id as string };
}

export async function startAndClaim(c: Client, examId: string) {
  const start = await c.post(`/api/exams/${examId}/attempts`, { acceptInstructions: true });
  if (![200, 201].includes(start.status)) throw new Error(`start failed ${start.status} ${JSON.stringify(start.body)}`);
  const attemptId = start.body.data.attemptId as string;
  const claim = await c.post(`/api/attempts/${attemptId}/claim`);
  const token = claim.body.data.clientToken as string;
  const state = await c.get(`/api/attempts/${attemptId}`);
  return { attemptId, token, state: state.body.data };
}

export { prisma };
