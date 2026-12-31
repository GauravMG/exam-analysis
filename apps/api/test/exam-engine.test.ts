import { describe, expect, it, beforeAll } from 'vitest';
import { buildPublishedExam, login, prisma, startAndClaim, setSettings, type Client } from './helpers.js';
import { autoSubmitExpiredAttempts } from '../src/modules/attempts/service.js';

type Q = { id: string; type: string; options?: { key: string; text: string }[] };

let admin: Client & { user: { id: string } };
beforeAll(async () => {
  admin = await login(['SUPER_ADMIN']);
});

const answerFor = (q: Q, correct: boolean) => {
  if (q.type === 'SINGLE_CHOICE') return { selected: [q.options!.find((o) => (o.text === 'New Delhi') === correct)!.key] };
  if (q.type === 'NUMERICAL') return { value: correct ? '12' : '13' };
  if (q.type === 'TRUE_FALSE') return { selected: [correct ? 'A' : 'B'] };
  throw new Error('unexpected');
};

describe('exam lifecycle & publishing (PRD §13)', () => {
  it('blocks publishing until valid, requires review, versions on republish', async () => {
    const cat = await admin.post('/api/admin/categories', { name: `Lifecycle ${Date.now()}` });
    const exam = await admin.post('/api/admin/exams', { name: 'Lifecycle exam', code: `LC-${Date.now()}`, categoryId: cat.body.data.id, durationMinutes: 10 });
    expect(exam.status).toBe(201);
    const id = exam.body.data.id;
    const dup = await admin.post('/api/admin/exams', { name: 'Dup', code: exam.body.data.code, categoryId: cat.body.data.id, durationMinutes: 10 });
    expect(dup.body.error.code).toBe('EXAM_CODE_TAKEN');
    const review = await admin.post(`/api/admin/exams/${id}/submit-review`);
    expect(review.status).toBe(409);
    expect(review.body.error.details.map((d: { message: string }) => d.message)).toContain('Add at least one section.');
    const direct = await admin.post(`/api/admin/exams/${id}/publish`);
    expect(direct.body.error.code).toBe('REVIEW_REQUIRED');
  });

  it('candidate sees published exam, versioning preserves history', async () => {
    const ex = await buildPublishedExam(admin);
    const detail = await admin.get(`/api/admin/exams/${ex.examId}`);
    expect(detail.body.data.status).toBe('ACTIVE');
    expect(detail.body.data.versions).toHaveLength(1);
    const pub = await (await login()).get(`/api/exams/${ex.slug}`);
    expect(pub.status).toBe(200);
    expect(pub.body.data.totalQuestions).toBe(3);
    expect(pub.body.data.viewer.canStart).toBe(true);

    const cand = await login();
    const { attemptId } = await startAndClaim(cand, ex.examId);
    // Edit a question after the attempt began → new version, attempt unchanged
    const q = await admin.get(`/api/admin/questions/${ex.questionIds[0]}`);
    const v1 = q.body.data.currentVersion.content;
    const upd = await admin.patch(`/api/admin/questions/${ex.questionIds[0]}`, {
      type: 'SINGLE_CHOICE',
      subjectId: ex.subjectId,
      defaultMarks: 2,
      defaultNegativeMarks: 0.5,
      content: { text: 'What is the capital city of India? (edited)', options: v1.options.map((o: { text: string }) => ({ text: o.text })), correct: ['B'], media: [] },
    });
    expect(upd.body.data.versionCreated).toBe(true);
    const after = await admin.get(`/api/admin/exams/${ex.examId}`);
    expect(after.body.data.hasUnpublishedChanges).toBe(true);
    const state = await cand.get(`/api/attempts/${attemptId}`);
    expect(state.body.data.questions.some((x: { text: string }) => x.text === 'Capital of India?')).toBe(true);
    // Unpublish is blocked once attempts exist
    expect((await admin.post(`/api/admin/exams/${ex.examId}/unpublish`)).body.error.code).toBe('HAS_ATTEMPTS');
    // Re-publish creates version 2 for new attempts
    const rp = await admin.post(`/api/admin/exams/${ex.examId}/publish`);
    expect(rp.status).toBe(200);
    expect(rp.body.data.versions).toHaveLength(2);
    const other = await login();
    const s2 = await startAndClaim(other, ex.examId);
    expect(s2.state.questions.some((x: { text: string }) => x.text.includes('(edited)'))).toBe(true);
  });
});

describe('attempt engine (PRD §17–24)', () => {
  it('full flow: answer, change answer, stale seq, submit idempotently, result & locking', async () => {
    const ex = await buildPublishedExam(admin, { settings: { randomizeQuestions: true, randomizeOptions: true, defaultMarks: 2, defaultNegativeMarks: 0.5 } });
    const cand = await login();
    const missing = await cand.post(`/api/exams/${ex.examId}/attempts`, {});
    expect(missing.status).toBe(422);
    const { attemptId, token, state } = await startAndClaim(cand, ex.examId);
    expect(state.questions).toHaveLength(3);
    expect(JSON.stringify(state.questions)).not.toMatch(/"correct"|"answer"|explanation/);
    // starting again resumes the same attempt
    const again = await cand.post(`/api/exams/${ex.examId}/attempts`, { acceptInstructions: true });
    expect(again.status).toBe(200);
    expect(again.body.data).toEqual({ attemptId, resumed: true });

    const qs: Q[] = state.questions;
    const sc = qs.find((q) => q.type === 'SINGLE_CHOICE')!;
    const num = qs.find((q) => q.type === 'NUMERICAL')!;
    const tf = qs.find((q) => q.type === 'TRUE_FALSE')!;
    const H = { 'X-Attempt-Client': token };
    // First choose wrong, then change to right (answer modification is allowed)
    let r = await cand.put(`/api/attempts/${attemptId}/answers`, { items: [{ attemptQuestionId: sc.id, seq: 1, response: answerFor(sc, false), visited: true }] }, H);
    expect(r.body.data.results[0].status).toBe('saved');
    r = await cand.put(`/api/attempts/${attemptId}/answers`, { items: [{ attemptQuestionId: sc.id, seq: 2, response: answerFor(sc, true) }] }, H);
    expect(r.body.data.results[0].status).toBe('saved');
    // A delayed retry of the older change must not overwrite
    r = await cand.put(`/api/attempts/${attemptId}/answers`, { items: [{ attemptQuestionId: sc.id, seq: 1, response: answerFor(sc, false) }] }, H);
    expect(r.body.data.results[0].status).toBe('stale');
    // invalid payload for one item does not block the others
    r = await cand.put(`/api/attempts/${attemptId}/answers`, {
      items: [
        { attemptQuestionId: num.id, seq: 1, response: { value: 'abc' } },
        { attemptQuestionId: tf.id, seq: 1, response: answerFor(tf, false), markedForReview: true },
      ],
    }, H);
    expect(r.body.data.results.map((x: { status: string }) => x.status)).toEqual(['invalid', 'saved']);
    // refresh restores state
    const restored = await cand.get(`/api/attempts/${attemptId}`);
    const rsc = restored.body.data.questions.find((q: Q) => q.id === sc.id);
    expect(rsc.state.response).toEqual(answerFor(sc, true));
    expect(restored.body.data.questions.find((q: Q) => q.id === tf.id).state.markedForReview).toBe(true);
    // wrong client token
    const wrong = await cand.put(`/api/attempts/${attemptId}/answers`, { items: [{ attemptQuestionId: num.id, seq: 2, response: { value: '12' } }] }, { 'X-Attempt-Client': 'other' });
    expect(wrong.body.error.code).toBe('ATTEMPT_CLIENT_REPLACED');

    // submit with a final batch (numerical correct), twice in parallel → one submission
    const [s1, s2] = await Promise.all([
      cand.post(`/api/attempts/${attemptId}/submit`, { items: [{ attemptQuestionId: num.id, seq: 5, response: { value: '12.0' } }] }, H),
      cand.post(`/api/attempts/${attemptId}/submit`, { items: [] }, H),
    ]);
    expect([s1.status, s2.status]).toEqual([200, 200]);
    expect(await prisma.result.count({ where: { attemptId } })).toBe(1);
    const res = await cand.get(`/api/attempts/${attemptId}/result`);
    expect(res.body.data.visibility.visible).toBe(true);
    // SC correct (+2), TF wrong (−0.5); numerical correct only if the final batch applied before submission
    const nr = await prisma.attemptQuestion.findUniqueOrThrow({ where: { id: num.id } });
    const expected = nr.outcome === 'CORRECT' ? 3.5 : 1.5;
    expect(res.body.data.result.obtainedMarks).toBe(expected);
    expect(res.body.data.result.maxMarks).toBe(6);
    const review = await cand.get(`/api/attempts/${attemptId}/result/questions`);
    expect(review.body.data).toHaveLength(3);
    expect(review.body.data.find((q: { id: string }) => q.id === sc.id).answerKey.correct).toEqual(['B']);
    expect(review.body.data.find((q: { id: string }) => q.id === sc.id).explanation).toBe('New Delhi.');
    // locked after submit
    const late = await cand.put(`/api/attempts/${attemptId}/answers`, { items: [{ attemptQuestionId: sc.id, seq: 9, response: answerFor(sc, false) }] }, H);
    expect(late.body.error.code).toBe('ATTEMPT_LOCKED');
    // scorecard pdf
    const pdf = await cand.get(`/api/attempts/${attemptId}/scorecard.pdf`);
    expect(pdf.headers['content-type']).toBe('application/pdf');
  });

  it('enforces max attempts, prevents IDOR and takes over clients', async () => {
    const ex = await buildPublishedExam(admin, { exam: { maxAttempts: 1 } });
    const cand = await login();
    const a = await startAndClaim(cand, ex.examId);
    // another tab claims → first token is rejected
    const claim2 = await cand.post(`/api/attempts/${a.attemptId}/claim`);
    const old = await cand.put(`/api/attempts/${a.attemptId}/answers`, { items: [{ attemptQuestionId: a.state.questions[0].id, seq: 1, visited: true }] }, { 'X-Attempt-Client': a.token });
    expect(old.body.error.code).toBe('ATTEMPT_CLIENT_REPLACED');
    const ok = await cand.put(`/api/attempts/${a.attemptId}/answers`, { items: [{ attemptQuestionId: a.state.questions[0].id, seq: 1, visited: true }] }, { 'X-Attempt-Client': claim2.body.data.clientToken });
    expect(ok.status).toBe(200);
    // other users cannot see the attempt
    const intruder = await login();
    expect((await intruder.get(`/api/attempts/${a.attemptId}`)).status).toBe(404);
    expect((await intruder.get(`/api/attempts/${a.attemptId}/result`)).status).toBe(404);
    await cand.post(`/api/attempts/${a.attemptId}/submit`, {}, { 'X-Attempt-Client': claim2.body.data.clientToken });
    const second = await cand.post(`/api/exams/${ex.examId}/attempts`, { acceptInstructions: true });
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('MAX_ATTEMPTS_REACHED');
    // invalidated attempts do not count
    await admin.post(`/api/admin/attempts/${a.attemptId}/invalidate`, { reason: 'Technical issue' });
    expect((await cand.post(`/api/exams/${ex.examId}/attempts`, { acceptInstructions: true })).status).toBe(201);
  });

  it('server-side timer: saves after deadline are rejected and expired attempts auto-submit', async () => {
    const ex = await buildPublishedExam(admin);
    const cand = await login();
    const a = await startAndClaim(cand, ex.examId);
    const before = Date.now();
    expect(new Date(a.state.attempt.deadlineAt).getTime() - before).toBeGreaterThan(29 * 60_000);
    await cand.put(`/api/attempts/${a.attemptId}/answers`, { items: [{ attemptQuestionId: a.state.questions[0].id, seq: 1, response: answerFor(a.state.questions[0], true) }] }, { 'X-Attempt-Client': a.token });
    // Move the deadline into the past (beyond grace)
    await prisma.attempt.update({ where: { id: a.attemptId }, data: { deadlineAt: new Date(Date.now() - 60_000) } });
    const late = await cand.put(`/api/attempts/${a.attemptId}/answers`, { items: [{ attemptQuestionId: a.state.questions[1].id, seq: 1, response: { value: '1' } }] }, { 'X-Attempt-Client': a.token });
    expect(late.body.error.code).toBe('ATTEMPT_TIME_OVER');
    const att = await prisma.attempt.findUniqueOrThrow({ where: { id: a.attemptId }, include: { result: true } });
    expect(att.status).toBe('AUTO_SUBMITTED');
    expect(att.submitType).toBe('AUTO_TIMEOUT');
    expect(att.result?.status).toBe('EVALUATED');
    expect(att.submittedAt!.getTime()).toBeLessThanOrEqual(Date.now() - 59_000);

    // Background job path
    const b = await startAndClaim(await login(), ex.examId);
    await prisma.attempt.update({ where: { id: b.attemptId }, data: { deadlineAt: new Date(Date.now() - 60_000) } });
    expect(await autoSubmitExpiredAttempts()).toBeGreaterThanOrEqual(1);
    expect((await prisma.attempt.findUniqueOrThrow({ where: { id: b.attemptId } })).status).toBe('AUTO_SUBMITTED');
  });

  it('closing an exam with force-submit, and CUT_OFF_AT_END deadline', async () => {
    const end = new Date(Date.now() + 10 * 60_000);
    const ex = await buildPublishedExam(admin, { exam: { endAt: end.toISOString() } });
    const cand = await login();
    const a = await startAndClaim(cand, ex.examId);
    expect(new Date(a.state.attempt.deadlineAt).getTime()).toBe(end.getTime());
    const close = await admin.post(`/api/admin/exams/${ex.examId}/close`, { forceSubmit: true });
    expect(close.body.data.forcedAttempts).toBe(1);
    expect((await prisma.attempt.findUniqueOrThrow({ where: { id: a.attemptId } })).submitType).toBe('AUTO_EXAM_CLOSED');
    expect((await cand.post(`/api/exams/${ex.examId}/attempts`, { acceptInstructions: true })).body.error.code).toBe('EXAM_NOT_OPEN');
  });
});

describe('result visibility & certificates (PRD §26–28)', () => {
  it('manual visibility hides results until published; certificates verify publicly', async () => {
    const ex = await buildPublishedExam(admin, { settings: { resultVisibility: 'MANUAL', certificate: { enabled: true, criteria: 'COMPLETION' } } });
    const cand = await login();
    const a = await startAndClaim(cand, ex.examId);
    await cand.post(`/api/attempts/${a.attemptId}/submit`, {}, { 'X-Attempt-Client': a.token });
    const hidden = await cand.get(`/api/attempts/${a.attemptId}/result`);
    expect(hidden.body.data.visibility.visible).toBe(false);
    expect(hidden.body.data.result).toBeNull();
    expect((await cand.get(`/api/attempts/${a.attemptId}/result/questions`)).body.error.code).toBe('RESULT_NOT_PUBLISHED');
    expect((await cand.get('/api/me/certificates')).body.data).toHaveLength(0);
    await admin.post(`/api/admin/exams/${ex.examId}/results/publish`);
    const shown = await cand.get(`/api/attempts/${a.attemptId}/result`);
    expect(shown.body.data.visibility.visible).toBe(true);
    expect(shown.body.data.certificate.status).toBe('ISSUED');
    const verify = await cand.get(`/api/certificates/verify/${shown.body.data.certificate.verificationCode}`);
    expect(verify.body.data.status).toBe('ISSUED');
    const pdf = await cand.get(`/api/certificates/${shown.body.data.certificate.id}/pdf`);
    expect(pdf.headers['content-type']).toBe('application/pdf');
  });

  it('answer-key correction and re-evaluation keep a revision', async () => {
    const ex = await buildPublishedExam(admin);
    const cand = await login();
    const a = await startAndClaim(cand, ex.examId);
    const sc = a.state.questions.find((q: Q) => q.type === 'SINGLE_CHOICE');
    const wrongKey = sc.options.find((o: { text: string }) => o.text === 'Mumbai').key;
    await cand.post(`/api/attempts/${a.attemptId}/submit`, { items: [{ attemptQuestionId: sc.id, seq: 1, response: { selected: [wrongKey] } }] }, { 'X-Attempt-Client': a.token });
    expect((await cand.get(`/api/attempts/${a.attemptId}/result`)).body.data.result.obtainedMarks).toBe(-0.5);
    const detail = await admin.get(`/api/admin/exams/${ex.examId}`);
    const vid = detail.body.data.currentVersionId;
    const corr = await admin.get(`/api/admin/exam-versions/${vid}/corrections`);
    const qv = corr.body.data.questions.find((q: { type: string }) => q.type === 'SINGLE_CHOICE').questionVersionId;
    await admin.post(`/api/admin/exam-versions/${vid}/corrections`, { questionVersionId: qv, action: 'BONUS', reason: 'Ambiguous question' });
    const re = await admin.post(`/api/admin/exam-versions/${vid}/reevaluate`, { reason: 'Bonus for Q1' });
    expect(re.body.data.reevaluated).toBeGreaterThanOrEqual(1);
    const after = await cand.get(`/api/attempts/${a.attemptId}/result`);
    expect(after.body.data.result.obtainedMarks).toBe(2);
    expect(after.body.data.result.revision).toBe(2);
    expect(await prisma.resultRevision.count({ where: { result: { attemptId: a.attemptId } } })).toBe(1);
  });
});

describe('settings-dependent review step', () => {
  it('allows direct publish when review is not required', async () => {
    await setSettings({ 'exam.requireReview': false });
    try {
      const cat = await admin.post('/api/admin/categories', { name: `Direct ${Date.now()}` });
      const q = await admin.post('/api/admin/questions', { type: 'TRUE_FALSE', content: { text: 'Direct?', correct: ['A'] } });
      const e = await admin.post('/api/admin/exams', { name: 'Direct publish', code: `DP-${Date.now()}`, categoryId: cat.body.data.id, durationMinutes: 5 });
      const s = await admin.post(`/api/admin/exams/${e.body.data.id}/sections`, { name: 'Only' });
      await admin.post(`/api/admin/sections/${s.body.data.id}/questions`, { questionIds: [q.body.data.id] });
      expect((await admin.post(`/api/admin/exams/${e.body.data.id}/publish`)).status).toBe(200);
    } finally {
      await setSettings({ 'exam.requireReview': true });
    }
  });
});
