import { describe, expect, it, beforeAll } from 'vitest';
import { buildPublishedExam, Client, login, prisma, startAndClaim, uniq } from './helpers.js';
import { buildMockWebhook } from '../src/modules/commerce/provider.js';

let admin: Awaited<ReturnType<typeof login>>;
beforeAll(async () => {
  admin = await login(['SUPER_ADMIN']);
});

const csv = (rows: string[][]) => rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n');

describe('CSV import (PRD §30)', () => {
  it('validates rows, blocks all-or-nothing with errors, supports partial import and history', async () => {
    const subject = await admin.post('/api/admin/subjects', { name: `Import Subject ${uniq()}`, code: `IS${uniq()}`.slice(0, 18) });
    const sname = subject.body.data.name;
    const header = ['Question ID', 'Question Type', 'Question Text', 'Subject', 'Option A', 'Option B', 'Option C', 'Option D', 'Correct Answer', 'Marks', 'Negative Marks', 'Passage Code', 'Passage Text', 'Reason Text'];
    const id = uniq().toUpperCase();
    const file = csv([
      header,
      [`A-${id}`, 'MCQ', 'Capital of France?', sname, 'Paris', 'Rome', 'Berlin', 'Madrid', 'A', '2', '-0.5', '', '', ''],
      [`B-${id}`, 'MCQS', 'Bad type row', sname, 'a', 'b', '', '', 'A', '1', '0', '', '', ''],
      [`C-${id}`, 'SINGLE_CHOICE', 'Missing answer', sname, 'a', 'b', '', '', '', '1', '0', '', '', ''],
      [`D-${id}`, 'SINGLE_CHOICE', 'Bad marks', sname, 'a', 'b', '', '', 'A', 'two', '0', '', '', ''],
      [`E-${id}`, 'NUMERICAL', 'Square root of 144?', sname, '', '', '', '', '12', '1', '0', '', '', ''],
      [`F-${id}`, 'COMPREHENSION', 'Main idea?', sname, 'x', 'y', '', '', 'B', '1', '0', `P-${id}`, 'A short passage.', ''],
      [`G-${id}`, 'ASSERTION_REASON', 'A is true', sname, '', '', '', '', 'A', '1', '0', '', '', 'R explains A'],
      [`H-${id}`, 'MCQ', 'Capital of France?', sname, 'Paris', 'Rome', 'Berlin', 'Madrid', 'A', '2', '0.5', '', '', ''],
      [`I-${id}`, 'SINGLE_CHOICE', 'Wrong subject', 'No Such Subject', 'a', 'b', '', '', 'A', '1', '0', '', '', ''],
    ]);
    const up = await admin.agent.post('/api/admin/imports').set('X-CSRF-Token', admin.csrf).attach('file', Buffer.from(file), 'questions.csv');
    expect(up.status).toBe(201);
    const imp = up.body.data;
    expect(imp.totalRows).toBe(9);
    expect(imp.validRows).toBe(4);
    expect(imp.errorRows).toBe(5);
    const msgs = imp.issues.flatMap((i: { row: number; errors: string[] }) => i.errors.map((e) => `Row ${i.row}: ${e}`));
    expect(msgs).toEqual(expect.arrayContaining(["Row 3: Invalid Question Type 'MCQS'.", 'Row 4: Correct Answer is missing.', 'Row 5: Invalid Marks.', 'Row 9: Duplicate of row 2.', "Row 10: Subject 'No Such Subject' not found."]));

    const blocked = await admin.post(`/api/admin/imports/${imp.id}/commit`, { mode: 'ALL_OR_NOTHING' });
    expect(blocked.body.error.code).toBe('IMPORT_HAS_ERRORS');
    const errorsCsv = await admin.get(`/api/admin/imports/${imp.id}/errors.csv`);
    expect(errorsCsv.text).toContain('Invalid Question Type');

    const commit = await admin.post(`/api/admin/imports/${imp.id}/commit`, { mode: 'VALID_ONLY' });
    expect(commit.status).toBe(200);
    expect(commit.body.data.status).toBe('PARTIAL');
    expect(commit.body.data.importedRows).toBe(4);
    const again = await admin.post(`/api/admin/imports/${imp.id}/commit`, { mode: 'VALID_ONLY' });
    expect(again.status).toBe(409);
    const q = await prisma.question.findUniqueOrThrow({ where: { code: `A-${id}` }, include: { currentVersion: true } });
    expect(Number(q.currentVersion!.defaultNegativeMarks)).toBe(0.5);
    expect(await prisma.passage.count({ where: { code: `P-${id}` } })).toBe(1);
    const hist = await admin.get('/api/admin/imports');
    expect(hist.body.data[0].importCode).toMatch(/^IMP-\d{8}-\d{4}$/);
  });

  it('rejects malformed files and imports into an exam section', async () => {
    const bad = await admin.agent.post('/api/admin/imports').set('X-CSRF-Token', admin.csrf).attach('file', Buffer.from('foo,bar\n1,2'), 'x.csv');
    expect(bad.body.data.status).toBe('FAILED');
    expect(bad.body.data.fileError).toMatch(/Missing required column/);
    const notCsv = await admin.agent.post('/api/admin/imports').set('X-CSRF-Token', admin.csrf).attach('file', Buffer.from('x'), 'x.xlsx');
    expect(notCsv.body.error.code).toBe('NOT_CSV');

    const cat = await admin.post('/api/admin/categories', { name: `Imp ${uniq()}` });
    const exam = await admin.post('/api/admin/exams', { name: 'Import target', code: `IMPT-${uniq()}`.toUpperCase(), categoryId: cat.body.data.id, durationMinutes: 10 });
    const sec = await admin.post(`/api/admin/exams/${exam.body.data.id}/sections`, { name: 'Maths' });
    const file = csv([['Question Type', 'Question Text', 'Section', 'Correct Answer'], ['TF', `Is 2 even ${uniq()}?`, 'Maths', 'TRUE'], ['FIB', `2+2 = {{1}} ${uniq()}`, 'maths', '4|four']]);
    const up = await admin.agent.post('/api/admin/imports').set('X-CSRF-Token', admin.csrf).field('targetExamId', exam.body.data.id).attach('file', Buffer.from(file), 'q.csv');
    expect(up.body.data.errorRows).toBe(0);
    await admin.post(`/api/admin/imports/${up.body.data.id}/commit`, { mode: 'ALL_OR_NOTHING' });
    expect(await prisma.examQuestion.count({ where: { sectionId: sec.body.data.id } })).toBe(2);
  });
});

describe('RBAC (PRD §3)', () => {
  it('enforces permissions per role and protects the last super admin', async () => {
    const content = await login(['CONTENT_MANAGER']);
    const candidate = await login();
    const reports = await login(['REPORT_MANAGER']);
    expect((await candidate.get('/api/admin/dashboard')).status).toBe(403);
    expect((await content.get('/api/admin/questions')).status).toBe(200);
    const ex = await buildPublishedExam(admin);
    expect((await content.post(`/api/admin/exams/${ex.examId}/close`, {})).status).toBe(403);
    expect((await content.get('/api/admin/users')).status).toBe(403);
    expect((await reports.get('/api/admin/reports/exam-performance')).status).toBe(200);
    expect((await reports.post('/api/admin/roles', { name: 'Hacker', permissionCodes: ['settings.manage'] })).status).toBe(403);

    // custom role: grant and revoke takes effect immediately
    const role = await admin.post('/api/admin/roles', { name: `Auditor ${uniq()}`, permissionCodes: ['admin.access', 'audit.read'] });
    expect(role.status).toBe(201);
    const u = await login();
    expect((await u.get('/api/admin/audit-logs')).status).toBe(403);
    await admin.put(`/api/admin/users/${u.user.id}/roles`, { roleIds: [role.body.data.id] });
    expect((await u.get('/api/admin/audit-logs')).status).toBe(200);
    await admin.patch(`/api/admin/roles/${role.body.data.id}`, { name: role.body.data.name, permissionCodes: ['admin.access'] });
    expect((await u.get('/api/admin/audit-logs')).status).toBe(403);
    expect((await admin.delete(`/api/admin/roles/${role.body.data.id}`)).body.error.code).toBe('IN_USE');

    // last super admin cannot deactivate themselves; system role undeletable
    expect((await admin.post(`/api/admin/users/${admin.user.id}/deactivate`, { reason: 'test' })).body.error.code).toBe('SELF_ACTION');
    const sa = await prisma.role.findUniqueOrThrow({ where: { code: 'SUPER_ADMIN' } });
    expect((await admin.delete(`/api/admin/roles/${sa.id}`)).body.error.code).toBe('SYSTEM_ROLE');
    // privilege escalation: an ADMIN cannot assign SUPER_ADMIN
    const ops = await login(['ADMIN']);
    expect((await ops.put(`/api/admin/users/${candidate.user.id}/roles`, { roleIds: [sa.id] })).status).toBe(403);
  });

  it('audits administrative actions', async () => {
    const u = await login();
    await admin.post(`/api/admin/users/${u.user.id}/deactivate`, { reason: 'Spam account' });
    const logs = await admin.get(`/api/admin/audit-logs?entityId=${u.user.id}`);
    expect(logs.body.data.some((l: { action: string; after: { reason: string } }) => l.action === 'USER_DEACTIVATED' && l.after.reason === 'Spam account')).toBe(true);
    expect((await u.get('/api/me/profile')).status).toBe(401);
  });
});

describe('payments & entitlements (PRD §34, Phase 3)', () => {
  it('purchase → webhook → entitlement; duplicate/invalid webhooks; refund revokes', async () => {
    const ex = await buildPublishedExam(admin, { exam: { isFree: false, price: 199 } });
    const cand = await login();
    const blocked = await cand.post(`/api/exams/${ex.examId}/attempts`, { acceptInstructions: true });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('NOT_ENTITLED');

    const order = await cand.post('/api/orders', { examId: ex.examId }, { 'Idempotency-Key': `k-${uniq()}` });
    expect(order.status).toBe(201);
    expect(order.body.data.total).toBe(199);
    const pay = await cand.post(`/api/orders/${order.body.data.id}/pay`);
    expect(pay.body.data.checkoutUrl).toContain('/checkout/mock/');
    const paymentId = pay.body.data.paymentId;

    const forged = await new Client().init().then((c) => c.agent.post('/api/payments/webhooks/mock').set('x-mock-signature', 'bad').set('Content-Type', 'application/json').send(buildMockWebhook({ type: 'payment.succeeded', reference: paymentId, paymentId: 'p1', amount: 199 }).body));
    expect(forged.status).toBe(400);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.body.data.id } })).status).toBe('PENDING');

    const hook = buildMockWebhook({ type: 'payment.succeeded', reference: paymentId, paymentId: 'mock_pay_1', amount: 199, eventId: `evt_${uniq()}` });
    const deliver = () => new Client().agent.post('/api/payments/webhooks/mock').set('x-mock-signature', hook.signature).set('Content-Type', 'application/json').send(hook.body);
    const [d1, d2] = [await deliver(), await deliver()];
    expect(d1.status).toBe(200);
    expect(d2.body.duplicate).toBe(true);
    const paid = await cand.get(`/api/orders/${order.body.data.id}`);
    expect(paid.body.data.status).toBe('PAID');
    expect(paid.body.data.invoice.invoiceNo).toMatch(/^INV-\d{4}-\d{6}$/);
    expect(await prisma.entitlement.count({ where: { userId: cand.user.id, examId: ex.examId, status: 'ACTIVE' } })).toBe(1);
    expect((await cand.post('/api/orders', { examId: ex.examId })).body.error.code).toBe('ALREADY_ENTITLED');
    expect((await cand.get(`/api/orders/${order.body.data.id}/invoice.pdf`)).headers['content-type']).toBe('application/pdf');

    const a = await startAndClaim(cand, ex.examId);
    expect(a.attemptId).toBeTruthy();

    const finance = await login(['FINANCE_MANAGER']);
    const refund = await finance.post(`/api/admin/commerce/payments/${paymentId}/refund`, { reason: 'Customer request' });
    expect(refund.status).toBe(200);
    expect((await finance.post(`/api/admin/commerce/payments/${paymentId}/refund`, { reason: 'again' })).body.error.code).toBe('ALREADY_REFUNDED');
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.body.data.id } })).status).toBe('REFUNDED');
    expect(await prisma.entitlement.count({ where: { userId: cand.user.id, examId: ex.examId, status: 'ACTIVE' } })).toBe(0);
  });

  it('coupons: 100% discount completes without payment; failed payment can be retried', async () => {
    const ex = await buildPublishedExam(admin, { exam: { isFree: false, price: 99 } });
    const code = `FREE${uniq()}`.toUpperCase().slice(0, 20);
    await admin.post('/api/admin/commerce/coupons', { code, type: 'PERCENT', value: 100, perUserLimit: 1 });
    const cand = await login();
    const bad = await cand.post('/api/orders', { examId: ex.examId, couponCode: 'NOPE' });
    expect(bad.status).toBe(422);
    const order = await cand.post('/api/orders', { examId: ex.examId, couponCode: code });
    expect(order.body.data.total).toBe(0);
    const pay = await cand.post(`/api/orders/${order.body.data.id}/pay`);
    expect(pay.body.data.completed).toBe(true);
    expect((await cand.get(`/api/orders/${order.body.data.id}`)).body.data.status).toBe('PAID');

    const other = await login();
    const o2 = await other.post('/api/orders', { examId: ex.examId });
    const p2 = await other.post(`/api/orders/${o2.body.data.id}/pay`);
    const fail = await other.post(`/api/payments/mock/${p2.body.data.paymentId}/complete`, { outcome: 'failure' });
    expect(fail.body.data.status).toBe('FAILED');
    expect((await other.get(`/api/orders/${o2.body.data.id}`)).body.data.status).toBe('FAILED');
    const p3 = await other.post(`/api/orders/${o2.body.data.id}/pay`);
    const ok = await other.post(`/api/payments/mock/${p3.body.data.paymentId}/complete`, { outcome: 'success' });
    expect(ok.body.data.status).toBe('SUCCEEDED');
    expect((await other.get(`/api/orders/${o2.body.data.id}`)).body.data.status).toBe('PAID');
  });
});

describe('reports & dashboard (PRD §36)', () => {
  it('returns report data and CSV exports', async () => {
    const dash = await admin.get('/api/admin/dashboard');
    expect(dash.body.data.kpis.users).toBeGreaterThan(0);
    expect(dash.body.data.series).toHaveLength(30);
    for (const r of ['users-summary', 'registrations', 'exams-summary', 'exam-performance', 'subject-performance', 'candidates', 'orders', 'payments', 'revenue']) {
      const res = await admin.get(`/api/admin/reports/${r}`);
      expect(res.status, r).toBe(200);
      expect(res.body.data.columns.length, r).toBeGreaterThan(0);
    }
    const ex = await buildPublishedExam(admin);
    for (let i = 0; i < 4; i++) {
      const c = await login();
      const a = await startAndClaim(c, ex.examId);
      const q = a.state.questions[0];
      await c.post(`/api/attempts/${a.attemptId}/submit`, { items: q.type === 'NUMERICAL' ? [{ attemptQuestionId: q.id, seq: 1, response: { value: String(10 + i) } }] : [] }, { 'X-Attempt-Client': a.token });
    }
    const qa = await admin.get(`/api/admin/reports/question-analysis?examId=${ex.examId}`);
    expect(qa.body.data.summary.candidates).toBe(4);
    expect(qa.body.data.rows.length).toBeGreaterThan(0);
    const csvRes = await admin.get('/api/admin/reports/exam-performance?format=csv');
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text.charCodeAt(0)).toBe(0xfeff);
  });
});
