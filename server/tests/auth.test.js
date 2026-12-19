const { app, request, startDb, stopDb, clearDb, createUser, login, PASSWORD } = require('./helpers');

beforeAll(startDb);
afterAll(stopDb);
beforeEach(clearDb);

describe('Authentication', () => {
  test('there is no public sign-up endpoint', async () => {
    const res = await request(app).post('/api/auth/register').send({ name: 'x' });
    expect([401, 404]).toContain(res.status);
  });

  test('logs in with reg number and sets httpOnly cookies', async () => {
    await createUser({ name: 'Ada', regNumber: 'CBT/001', role: 'student' });
    const res = await request(app).post('/api/auth/login').send({ identifier: 'hmc/001', password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.user.regNumber).toBe('CBT/001');
    expect(res.body.user.passwordHash).toBeUndefined();
    const cookies = res.headers['set-cookie'].join(';');
    expect(cookies).toMatch(/access_token=.*HttpOnly/);
    expect(cookies).toMatch(/refresh_token=.*Path=\/api\/auth/);
  });

  test('rejects a wrong password with a friendly message', async () => {
    await createUser({ name: 'Ada', regNumber: 'CBT/001', role: 'student' });
    const res = await request(app).post('/api/auth/login').send({ identifier: 'CBT/001', password: 'wrong-pass1' });
    expect(res.status).toBe(401);
    expect(res.body.message).toMatch(/not correct/);
  });

  test('suspended accounts cannot log in', async () => {
    await createUser({ name: 'Ada', regNumber: 'CBT/001', role: 'student', status: 'suspended' });
    const res = await request(app).post('/api/auth/login').send({ identifier: 'CBT/001', password: PASSWORD });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('ACCOUNT_SUSPENDED');
  });

  test('users with a default password must change it before using the app', async () => {
    await createUser({ name: 'Ada', regNumber: 'CBT/001', role: 'student', mustChangePassword: true });
    const agent = await login('CBT/001');

    const me = await agent.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.mustChangePassword).toBe(true);

    const blocked = await agent.get('/api/notifications');
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('PASSWORD_CHANGE_REQUIRED');

    const weak = await agent.post('/api/auth/change-password').send({ currentPassword: PASSWORD, newPassword: 'short' });
    expect(weak.status).toBe(400);

    const changed = await agent.post('/api/auth/change-password').send({ currentPassword: PASSWORD, newPassword: 'NewPassw0rd' });
    expect(changed.status).toBe(200);
    expect(changed.body.user.mustChangePassword).toBe(false);

    const ok = await agent.get('/api/notifications');
    expect(ok.status).toBe(200);
  });

  test('refresh issues a new access token and logout clears cookies', async () => {
    await createUser({ name: 'Ada', regNumber: 'CBT/001', role: 'admin' });
    const agent = await login('CBT/001');
    const r = await agent.post('/api/auth/refresh');
    expect(r.status).toBe(200);
    expect(r.headers['set-cookie'].join(';')).toMatch(/access_token=/);

    const out = await agent.post('/api/auth/logout');
    expect(out.status).toBe(204);
    const me = await agent.get('/api/auth/me');
    expect(me.status).toBe(401);
  });

  test('a new student login ends the older session (one active session)', async () => {
    await createUser({ name: 'Ada', regNumber: 'CBT/001', role: 'student' });
    const first = await login('CBT/001');
    expect((await first.get('/api/auth/me')).status).toBe(200);

    await login('CBT/001');
    const old = await first.get('/api/auth/me');
    expect(old.status).toBe(401);
    expect(old.body.code).toBe('SESSION_REPLACED');
  });

  test('forgot password always gives the same message', async () => {
    const res = await request(app).post('/api/auth/forgot-password').send({ identifier: 'NOBODY' });
    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/administrator/);
  });

  test('role guards protect admin endpoints', async () => {
    await createUser({ name: 'Ada', regNumber: 'CBT/001', role: 'student' });
    await createUser({ name: 'Mr T', regNumber: 'STF001', role: 'staff' });
    const student = await login('CBT/001');
    const staff = await login('STF001');
    expect((await student.get('/api/users')).status).toBe(403);
    expect((await staff.get('/api/users')).status).toBe(403);
    expect((await staff.post('/api/exams').send({})).status).toBe(403);
    expect((await request(app).get('/api/users')).status).toBe(401);
  });
});
