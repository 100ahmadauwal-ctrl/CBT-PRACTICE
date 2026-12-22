/**
 * The in-memory caches must never show old data for changes made through the app:
 * every change clears the cached copy at once.
 */
const { startDb, stopDb, clearDb, createUser, login, seedAcademics, createStudent, models } = require('./helpers');
const { TtlCache } = require('../src/services/memoryCache');

const { Question } = models;

beforeAll(startDb);
afterAll(stopDb);
beforeEach(clearDb);

async function setup() {
  const { subjects, cls } = await seedAcademics({ perSubject: 3 });
  await createUser({ name: 'Admin', regNumber: 'ADMIN', role: 'admin' });
  const student = await createStudent({
    name: 'Amina Bello',
    regNumber: 'S1',
    cls,
    subjects: [subjects.eng, subjects.mth, subjects.phy, subjects.chm],
  });
  const [admin, agent] = await Promise.all([login('ADMIN'), login('S1')]);
  return { subjects, cls, student, admin, agent };
}

describe('in-memory caches', () => {
  test('a suspended student is signed out on the next request', async () => {
    const { student, admin, agent } = await setup();
    expect((await agent.get('/api/auth/me')).status).toBe(200);
    expect((await admin.post(`/api/users/${student._id}/suspend`)).status).toBe(200);
    expect([401, 403]).toContain((await agent.get('/api/auth/me')).status);
  });

  test('a new login on another computer ends the old session at once', async () => {
    const { agent } = await setup();
    expect((await agent.get('/api/auth/me')).status).toBe(200);
    await login('S1');
    const res = await agent.get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('SESSION_REPLACED');
  });

  test('renamed subjects and changed combinations show at once', async () => {
    const { subjects, student, admin, agent } = await setup();
    const before = await agent.get('/api/auth/me');
    expect(before.body.user.subjects.map((s) => s.code)).toEqual(['ENG', 'CHM', 'MTH', 'PHY']);
    expect(before.body.user.class.name).toBe('SS3 A');

    expect((await admin.patch(`/api/subjects/${subjects.phy._id}`).send({ name: 'Physics (new)' })).status).toBe(200);
    const renamed = await agent.get('/api/auth/me');
    expect(renamed.body.user.subjects.find((s) => s.code === 'PHY').name).toBe('Physics (new)');

    const set = await admin.put(`/api/combinations/${student._id}`).send({ subjects: [subjects.mth._id, subjects.phy._id, subjects.bio._id].map(String) });
    expect(set.status).toBe(200);
    const after = await agent.get('/api/auth/me');
    expect(after.body.user.subjects.map((s) => s.code)).toEqual(['ENG', 'BIO', 'MTH', 'PHY']);
  });

  test('practice choices follow new and removed questions, and never show the bank size', async () => {
    const { subjects, agent } = await setup();
    const mth = async () => {
      const res = await agent.get('/api/practice/meta');
      expect(JSON.stringify(res.body)).not.toMatch(/questionCount|"count"/);
      return res.body.subjects.find((s) => s.code === 'MTH');
    };
    expect((await mth()).hasQuestions).toBe(true);
    expect((await mth()).years).toEqual([{ year: 2020 }]);
    await Question.create({ subject: subjects.mth._id, year: 2015, text: 'New one', options: { A: 'a', B: 'b', C: 'c', D: 'd' }, correctAnswer: 'A', status: 'approved' });
    expect((await mth()).years).toEqual([{ year: 2020 }, { year: 2015 }]);
    await Question.deleteMany({ subject: subjects.mth._id });
    const after = await mth();
    expect(after.hasQuestions).toBe(false);
    expect(after.topics).toEqual([]);
    expect(after.years).toEqual([]);

    const topics = await agent.get('/api/topics');
    expect(topics.status).toBe(200);
    expect(JSON.stringify(topics.body)).not.toMatch(/questionCount/);
  });

  test('a changed answer key is used for marking at once', async () => {
    const { subjects, agent } = await setup();
    const start = await agent.post('/api/practice').send({ mode: 'practice', subjectId: String(subjects.eng._id), count: 5 });
    expect(start.status).toBe(201);
    const qid = start.body.questions[0]._id;
    // Seeded questions have the answer B; the key is changed to C after the session started
    await Question.updateOne({ _id: qid }, { $set: { correctAnswer: 'C' } });
    await agent.post(`/api/practice/${start.body._id}/answer`).send({ questionId: qid, answer: 'C' });
    const res = await agent.post(`/api/practice/${start.body._id}/submit`);
    expect(res.status).toBe(200);
    expect(res.body.questions[0]).toMatchObject({ chosen: 'C', correct: true });
  });
});

describe('TtlCache', () => {
  test('callers that arrive together share one load, and entries expire', async () => {
    const cache = new TtlCache({ ttlMs: 30 });
    let loads = 0;
    const loader = async () => {
      loads += 1;
      await new Promise((r) => setTimeout(r, 10));
      return loads;
    };
    const values = await Promise.all([cache.wrap('k', loader), cache.wrap('k', loader), cache.wrap('k', loader)]);
    expect(values).toEqual([1, 1, 1]);
    expect(loads).toBe(1);
    await new Promise((r) => setTimeout(r, 40));
    expect(await cache.wrap('k', loader)).toBe(2);
  });

  test('a value loaded while the cache is cleared is not kept', async () => {
    const cache = new TtlCache({ ttlMs: 10000 });
    let release;
    const slow = cache.wrap('k', () => new Promise((r) => { release = r; }));
    cache.clear();
    release('old');
    expect(await slow).toBe('old');
    expect(cache.get('k')).toBeUndefined();
  });
});
