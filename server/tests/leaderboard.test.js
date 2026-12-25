const { startDb, stopDb, clearDb, createUser, login, seedAcademics, createStudent, models } = require('./helpers');

const { Exam, ExamAttempt, Class, PracticeAttempt } = models;
const MIN = 60000;

beforeAll(startDb);
afterAll(stopDb);
beforeEach(clearDb);

/** Writes a finished script: one score per subject, out of 100 each. */
async function script(exam, student, cls, subjectScores, minutes = 60) {
  const startedAt = new Date(Date.now() - 3 * 60 * MIN);
  return ExamAttempt.create({
    exam: exam._id,
    student: student._id,
    class: cls._id,
    startedAt,
    expiresAt: new Date(startedAt.getTime() + 120 * MIN),
    submittedAt: new Date(startedAt.getTime() + minutes * MIN),
    status: 'submitted',
    submitType: 'manual',
    score: subjectScores.reduce((s, v) => s + v, 0),
    subjectScores: subjectScores.map((score, i) => ({ subject: exam.subjects[i % exam.subjects.length].subject, correct: 0, total: 0, score })),
  });
}

async function setup() {
  const { subjects, cls } = await seedAcademics({ perSubject: 1 });
  const clsB = await Class.create({ name: 'SS3 B' });
  await createUser({ name: 'Admin', regNumber: 'ADMIN', role: 'admin' });
  await createUser({ name: 'Teacher A', regNumber: 'T1', role: 'staff', staffClasses: [cls._id] });
  await createUser({ name: 'Teacher B', regNumber: 'T2', role: 'staff', staffClasses: [clsB._id], permissions: { viewUnreleasedResults: true } });
  const amina = await createStudent({ name: 'Amina Bello', regNumber: 'S1', cls });
  const chidi = await createStudent({ name: 'Chidi Okafor', regNumber: 'S2', cls });
  const tunde = await createStudent({ name: 'Tunde Ade', regNumber: 'S3', cls: clsB });
  const ended = new Date(Date.now() - 60 * MIN);
  const base = {
    subjects: [subjects.eng, subjects.mth, subjects.phy, subjects.chm].map((s) => ({ subject: s._id, questionCount: 1 })),
    durationMinutes: 120,
    startAt: new Date(ended.getTime() - 180 * MIN),
    endAt: ended,
    targets: { classes: [cls._id, clsB._id] },
    status: 'published',
  };
  // First exam: released to class A only. Second: released to everyone.
  const first = await Exam.create({ ...base, title: 'First mock', releasedClasses: [cls._id] });
  const second = await Exam.create({ ...base, title: 'Second mock', released: true, endAt: new Date(ended.getTime() + 30 * MIN) });
  // An exam still running never shows
  await Exam.create({ ...base, title: 'Running', endAt: new Date(Date.now() + 60 * MIN), released: true });

  await script(first, amina, cls, [70, 60, 50, 40]); // 220
  await script(first, chidi, cls, [80, 70, 60, 50]); // 260
  await script(first, tunde, clsB, [90, 90, 90, 90]); // 360, class B not released
  await script(second, amina, cls, [90, 80, 70, 60]); // 300
  await script(second, chidi, cls, [50, 50, 50, 50], 50); // 200
  await script(second, tunde, clsB, [50, 50, 50, 50], 40); // 200, quicker
  return { cls, clsB, first, second, amina, chidi, tunde };
}

describe('Live exam leaderboard', () => {
  test('ranks every student who sat the exam regardless of class, ties share a position', async () => {
    const { second } = await setup();
    const student = await login('S1');
    const res = await student.get(`/api/leaderboard/exams/${second._id}`);
    expect(res.status).toBe(200);
    expect(res.body.items.map((r) => [r.position, r.name, r.score, r.className])).toEqual([
      [1, 'Amina Bello', 300, 'SS3 A'],
      [2, 'Tunde A.', 200, 'SS3 B'],
      [2, 'Chidi O.', 200, 'SS3 A'],
    ]);
    // Students do not see other students' registration numbers
    expect(res.body.items[1].regNumber).toBeUndefined();
    expect(res.body.me).toMatchObject({ position: 1, classPosition: 1, classSize: 2, percent: 75 });
    expect(res.body.summary).toMatchObject({ candidates: 3, highest: 300, classes: 2 });

    const onlyB = await student.get(`/api/leaderboard/exams/${second._id}?class=${res.body.items[1].classId}`);
    expect(onlyB.body.items.map((r) => r.name)).toEqual(['Tunde A.']);
    expect(onlyB.body.items[0].position).toBe(2); // still the position in the whole exam
  });

  test('students and staff only see released classes; the administrator sees everything', async () => {
    const { first } = await setup();
    const student = await login('S3'); // class B, not released for the first exam
    const s = await student.get(`/api/leaderboard/exams/${first._id}`);
    expect(s.status).toBe(200);
    expect(s.body.items.map((r) => r.score)).toEqual([260, 220]);
    expect(s.body.me).toBeNull();

    const teacherA = await login('T1');
    expect((await teacherA.get(`/api/leaderboard/exams/${first._id}`)).body.items).toHaveLength(2);

    // Teacher B may see unreleased results of their own class
    const teacherB = await login('T2');
    const b = await teacherB.get(`/api/leaderboard/exams/${first._id}`);
    expect(b.body.items.map((r) => [r.name, r.regNumber])).toEqual([['Tunde Ade', 'S3'], ['Chidi Okafor', 'S2'], ['Amina Bello', 'S1']]);

    const admin = await login('ADMIN');
    const a = await admin.get(`/api/leaderboard/exams/${first._id}`);
    expect(a.body.items[0]).toMatchObject({ name: 'Tunde Ade', score: 360, position: 1 });

    const list = await student.get('/api/leaderboard/exams');
    expect(list.body.items.map((e) => [e.title, e.candidates])).toEqual([['Second mock', 3], ['First mock', 2]]);
  });

  test('an exam with nothing released is refused', async () => {
    const { first } = await setup();
    await Exam.updateOne({ _id: first._id }, { $set: { releasedClasses: [] } });
    const student = await login('S1');
    const res = await student.get(`/api/leaderboard/exams/${first._id}`);
    expect(res.status).toBe(403);
  });
});

describe('Overall leaderboard', () => {
  test('combines every released exam by total score, highest first', async () => {
    await setup();
    const student = await login('S2');
    const res = await student.get('/api/leaderboard/overall');
    expect(res.status).toBe(200);
    expect(res.body.examCount).toBe(2);
    // Amina 520, Chidi 460, Tunde 200 (only the released second exam counts for students)
    expect(res.body.items.map((r) => [r.position, r.name, r.exams, r.totalScore])).toEqual([
      [1, 'Amina B.', 2, 520],
      [2, 'Chidi Okafor', 2, 460],
      [3, 'Tunde A.', 1, 200],
    ]);
    expect(res.body.me).toMatchObject({ position: 2, isMe: true });

    const admin = await login('ADMIN');
    const all = await admin.get('/api/leaderboard/overall');
    // The administrator also counts Tunde's unreleased first script: 560, the highest total
    expect(all.body.items.map((r) => [r.position, r.name, r.totalScore])).toEqual([
      [1, 'Tunde Ade', 560],
      [2, 'Amina Bello', 520],
      [3, 'Chidi Okafor', 460],
    ]);
  });

  test('dashboard summary has the latest exam and the overall top five for every role', async () => {
    await setup();
    for (const reg of ['S1', 'T1', 'ADMIN']) {
      // eslint-disable-next-line no-await-in-loop
      const agent = await login(reg);
      // eslint-disable-next-line no-await-in-loop
      const res = await agent.get('/api/leaderboard/summary');
      expect(res.status).toBe(200);
      expect(res.body.latestExam.exam.title).toBe('Second mock');
      expect(res.body.latestExam.top.length).toBeLessThanOrEqual(5);
      expect(res.body.overall.top.length).toBeGreaterThan(0);
    }
  });

  test('rejects a bad class filter', async () => {
    await setup();
    const admin = await login('ADMIN');
    expect((await admin.get('/api/leaderboard/overall?class=nope')).status).toBe(400);
  });
});

describe('Exam results page', () => {
  test('positions run from the highest score across every class, with the class position beside them', async () => {
    const { first, clsB } = await setup();
    const admin = await login('ADMIN');
    const res = await admin.get(`/api/exams/${first._id}/results`);
    expect(res.status).toBe(200);
    expect(res.body.items.map((r) => [r.position, r.outOf, r.name, r.score, r.classPosition, r.classOutOf])).toEqual([
      [1, 3, 'Tunde Ade', 360, 1, 1],
      [2, 3, 'Chidi Okafor', 260, 1, 2],
      [3, 3, 'Amina Bello', 220, 2, 2],
    ]);
    // One class on its own keeps both numbers
    const onlyB = await admin.get(`/api/exams/${first._id}/results?class=${clsB._id}`);
    expect(onlyB.body.items[0]).toMatchObject({ name: 'Tunde Ade', position: 1, classPosition: 1 });
  });
});

describe('Practice leaderboard', () => {
  test('ranks by accuracy, highest first; equal accuracy goes to more correct answers', async () => {
    const { amina, chidi, tunde } = await setup();
    const done = (student, answered, correct) =>
      PracticeAttempt.create({ student: student._id, mode: 'practice', status: 'submitted', submittedAt: new Date(), total: answered, answeredCount: answered, correctCount: correct });
    await done(amina, 20, 19); // 95%
    await done(chidi, 100, 80); // 80%, but the most correct answers
    await done(tunde, 40, 38); // 95%, more correct than Amina
    const admin = await login('ADMIN');
    const res = await admin.get('/api/leaderboard/practice');
    expect(res.status).toBe(200);
    expect(res.body.items.map((r) => [r.position, r.name, r.accuracy, r.correct])).toEqual([
      [1, 'Tunde Ade', 95, 38],
      [2, 'Amina Bello', 95, 19],
      [3, 'Chidi Okafor', 80, 80],
    ]);
  });


  test('is open to staff and the administrator', async () => {
    await setup();
    for (const reg of ['S1', 'T1', 'ADMIN']) {
      // eslint-disable-next-line no-await-in-loop
      const agent = await login(reg);
      // eslint-disable-next-line no-await-in-loop
      const res = await agent.get('/api/leaderboard/practice');
      expect(res.status).toBe(200);
      expect(res.body.items).toEqual([]);
    }
  });
});
