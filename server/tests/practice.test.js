const { startDb, stopDb, clearDb, createUser, login, seedAcademics, createStudent, models } = require('./helpers');

const { Question, Setting } = models;

beforeAll(startDb);
afterAll(stopDb);
beforeEach(clearDb);

async function setup({ perSubject = 6 } = {}) {
  const ctx = await seedAcademics({ perSubject });
  const { subjects, cls } = ctx;
  await createStudent({ cls, regNumber: 'S1', subjects: [subjects.eng, subjects.mth, subjects.phy, subjects.chm] });
  const agent = await login('S1');
  return { ...ctx, agent };
}

describe('Practice and mock mode', () => {
  test('a past paper draws each subject from its chosen year, completed from other years when short', async () => {
    const { agent, subjects } = await setup({ perSubject: 50 });
    // Mathematics 2019 has only 12 questions; Physics 2019 has 45 (more than the 40 needed)
    const extra = (s, n, year) =>
      Question.insertMany(
        Array.from({ length: n }, (_, i) => ({
          subject: s._id, text: `${s.code} ${year} question ${i + 1}`, options: { A: 'a', B: 'b', C: 'c', D: 'd' }, correctAnswer: 'A', status: 'approved', year,
        }))
      );
    await extra(subjects.mth, 12, 2019);
    await extra(subjects.phy, 45, 2019);
    const meta = (await agent.get('/api/practice/meta')).body.subjects;
    expect(meta.find((s) => s.code === 'MTH').years.map((y) => y.year)).toEqual([2020, 2019]);

    const res = await agent.post('/api/practice').send({
      mode: 'mock',
      subjectIds: [subjects.eng, subjects.mth, subjects.phy, subjects.chm].map((s) => String(s._id)),
      years: [
        { subject: String(subjects.mth._id), year: 2019 },
        { subject: String(subjects.phy._id), year: 2019 },
      ],
    });
    expect(res.status).toBe(201);
    const bySubject = (s) => res.body.questions.filter((q) => q.subject === String(s._id));
    // English is not tied to a year: 50 in the bank, all of them used (JAMB length 60)
    expect(bySubject(subjects.eng)).toHaveLength(50);
    // Mathematics: all 12 questions of 2019, then 28 from other years to reach 40
    const mth = bySubject(subjects.mth);
    expect(mth).toHaveLength(40);
    expect(mth.filter((q) => q.text.includes('2019'))).toHaveLength(12);
    // Physics: 40 of its 45 questions from 2019, none from other years
    const phy = bySubject(subjects.phy);
    expect(phy).toHaveLength(40);
    expect(phy.every((q) => q.text.includes('2019'))).toBe(true);
    expect(res.body.papers).toEqual([
      { subject: String(subjects.mth._id), year: 2019, fromYear: 12, fromOtherYears: 28 },
      { subject: String(subjects.phy._id), year: 2019, fromYear: 40, fromOtherYears: 0 },
    ]);

    // Practice in the JAMB length takes a year for each of several subjects too
    const practice = await agent.post('/api/practice').send({
      mode: 'practice', jamb: true, subjectIds: [String(subjects.mth._id)], years: [{ subject: String(subjects.mth._id), year: 2019 }],
    });
    expect(practice.status).toBe(201);
    expect(practice.body.questions).toHaveLength(40);
    expect(practice.body.papers[0]).toMatchObject({ year: 2019, fromYear: 12, fromOtherYears: 28 });
  });

  test('subjects and topics are limited to the student combination on the server', async () => {
    const { agent, subjects } = await setup();
    const list = await agent.get('/api/subjects');
    expect(list.body.items.map((s) => s.code).sort()).toEqual(['CHM', 'ENG', 'MTH', 'PHY']);

    const topics = await agent.get(`/api/topics?subject=${subjects.bio._id}`);
    expect(topics.status).toBe(403);

    const res = await agent.post('/api/practice').send({ mode: 'practice', subjectId: String(subjects.bio._id) });
    expect(res.status).toBe(403);
  });

  test('practice is marked only when it is submitted, then shows the score and every correction', async () => {
    const { agent, subjects, topic } = await setup();
    const start = await agent.post('/api/practice').send({ mode: 'practice', subjectId: String(subjects.mth._id), topicId: String(topic._id), count: 5 });
    expect(start.status).toBe(201);
    expect(start.body.questions).toHaveLength(5);
    expect(JSON.stringify(start.body.questions)).not.toMatch(/correctAnswer/);
    const id = start.body._id;
    const [q, q2, q3] = start.body.questions;

    // Answering saves the choice but reveals nothing, and the answer can still be changed
    const ans = await agent.post(`/api/practice/${id}/answer`).send({ questionId: q._id, answer: 'C' });
    expect(ans.status).toBe(200);
    expect(ans.body).toEqual({ questionId: q._id, answer: 'C', answeredCount: 1 });
    const change = await agent.put(`/api/practice/${id}/answers`).send({ answers: { [q._id]: 'B', [q2._id]: 'A' } });
    expect(change.status).toBe(200);
    const during = await agent.get(`/api/practice/${id}`);
    expect(during.body.answers).toEqual({ [q._id]: 'B', [q2._id]: 'A' });
    expect(during.body.feedback).toBeUndefined();
    expect(JSON.stringify(during.body)).not.toMatch(/correctAnswer|explanation|Because B/);
    const early = await agent.get(`/api/practice/${id}/review`);
    expect(early.status).toBe(400);
    expect(JSON.stringify(early.body)).not.toMatch(/Because B/);

    // Submitting marks everything (answers sent with it count) and returns the corrections at once
    const done = await agent.post(`/api/practice/${id}/submit`).send({ answers: { [q2._id]: null, [q3._id]: 'B' } });
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ status: 'submitted', answeredCount: 2, correctCount: 2, score: 40, maxScore: 100 });
    expect(done.body.questions[0]).toMatchObject({ chosen: 'B', correct: true, correctAnswer: 'B' });
    expect(done.body.questions[0].explanation).toMatch(/Because B/);
    expect(done.body.questions[1]).toMatchObject({ chosen: null, correct: false, correctAnswer: 'B' });
    expect((await agent.get(`/api/practice/${id}/review`)).status).toBe(200);
    const late = await agent.put(`/api/practice/${id}/answers`).send({ answers: { [q2._id]: 'B' } });
    expect(late.status).toBe(410);

    const bookmark = await agent.post('/api/bookmarks').send({ questionId: q._id });
    expect(bookmark.status).toBe(201);
    const bookmarks = await agent.get('/api/bookmarks');
    expect(bookmarks.body.items).toHaveLength(1);
  });

  test('practice can cover several subjects at once', async () => {
    const { agent, subjects } = await setup();
    const ids = [subjects.eng, subjects.phy, subjects.chm].map((s) => String(s._id));
    const res = await agent.post('/api/practice').send({ mode: 'practice', subjectIds: ids, count: 5 });
    expect(res.status).toBe(201);
    expect(res.body.questions).toHaveLength(15);
    expect(res.body.subjects.map((s) => s.code).sort()).toEqual(['CHM', 'ENG', 'PHY']);
    // Only subjects in the student's own combination
    const other = await agent.post('/api/practice').send({ mode: 'practice', subjectIds: [String(subjects.bio._id)], count: 5 });
    expect(other.status).toBe(403);
  });

  test('JAMB-length practice gives 60 Use of English and 40 for other subjects', async () => {
    const { agent, subjects } = await setup({ perSubject: 70 });
    const res = await agent.post('/api/practice').send({ mode: 'practice', subjectIds: [subjects.eng, subjects.phy].map((s) => String(s._id)), jamb: true });
    expect(res.status).toBe(201);
    const perSubject = (id) => res.body.questions.filter((q) => q.subject === String(id)).length;
    expect(perSubject(subjects.eng._id)).toBe(60);
    expect(perSubject(subjects.phy._id)).toBe(40);
  });

  test('timed practice runs at JAMB pace and is marked when the time runs out', async () => {
    const { agent, subjects } = await setup({ perSubject: 70 });
    const res = await agent.post('/api/practice').send({ mode: 'practice', subjectIds: [subjects.eng, subjects.phy].map((s) => String(s._id)), jamb: true, timed: true });
    expect(res.status).toBe(201);
    expect(res.body.durationMinutes).toBe(67); // 100 questions x 40 seconds
    const [first, second] = res.body.questions;
    const saved = await agent.post(`/api/practice/${res.body._id}/answer`).send({ questionId: first._id, answer: 'B' });
    expect(saved.status).toBe(200);
    expect(saved.body.correct).toBeUndefined();

    await models.PracticeAttempt.updateOne({ _id: res.body._id }, { $set: { expiresAt: new Date(Date.now() - 60000) } });
    const late = await agent.post(`/api/practice/${res.body._id}/answer`).send({ questionId: second._id, answer: 'B' });
    expect(late.status).toBe(410);
    expect(late.body.code).toBe('TIME_UP');
    const after = await agent.get(`/api/practice/${res.body._id}`);
    expect(after.body.status).toBe('submitted');
    // Marked automatically when the time ran out: the saved answer counts, the late one does not
    const result = await agent.get(`/api/practice/${res.body._id}/review`);
    expect(result.body).toMatchObject({ answeredCount: 1, correctCount: 1, score: 1 });
    expect(after.body.feedback[first._id]).toMatchObject({ correct: true, correctAnswer: 'B' });

    // Untimed practice has no clock
    const free = await agent.post('/api/practice').send({ mode: 'practice', subjectId: String(subjects.phy._id), count: 10 });
    expect(free.body.expiresAt).toBeUndefined();
  });

  test('exam-only questions never appear in practice', async () => {
    const { agent, subjects } = await setup();
    await Question.updateMany({ subject: subjects.phy._id }, { $set: { examOnly: true } });
    const res = await agent.post('/api/practice').send({ mode: 'practice', subjectId: String(subjects.phy._id) });
    expect(res.status).toBe(404);
  });

  test('mock exam is graded on the server with per-subject scores', async () => {
    const { agent, subjects } = await setup({ perSubject: 70 });
    const start = await agent.post('/api/practice').send({
      mode: 'mock',
      subjectIds: [subjects.eng, subjects.mth].map((s) => String(s._id)),
      count: 5,
      durationMinutes: 10,
    });
    expect(start.status).toBe(201);
    // JAMB format whatever the browser asks for: 60 Use of English + 40 Mathematics, 40 seconds a question
    expect(start.body.questions).toHaveLength(100);
    expect(start.body.durationMinutes).toBe(67);
    const answers = Object.fromEntries(start.body.questions.map((q) => [q._id, q.subject === String(subjects.eng._id) ? 'B' : 'A']));
    const save = await agent.put(`/api/practice/${start.body._id}/answers`).send({ answers });
    expect(save.status).toBe(200);
    const submit = await agent.post(`/api/practice/${start.body._id}/submit`).send({});
    expect(submit.status).toBe(200);
    expect(submit.body.score).toBe(100);
    expect(submit.body.maxScore).toBe(200);
    expect(submit.body.questions[0].correctAnswer).toBe('B');

    const analytics = await agent.get('/api/analytics/me');
    expect(analytics.status).toBe(200);
    expect(analytics.body.totals.mockExams).toBe(1);
  });

  test('a subscription can be required for practice and unlocked with a code', async () => {
    const { agent, subjects } = await setup();
    await Setting.create({ key: 'global', requireSubscription: true });
    const blocked = await agent.post('/api/practice').send({ mode: 'practice', subjectId: String(subjects.mth._id) });
    expect(blocked.status).toBe(402);

    await createUser({ name: 'Admin', regNumber: 'ADMIN', role: 'admin' });
    const admin = await login('ADMIN');
    const codes = await admin.post('/api/subscriptions/codes').send({ count: 1, plan: 'Term', days: 30 });
    const redeem = await agent.post('/api/subscriptions/redeem').send({ code: codes.body.codes[0] });
    expect(redeem.status).toBe(200);
    const reuse = await agent.post('/api/subscriptions/redeem').send({ code: codes.body.codes[0] });
    expect(reuse.status).toBe(400);

    const ok = await agent.post('/api/practice').send({ mode: 'practice', subjectId: String(subjects.mth._id) });
    expect(ok.status).toBe(201);
  });
});
