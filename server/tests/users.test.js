const { startDb, stopDb, clearDb, createUser, login, seedAcademics, createStudent, models } = require('./helpers');

const { User, StudentSubjectCombination, AuditLog } = models;

beforeAll(startDb);
afterAll(stopDb);
beforeEach(clearDb);

async function adminAgent() {
  await createUser({ name: 'Admin', regNumber: 'ADMIN', role: 'admin' });
  return login('ADMIN');
}

describe('Account management (admin only)', () => {
  test('creates a student with a subject combination; English is added automatically', async () => {
    const { subjects, cls } = await seedAcademics({ perSubject: 1 });
    const admin = await adminAgent();
    const res = await admin.post('/api/users').send({
      role: 'student',
      name: 'Aisha Bello',
      regNumber: 'CBT/2026/001',
      password: 'Welcome123',
      classId: String(cls._id),
      subjects: [subjects.mth, subjects.phy, subjects.chm].map((s) => String(s._id)),
    });
    expect(res.status).toBe(201);
    expect(res.body.mustChangePassword).toBe(true);
    expect(res.body.subjects.map((s) => s.code).sort()).toEqual(['CHM', 'ENG', 'MTH', 'PHY']);
  });

  test('refuses a combination that is not exactly four subjects', async () => {
    const { subjects, cls } = await seedAcademics({ perSubject: 1 });
    const admin = await adminAgent();
    const student = await createStudent({ cls });
    const res = await admin.put(`/api/combinations/${student._id}`).send({
      subjects: [subjects.mth, subjects.phy, subjects.chm, subjects.bio].map((s) => String(s._id)),
    });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/exactly 3 subjects/);
  });

  test('changing a combination is logged', async () => {
    const { subjects, cls } = await seedAcademics({ perSubject: 1 });
    const admin = await adminAgent();
    const student = await createStudent({ cls, subjects: [subjects.eng, subjects.mth, subjects.phy, subjects.chm] });
    const res = await admin.put(`/api/combinations/${student._id}`).send({
      subjects: [subjects.bio, subjects.phy, subjects.chm].map((s) => String(s._id)),
    });
    expect(res.status).toBe(200);
    const log = await AuditLog.findOne({ action: 'combination.update' }).lean();
    expect(log.summary).toMatch(/Mathematics/);
    expect(log.summary).toMatch(/Biology/);
    const history = await admin.get(`/api/combinations/${student._id}/history`);
    expect(history.body.items).toHaveLength(1);
  });

  test('bulk sets combinations for a whole class', async () => {
    const { subjects, cls } = await seedAcademics({ perSubject: 1 });
    const admin = await adminAgent();
    await createStudent({ cls, regNumber: 'S1' });
    await createStudent({ cls, regNumber: 'S2' });
    const res = await admin.post('/api/combinations/bulk').send({
      classId: String(cls._id),
      subjects: [subjects.mth, subjects.phy, subjects.chm].map((s) => String(s._id)),
    });
    expect(res.status).toBe(200);
    expect(res.body.changed).toBe(2);
    expect(await StudentSubjectCombination.countDocuments()).toBe(2);
  });

  test('imports students from CSV and reports bad rows', async () => {
    await seedAcademics({ perSubject: 1 });
    const admin = await adminAgent();
    const csv = [
      'name,reg_number,class,subjects',
      'Chinedu Okeke,CBT/2026/010,SS3 A,Mathematics; Physics; Chemistry',
      'Bad Class,CBT/2026/011,SS9 Z,',
      ',CBT/2026/012,SS3 A,',
    ].join('\n');
    const res = await admin
      .post('/api/users/import')
      .field('role', 'student')
      .field('defaultPassword', 'Welcome123')
      .attach('file', Buffer.from(csv), 'students.csv');
    expect(res.status).toBe(201);
    expect(res.body.created).toBe(1);
    expect(res.body.failed).toHaveLength(2);
    const created = await User.findOne({ regNumber: 'CBT/2026/010' });
    expect(created.mustChangePassword).toBe(true);
    expect(await StudentSubjectCombination.countDocuments({ student: created._id })).toBe(1);
    await login('CBT/2026/010', 'Welcome123');
  });

  test('suspending a user ends their session; reset password forces a change', async () => {
    const admin = await adminAgent();
    const student = await createUser({ name: 'Ada', regNumber: 'S1', role: 'student' });
    const studentAgent = await login('S1');

    expect((await admin.post(`/api/users/${student._id}/suspend`)).status).toBe(200);
    expect((await studentAgent.get('/api/auth/me')).status).toBe(401);

    expect((await admin.post(`/api/users/${student._id}/reactivate`)).status).toBe(200);
    const reset = await admin.post(`/api/users/${student._id}/reset-password`).send({ password: 'Temp12345' });
    expect(reset.status).toBe(200);
    const again = await login('S1', 'Temp12345');
    expect((await again.get('/api/auth/me')).body.user.mustChangePassword).toBe(true);
  });

  test('admin cannot delete their own account', async () => {
    const admin = await adminAgent();
    const me = await admin.get('/api/auth/me');
    const res = await admin.delete(`/api/users/${me.body.user._id}`);
    expect(res.status).toBe(400);
  });

  test('lists users with search and pagination', async () => {
    const admin = await adminAgent();
    await Promise.all(Array.from({ length: 25 }, (_, i) => createUser({ name: `Student ${i}`, regNumber: `S${i}`, role: 'student' })));
    const page1 = await admin.get('/api/users?role=student&limit=10&page=1');
    expect(page1.body.items).toHaveLength(10);
    expect(page1.body.total).toBe(25);
    expect(page1.body.pages).toBe(3);
    const search = await admin.get('/api/users?role=student&q=Student%2012');
    expect(search.body.items).toHaveLength(1);
  });
});
