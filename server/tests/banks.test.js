const { startDb, stopDb, clearDb, createUser, login, seedAcademics, createStudent, models } = require('./helpers');
const { spreadAcrossTopics } = require('../src/services/examService');

const { Question, QuestionBank, Topic, Exam } = models;
const MIN = 60000;
const OPTIONS = { A: 'first', B: 'second', C: 'third', D: 'fourth' };

beforeAll(startDb);
afterAll(stopDb);
beforeEach(clearDb);

/** Exam questions for one subject: `n` per topic, optionally kept in a bank. */
async function examQuestions(subject, topic, n, { bank, tag = '' } = {}) {
  return Question.insertMany(
    Array.from({ length: n }, (_, i) => ({
      subject: subject._id,
      topic: topic?._id,
      bank: bank?._id,
      text: `${subject.code} ${topic?.name || 'none'} ${tag} ${i + 1}`,
      options: OPTIONS,
      correctAnswer: 'A',
      status: 'approved',
      examOnly: true,
    }))
  );
}

async function setup() {
  const ctx = await seedAcademics({ perSubject: 2 });
  await createUser({ name: 'Admin', regNumber: 'ADMIN', role: 'admin' });
  await createUser({ name: 'Teacher', regNumber: 'T1', role: 'staff' });
  const admin = await login('ADMIN');
  const staff = await login('T1');
  return { ...ctx, admin, staff };
}

const examBody = (cls, subjects, extra = {}) => ({
  title: 'Topic test',
  subjects,
  durationMinutes: 60,
  startAt: new Date(Date.now() + 10 * MIN).toISOString(),
  endAt: new Date(Date.now() + 200 * MIN).toISOString(),
  targets: { classes: [String(cls._id)] },
  ...extra,
});

describe('Exam banks', () => {
  test('spreads questions evenly over topics, giving small topics all they have', () => {
    const plan = spreadAcrossTopics([{ id: 'a', available: 5 }, { id: 'b', available: 30 }, { id: 'c', available: 30 }], 40);
    expect([...plan.values()]).toEqual([5, 18, 17]);
    const exact = spreadAcrossTopics([{ id: 'a', available: 20 }, { id: 'b', available: 20 }], 40);
    expect([...exact.values()]).toEqual([20, 20]);
    const short = spreadAcrossTopics([{ id: 'a', available: 3 }, { id: 'b', available: 4 }], 40);
    expect([...short.values()]).toEqual([3, 4]);
  });

  test('the admin manages banks; staff can list them but not change them', async () => {
    const { admin, staff } = await setup();
    const created = await admin.post('/api/question-banks').send({ name: 'First Term 2026', description: 'SS3' });
    expect(created.status).toBe(201);
    expect((await admin.post('/api/question-banks').send({ name: 'first term 2026' })).status).toBe(409);
    expect((await staff.post('/api/question-banks').send({ name: 'Mine' })).status).toBe(403);

    const renamed = await admin.put(`/api/question-banks/${created.body._id}`).send({ name: 'First Term Exam 2026' });
    expect(renamed.status).toBe(200);
    expect(renamed.body.name).toBe('First Term Exam 2026');

    const list = await staff.get('/api/question-banks');
    expect(list.status).toBe(200);
    expect(list.body.items.map((b) => b.name)).toEqual(['First Term Exam 2026']);
  });

  test('questions are filed in a bank when added, uploaded or moved; practice questions never are', async () => {
    const { admin, subjects } = await setup();
    const bank = (await admin.post('/api/question-banks').send({ name: 'Mock B' })).body;
    const base = { subject: String(subjects.mth._id), options: OPTIONS, correctAnswer: 'A' };

    const exam = await admin.post('/api/questions').send({ ...base, text: 'Exam one', bank: bank._id });
    expect(exam.status).toBe(201);
    expect(String(exam.body.bank)).toBe(bank._id);
    const practice = await admin.post('/api/questions').send({ ...base, text: 'Practice one', examOnly: false, bank: bank._id });
    expect(practice.body.bank).toBeUndefined();

    const csv = 'subject,question,option_a,option_b,option_c,option_d,answer,bank\nMTH,Upload one,a,b,c,d,A,\nMTH,Upload two,a,b,c,d,A,Mock B\nMTH,Upload three,a,b,c,d,A,Unknown bank\n';
    const up = await admin.post('/api/questions/import').attach('file', Buffer.from(csv), 'q.csv');
    expect(up.status).toBe(201);
    expect(up.body.created).toBe(2);
    expect(up.body.failed[0].message).toMatch(/Unknown exam bank "Unknown bank"/);

    const inBank = await admin.get(`/api/questions?bank=${bank._id}`);
    expect(inBank.body.items.map((q) => q.text).sort()).toEqual(['Exam one', 'Upload two']);
    expect(inBank.body.items[0].bank.name).toBe('Mock B');

    const general = await admin.get('/api/questions?bank=none');
    const uploadOne = general.body.items.find((q) => q.text === 'Upload one');
    expect(uploadOne).toBeTruthy();
    const moved = await admin.post('/api/questions/bulk-bank').send({ ids: [uploadOne._id, practice.body._id], bank: bank._id });
    expect(moved.body).toMatchObject({ moved: 1, skipped: 1 });

    const banks = await admin.get('/api/question-banks');
    expect(banks.body.items[0]).toMatchObject({ approved: 3, subjects: [{ name: 'Mathematics', count: 3 }] });

    // Deleting the bank keeps its questions in the general exam pool
    expect((await admin.delete(`/api/question-banks/${bank._id}`)).status).toBe(204);
    expect(await Question.countDocuments({ examOnly: true, bank: { $exists: false } })).toBe(3);
  });

  test('a live exam draws only from the chosen bank and topics, spread evenly', async () => {
    const { admin, subjects, cls } = await setup();
    const [algebra, calculus, geometry] = await Topic.create([
      { subject: subjects.mth._id, name: 'Algebra 2' },
      { subject: subjects.mth._id, name: 'Calculus' },
      { subject: subjects.mth._id, name: 'Geometry' },
    ]);
    const first = await QuestionBank.create({ name: 'First Term' });
    const second = await QuestionBank.create({ name: 'Second Term' });
    await examQuestions(subjects.mth, algebra, 25, { bank: first });
    await examQuestions(subjects.mth, calculus, 25, { bank: first });
    await examQuestions(subjects.mth, geometry, 25, { bank: first });
    await examQuestions(subjects.mth, algebra, 50, { bank: second, tag: 'second' });

    const pool = await admin.get('/api/exams/question-pool');
    expect(pool.status).toBe(200);
    expect(pool.body.banks.map((b) => b.name)).toEqual(['First Term', 'Second Term']);
    const firstAlgebra = pool.body.rows.find((r) => r.bank === String(first._id) && r.topic === String(algebra._id));
    expect(firstAlgebra.count).toBe(25);

    const res = await admin.post('/api/exams').send(
      examBody(cls, [{ subject: String(subjects.mth._id), questionCount: 40, bank: String(first._id), topics: [String(algebra._id), String(calculus._id)] }], { publish: true })
    );
    expect(res.status).toBe(201);
    const exam = await Exam.findById(res.body._id).lean();
    const drawn = await Question.find({ _id: { $in: exam.subjects[0].questions } }).lean();
    expect(drawn).toHaveLength(40);
    expect(drawn.every((q) => String(q.bank) === String(first._id))).toBe(true);
    const perTopic = drawn.reduce((m, q) => ({ ...m, [String(q.topic)]: (m[String(q.topic)] || 0) + 1 }), {});
    expect(perTopic).toEqual({ [String(algebra._id)]: 20, [String(calculus._id)]: 20 });

    const detail = await admin.get(`/api/exams/${res.body._id}`);
    expect(detail.body.subjects[0].bank.name).toBe('First Term');
    expect(detail.body.subjects[0].topics.map((t) => t.name).sort()).toEqual(['Algebra 2', 'Calculus']);

    // One topic of one bank has too few: the message says where
    const short = await admin.post('/api/exams').send(
      examBody(cls, [{ subject: String(subjects.mth._id), questionCount: 40, bank: String(first._id), topics: [String(geometry._id)] }], { publish: true })
    );
    expect(short.status).toBe(400);
    expect(short.body.message).toMatch(/Mathematics has only 25 approved exam questions in the bank "First Term" for the topic Geometry, but the exam needs 40/);

    // A bank in use by an exam that has not started cannot be deleted
    const del = await admin.delete(`/api/questions-banks/${first._id}`);
    expect(del.status).toBe(404);
    const blocked = await admin.delete(`/api/question-banks/${first._id}`);
    expect(blocked.status).toBe(409);
    expect(blocked.body.message).toMatch(/Topic test/);
  });

  test('rejects a topic from another subject and a bank that does not exist', async () => {
    const { admin, subjects, cls } = await setup();
    const physicsTopic = await Topic.create({ subject: subjects.phy._id, name: 'Waves' });
    const wrongTopic = await admin.post('/api/exams').send(
      examBody(cls, [{ subject: String(subjects.mth._id), questionCount: 40, topics: [String(physicsTopic._id)] }])
    );
    expect(wrongTopic.status).toBe(400);
    expect(wrongTopic.body.message).toMatch(/does not belong to its subject/);
    const noBank = await admin.post('/api/exams').send(
      examBody(cls, [{ subject: String(subjects.mth._id), questionCount: 40, bank: '64b000000000000000000000' }])
    );
    expect(noBank.status).toBe(400);
    expect(noBank.body.message).toMatch(/no longer exists/);
  });

  test('students still get the drawn questions of a topic-based exam', async () => {
    const { admin, subjects, cls } = await setup();
    const algebra = await Topic.findOne({ subject: subjects.mth._id });
    await examQuestions(subjects.mth, algebra, 40);
    await examQuestions(subjects.eng, null, 60);
    await examQuestions(subjects.phy, null, 40);
    await examQuestions(subjects.chm, null, 40);
    const student = await createStudent({ cls, regNumber: 'S1', subjects: [subjects.eng, subjects.mth, subjects.phy, subjects.chm] });
    const res = await admin.post('/api/exams').send(
      examBody(cls, [
        { subject: String(subjects.eng._id), questionCount: 60 },
        { subject: String(subjects.mth._id), questionCount: 40, topics: [String(algebra._id)] },
        { subject: String(subjects.phy._id), questionCount: 40 },
        { subject: String(subjects.chm._id), questionCount: 40 },
      ], { publish: true, requireCamera: false, monitorNoise: false, requireFullscreen: false })
    );
    expect(res.status).toBe(201);
    await Exam.updateOne({ _id: res.body._id }, { $set: { startAt: new Date(Date.now() - MIN) } });
    const agent = await login(student.regNumber);
    const start = await agent.post(`/api/student/exams/${res.body._id}/start`);
    expect(start.status).toBe(200);
    expect(start.body.questions).toHaveLength(180);
  });
});
