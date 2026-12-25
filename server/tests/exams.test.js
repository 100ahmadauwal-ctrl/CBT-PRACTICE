const { startDb, stopDb, clearDb, createUser, login, seedAcademics, createStudent, models } = require('./helpers');
const { runExamJobs } = require('../src/jobs/examJobs');

const { Exam, ExamAttempt, Notification } = models;
const MIN = 60000;

beforeAll(startDb);
afterAll(stopDb);
beforeEach(clearDb);

async function setup({ releaseMode = 'manual', start = MIN, end = 120 * MIN, allowReview = true, rules = {} } = {}) {
  const ctx = await seedAcademics({ perSubject: 5, examPool: true });
  const { subjects, cls } = ctx;
  await createUser({ name: 'Admin', regNumber: 'ADMIN', role: 'admin' });
  const admin = await login('ADMIN');
  const student = await createStudent({ cls, regNumber: 'S1', subjects: [subjects.eng, subjects.mth, subjects.phy, subjects.chm] });
  const peer = await createStudent({ cls, regNumber: 'S2', subjects: [subjects.eng, subjects.mth, subjects.phy, subjects.chm] });
  const now = Date.now();
  const res = await admin.post('/api/exams').send({
    title: 'Mock 1',
    subjects: Object.values(subjects).map((s) => ({ subject: String(s._id), questionCount: 3 })),
    durationMinutes: 30,
    startAt: new Date(now + start).toISOString(),
    endAt: new Date(now + end).toISOString(),
    targets: { classes: [String(cls._id)], students: [] },
    releaseMode,
    releaseDelayMinutes: 60,
    allowReview,
    ...rules,
    publish: true,
  });
  if (res.status !== 201) throw new Error(JSON.stringify(res.body));
  // Published for one minute from now; open it now so students can start (unless the test wants it upcoming)
  if (start <= MIN) await Exam.updateOne({ _id: res.body._id }, { $set: { startAt: new Date(now - MIN) } });
  return { ...ctx, admin, student, peer, exam: res.body };
}

describe('Set exams', () => {
  test('validates the exam window and needs enough questions in the bank', async () => {
    const { subjects, cls } = await seedAcademics({ perSubject: 2 });
    await createUser({ name: 'Admin', regNumber: 'ADMIN', role: 'admin' });
    const admin = await login('ADMIN');
    const base = {
      title: 'Mock',
      subjects: [{ subject: String(subjects.eng._id), questionCount: 40 }],
      durationMinutes: 120,
      startAt: new Date(Date.now() + MIN).toISOString(),
      endAt: new Date(Date.now() + 30 * MIN).toISOString(),
      targets: { classes: [String(cls._id)] },
      publish: true,
    };
    const shortWindow = await admin.post('/api/exams').send(base);
    expect(shortWindow.status).toBe(400);
    expect(shortWindow.body.message).toMatch(/at least as long/);

    const notEnough = await admin.post('/api/exams').send({ ...base, endAt: new Date(Date.now() + 200 * MIN).toISOString() });
    expect(notEnough.status).toBe(400);
    // Practice questions are never used: the exam pool for English is empty
    expect(notEnough.body.message).toMatch(/only 0 approved exam questions, but the exam needs 60/);
  });

  test('student sees only their own subjects and never the correct answers', async () => {
    const { student, exam } = await setup();
    const agent = await login('S1');

    const list = await agent.get('/api/student/exams');
    expect(list.status).toBe(200);
    expect(list.body.items[0].subjects.map((s) => s.code).sort()).toEqual(['CHM', 'ENG', 'MTH', 'PHY']);
    expect(list.body.items[0].phase).toBe('live');

    const start = await agent.post(`/api/student/exams/${exam._id}/start`);
    expect(start.status).toBe(200);
    // JAMB format: 60 Use of English + 40 for each of the other three subjects, all from the exam pool
    expect(start.body.questions).toHaveLength(180);
    expect(start.body.questions.every((q) => /exam question/.test(q.text))).toBe(true);
    expect(start.body.subjects.map((s) => s.code)).not.toContain('BIO');
    const raw = JSON.stringify(start.body);
    expect(raw).not.toMatch(/correctAnswer/);
    expect(raw).not.toMatch(/Because B is right/);
    expect(new Date(start.body.expiresAt).getTime()).toBeGreaterThan(Date.now() + 29 * MIN);

    const attempt = await ExamAttempt.findOne({ student: student._id });
    expect(attempt.questionOrder).toHaveLength(180);
  });

  test('autosave, resume with remaining time, one active session, submit once', async () => {
    const { exam } = await setup();
    const agent = await login('S1');
    const first = await agent.post(`/api/student/exams/${exam._id}/start`);
    const { attemptId, sessionId, questions } = first.body;

    const answers = Object.fromEntries(questions.map((q) => [q._id, 'B']));
    const save = await agent.put(`/api/student/attempts/${attemptId}/answers`).send({ sessionId, answers, flagged: [questions[0]._id] });
    expect(save.status).toBe(200);

    // Resume (e.g. after refresh): same deadline, answers restored, new session id
    const resumed = await agent.post(`/api/student/exams/${exam._id}/start`);
    expect(resumed.body.attemptId).toBe(attemptId);
    expect(resumed.body.expiresAt).toBe(first.body.expiresAt);
    expect(Object.keys(resumed.body.answers)).toHaveLength(180);
    expect(resumed.body.flagged).toEqual([questions[0]._id]);
    expect(resumed.body.sessionId).not.toBe(sessionId);

    // The old tab can no longer save
    const stale = await agent.put(`/api/student/attempts/${attemptId}/answers`).send({ sessionId, answers: {} });
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('SESSION_REPLACED');

    const event = await agent.post(`/api/student/attempts/${attemptId}/events`).send({ sessionId: resumed.body.sessionId, type: 'tab_hidden' });
    expect(event.status).toBe(200);

    const submit = await agent.post(`/api/student/attempts/${attemptId}/submit`).send({ sessionId: resumed.body.sessionId, answers: {} });
    expect(submit.status).toBe(200);
    expect(submit.body.release.released).toBe(false);
    expect(submit.body.release.message).toMatch(/awaiting release/);

    const again = await agent.post(`/api/student/exams/${exam._id}/start`);
    expect(again.status).toBe(409);

    const saved = await ExamAttempt.findById(attemptId);
    expect(saved.score).toBe(400);
    expect(saved.violationCount).toBe(1);
  });

  test('an exam cannot be published with an opening time that has passed', async () => {
    const { subjects, cls } = await seedAcademics({ perSubject: 1, examPool: true });
    await createUser({ name: 'Admin', regNumber: 'ADMIN', role: 'admin' });
    const admin = await login('ADMIN');
    const res = await admin.post('/api/exams').send({
      title: 'Late',
      subjects: [{ subject: String(subjects.eng._id), questionCount: 60 }],
      durationMinutes: 120,
      startAt: new Date(Date.now() - 60 * MIN).toISOString(),
      endAt: new Date(Date.now() + 200 * MIN).toISOString(),
      targets: { classes: [String(cls._id)] },
      publish: true,
    });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('START_IN_PAST');
  });

  test('counts follow JAMB and picked questions must be exam questions', async () => {
    const { subjects, cls } = await seedAcademics({ perSubject: 5, examPool: true });
    await createUser({ name: 'Admin', regNumber: 'ADMIN', role: 'admin' });
    const admin = await login('ADMIN');
    const practiceIds = (await models.Question.find({ subject: subjects.phy._id, examOnly: false }).select('_id')).map((q) => String(q._id));
    const examIds = (await models.Question.find({ subject: subjects.phy._id, examOnly: true }).select('_id')).map((q) => String(q._id));
    const base = {
      title: 'Picked',
      questionSource: 'manual',
      durationMinutes: 120,
      startAt: new Date(Date.now() + MIN).toISOString(),
      endAt: new Date(Date.now() + 200 * MIN).toISOString(),
      targets: { classes: [String(cls._id)] },
      publish: true,
    };
    const withPractice = await admin.post('/api/exams').send({ ...base, subjects: [{ subject: String(subjects.phy._id), questionCount: 5, questions: practiceIds }] });
    expect(withPractice.status).toBe(400);
    expect(withPractice.body.message).toMatch(/needs exactly 40 approved exam questions, but 0 are picked/);

    const ok = await admin.post('/api/exams').send({ ...base, subjects: [{ subject: String(subjects.phy._id), questionCount: 5, questions: examIds }] });
    expect(ok.status).toBe(201);
    expect(ok.body.subjects[0].questionCount).toBe(40);
  });

  test('repeated malpractice warnings submit the script automatically', async () => {
    const { exam, admin } = await setup({ rules: { maxViolations: 3 } });
    const agent = await login('S1');
    const st = await agent.post(`/api/student/exams/${exam._id}/start`);
    expect(st.body.rules).toMatchObject({ maxViolations: 3, requireFullscreen: true, needsAccessCode: false });
    const send = (type) => agent.post(`/api/student/attempts/${st.body.attemptId}/events`).send({ sessionId: st.body.sessionId, type });
    expect((await send('tab_hidden')).body).toMatchObject({ violations: 1, submitted: false });
    expect((await send('copy_attempt')).body).toMatchObject({ violations: 2, submitted: false });
    expect((await send('print_attempt')).body).toMatchObject({ violations: 3, submitted: true });
    const attempt = await ExamAttempt.findById(st.body.attemptId);
    expect(attempt.status).toBe('submitted');
    expect(attempt.submitType).toBe('malpractice');
    const log = await admin.get(`/api/exams/${exam._id}/attempts/${st.body.attemptId}/events`);
    expect(log.body.events.map((e) => e.type)).toEqual(['tab_hidden', 'copy_attempt', 'print_attempt', 'submitted_for_malpractice']);
  });

  test('an access code from the invigilator is needed to start and resume, and is never shown to students', async () => {
    const { exam, admin } = await setup({ rules: { accessCode: 'hall7' } });
    const agent = await login('S1');
    const info = await agent.get(`/api/student/exams/${exam._id}`);
    expect(info.body.rules.needsAccessCode).toBe(true);
    expect(JSON.stringify(info.body)).not.toMatch(/HALL7/);
    expect((await agent.post(`/api/student/exams/${exam._id}/start`).send({})).body.code).toBe('ACCESS_CODE');
    expect((await agent.post(`/api/student/exams/${exam._id}/start`).send({ accessCode: 'WRONG' })).status).toBe(403);
    const ok = await agent.post(`/api/student/exams/${exam._id}/start`).send({ accessCode: 'hall7' });
    expect(ok.status).toBe(200);
    expect(JSON.stringify(ok.body)).not.toMatch(/HALL7/);
    expect((await admin.get(`/api/exams/${exam._id}`)).body.accessCode).toBe('HALL7');
  });

  test('resuming on another device is recorded and the officer can submit a script', async () => {
    const { exam, admin } = await setup();
    const agent = await login('S1');
    const st = await agent.post(`/api/student/exams/${exam._id}/start`).set('User-Agent', 'Laptop browser');
    await agent.post(`/api/student/exams/${exam._id}/start`).set('User-Agent', 'Phone browser');
    const mon = await admin.get(`/api/exams/${exam._id}/monitor`);
    expect(mon.body.items.find((i) => i.regNumber === 'S1').deviceChanges).toBe(1);

    const forced = await admin.post(`/api/exams/${exam._id}/attempts/${st.body.attemptId}/submit`);
    expect(forced.status).toBe(200);
    const attempt = await ExamAttempt.findById(st.body.attemptId);
    expect(attempt.status).toBe('submitted');
    expect(attempt.submitType).toBe('admin');
    expect((await admin.post(`/api/exams/${exam._id}/attempts/${st.body.attemptId}/submit`)).status).toBe(400);
  });

  test('the administrator can turn the camera and recording off for the exam or one student, even while students write', async () => {
    const { exam, admin } = await setup();
    const agent = await login('S1');
    const peer = await login('S2');
    const st = await agent.post(`/api/student/exams/${exam._id}/start`);
    const st2 = await peer.post(`/api/student/exams/${exam._id}/start`);
    const url = `/api/student/attempts/${st.body.attemptId}`;
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 0xff, 0xd9]);
    const sendPhoto = () => agent.post(`${url}/captures`).field('sessionId', st.body.sessionId).field('reason', 'random').attach('file', jpeg, { filename: 'p.jpg', contentType: 'image/jpeg' });
    expect((await agent.get(`${url}/rules`)).body.rules).toMatchObject({ requireCamera: true, monitorNoise: true });

    // One student only: the camera is off for S1, while S2 keeps it
    const one = await admin.patch(`/api/exams/${exam._id}/attempts/${st.body.attemptId}/supervision`).send({ camera: false });
    expect(one.body).toEqual({ cameraOff: true, microphoneOff: false });
    expect((await agent.get(`${url}/rules`)).body.rules).toMatchObject({ requireCamera: false, monitorNoise: true });
    expect((await peer.get(`/api/student/attempts/${st2.body.attemptId}/rules`)).body.rules.requireCamera).toBe(true);
    expect((await sendPhoto()).body).toMatchObject({ stored: false });
    const row = (await admin.get(`/api/exams/${exam._id}/monitor`)).body.items.find((i) => i.regNumber === 'S1');
    expect(row).toMatchObject({ cameraOff: true, microphoneOff: false });
    // A resume also follows it
    expect((await agent.post(`/api/student/exams/${exam._id}/start`)).body.rules.requireCamera).toBe(false);
    await admin.patch(`/api/exams/${exam._id}/attempts/${st.body.attemptId}/supervision`).send({ camera: true });

    // The whole exam, while students write: noise recording off for everyone
    const all = await admin.patch(`/api/exams/${exam._id}/supervision`).send({ monitorNoise: false });
    expect(all.body).toEqual({ requireCamera: true, monitorNoise: false });
    expect((await peer.get(`/api/student/attempts/${st2.body.attemptId}/rules`)).body.rules).toMatchObject({ requireCamera: true, monitorNoise: false });
    const fresh = await login('S1');
    const resumed = await fresh.post(`/api/student/exams/${exam._id}/start`);
    const clip = await fresh.post(`/api/student/attempts/${resumed.body.attemptId}/captures`).field('sessionId', resumed.body.sessionId).field('reason', 'noise').attach('file', Buffer.from('abc'), { filename: 'n.webm', contentType: 'audio/webm' });
    expect(clip.body).toMatchObject({ stored: false });
    expect((await admin.patch(`/api/exams/${exam._id}/supervision`).send({})).status).toBe(400);
    // Only the administrator
    expect((await peer.patch(`/api/exams/${exam._id}/supervision`).send({ requireCamera: false })).status).toBe(403);
  });

  test('camera photos and noise recordings are kept as evidence; noise is flagged but never counted as a warning', async () => {
    const { exam, admin } = await setup({ rules: { maxViolations: 2 } });
    const agent = await login('S1');
    const peer = await login('S2');
    const st = await agent.post(`/api/student/exams/${exam._id}/start`);
    expect(st.body.rules).toMatchObject({ requireCamera: true, monitorNoise: true });
    const url = `/api/student/attempts/${st.body.attemptId}`;
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 0xff, 0xd9]);

    const photo = await agent.post(`${url}/captures`).field('sessionId', st.body.sessionId).field('reason', 'start').attach('file', jpeg, { filename: 'p.jpg', contentType: 'image/jpeg' });
    expect(photo.status).toBe(201);
    const clip = await agent.post(`${url}/captures`).field('sessionId', st.body.sessionId).field('reason', 'noise').attach('file', Buffer.from('abc'), { filename: 'n.webm', contentType: 'audio/webm' });
    expect(clip.status).toBe(201);
    const bad = await agent.post(`${url}/captures`).field('sessionId', st.body.sessionId).field('reason', 'start').attach('file', Buffer.from('x'), { filename: 'a.html', contentType: 'text/html' });
    expect(bad.status).toBe(400);
    // Another student cannot add evidence to this script
    const other = await peer.post(`${url}/captures`).field('sessionId', st.body.sessionId).field('reason', 'start').attach('file', jpeg, { filename: 'p.jpg', contentType: 'image/jpeg' });
    expect(other.status).toBe(404);

    const send = (type) => agent.post(`${url}/events`).send({ sessionId: st.body.sessionId, type });
    for (let i = 0; i < 4; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      expect((await send('noise')).body).toMatchObject({ submitted: false, flagged: true });
    }
    expect((await send('camera_covered')).body.submitted).toBe(false);
    expect((await send('camera_off')).body).toMatchObject({ violations: 1, submitted: false });

    const mon = await admin.get(`/api/exams/${exam._id}/monitor`);
    const row = mon.body.items.find((i) => i.regNumber === 'S1');
    expect(row).toMatchObject({ flags: 5, violations: 1 });
    expect(row.lastPhotoId).toBeTruthy();

    const list = await admin.get(`/api/exams/${exam._id}/attempts/${st.body.attemptId}/captures`);
    expect(list.body.items.map((c) => [c.kind, c.reason])).toEqual([['photo', 'start'], ['audio', 'noise']]);
    expect(list.body.items[0].data).toBeUndefined();
    const file = await admin.get(`/api/exams/${exam._id}/captures/${row.lastPhotoId}`);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toMatch(/image\/jpeg/);
    expect(Buffer.compare(file.body, jpeg)).toBe(0);
    // Students cannot open the evidence
    expect((await agent.get(`/api/exams/${exam._id}/captures/${row.lastPhotoId}`)).status).toBe(403);

    // Allowing a retake removes the old evidence with the attempt
    await admin.delete(`/api/exams/${exam._id}/attempts/${st.body.attemptId}`);
    expect(await models.ProctorCapture.countDocuments()).toBe(0);
  });

  test('cannot start before the window opens', async () => {
    const { exam } = await setup({ start: 60 * MIN, end: 240 * MIN });
    const agent = await login('S1');
    const res = await agent.post(`/api/student/exams/${exam._id}/start`);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('NOT_OPEN');
  });

  test('results stay hidden until manual release, then show score and position', async () => {
    const { exam, admin } = await setup();
    const s1 = await login('S1');
    const s2 = await login('S2');
    for (const [agent, answer] of [[s1, 'B'], [s2, 'A']]) {
      // eslint-disable-next-line no-await-in-loop
      const st = await agent.post(`/api/student/exams/${exam._id}/start`);
      const answers = Object.fromEntries(st.body.questions.map((q) => [q._id, answer]));
      // eslint-disable-next-line no-await-in-loop
      await agent.post(`/api/student/attempts/${st.body.attemptId}/submit`).send({ sessionId: st.body.sessionId, answers });
    }

    const hidden = await s1.get('/api/student/results');
    expect(hidden.body.items[0].score).toBeNull();
    expect(hidden.body.items[0].release.released).toBe(false);

    // Admin can preview before release
    const preview = await admin.get(`/api/exams/${exam._id}/results`);
    expect(preview.body.items[0].score).toBe(400);

    // Release is only allowed after the exam ends
    expect((await admin.post(`/api/exams/${exam._id}/release`).send({})).status).toBe(400);
    expect((await admin.post(`/api/exams/${exam._id}/close`)).status).toBe(200);
    const release = await admin.post(`/api/exams/${exam._id}/release`).send({});
    expect(release.status).toBe(200);
    expect(await Notification.countDocuments({ type: 'result' })).toBe(2);

    const shown = await s1.get('/api/student/results');
    expect(shown.body.items[0].score).toBe(400);
    expect(shown.body.items[0].position).toMatchObject({ position: 1, outOf: 2 });

    const detail = await s2.get(`/api/student/results/${shown.body.items[0].attemptId}`);
    expect(detail.status).toBe(404); // cannot read another student's result

    const mine = await s1.get(`/api/student/results/${shown.body.items[0].attemptId}`);
    expect(mine.body.review).toHaveLength(180);
    expect(mine.body.review[0].correctAnswer).toBe('B');

    await admin.post(`/api/exams/${exam._id}/unrelease`).send({});
    const back = await s1.get('/api/student/results');
    expect(back.body.items[0].score).toBeNull();
  });

  test('background job auto-submits expired scripts and auto-releases results', async () => {
    const { exam } = await setup({ releaseMode: 'auto' });
    const agent = await login('S1');
    const st = await agent.post(`/api/student/exams/${exam._id}/start`);
    await agent.put(`/api/student/attempts/${st.body.attemptId}/answers`).send({ sessionId: st.body.sessionId, answers: { [st.body.questions[0]._id]: 'B' } });

    // Pretend the student's time ran out and the exam window closed long ago
    await ExamAttempt.updateOne({ _id: st.body.attemptId }, { $set: { expiresAt: new Date(Date.now() - 10 * MIN) } });
    await Exam.updateOne({ _id: exam._id }, { $set: { endAt: new Date(Date.now() - 5 * MIN), releaseAt: new Date(Date.now() - MIN) } });

    const result = await runExamJobs();
    expect(result.submitted).toBe(1);
    expect(result.released).toBe(1);

    const attempt = await ExamAttempt.findById(st.body.attemptId);
    expect(attempt.status).toBe('submitted');
    expect(attempt.submitType).toBe('auto');
    const res = await agent.get('/api/student/results');
    expect(res.body.items[0].release.released).toBe(true);
  });

  test('monitor shows who is writing and who has submitted', async () => {
    const { exam, admin } = await setup();
    const agent = await login('S1');
    await agent.post(`/api/student/exams/${exam._id}/start`);
    const res = await admin.get(`/api/exams/${exam._id}/monitor`);
    expect(res.status).toBe(200);
    expect(res.body.summary).toMatchObject({ eligible: 2, writing: 1, notStarted: 1, submitted: 0 });
  });

  test('exports results as Excel and PDF', async () => {
    const { exam, admin } = await setup();
    const xlsx = await admin.get(`/api/exams/${exam._id}/results/export?format=xlsx`);
    expect(xlsx.status).toBe(200);
    expect(xlsx.headers['content-type']).toMatch(/spreadsheetml/);
    const pdf = await admin.get(`/api/exams/${exam._id}/results/export?format=pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toMatch(/pdf/);
  });

  test("a student's result slip carries remarks on the topics to improve", async () => {
    const { exam, admin, subjects, topic } = await setup();
    const { Question } = require('./helpers').models;
    const { remarksForAttempt } = require('../src/controllers/examController');
    // The exam's Mathematics questions are all on Algebra
    await Question.updateMany({ subject: subjects.mth._id, examOnly: true }, { $set: { topic: topic._id } });
    const agent = await login('S1');
    const start = await agent.post(`/api/student/exams/${exam._id}/start`);
    const { attemptId, sessionId, questions } = start.body;
    // English and Physics right, Mathematics wrong, Chemistry left blank
    const answer = { ENG: 'B', PHY: 'B', MTH: 'A' };
    const codeOf = new Map(Object.values(subjects).map((s) => [String(s._id), s.code]));
    const answers = Object.fromEntries(questions.filter((q) => answer[codeOf.get(String(q.subject))]).map((q) => [q._id, answer[codeOf.get(String(q.subject))]]));
    expect((await agent.post(`/api/student/attempts/${attemptId}/submit`).send({ sessionId, answers })).status).toBe(200);

    const attempt = await ExamAttempt.findById(attemptId).lean();
    const names = new Map(Object.values(subjects).map((s) => [String(s._id), s.name]));
    const remarks = await remarksForAttempt(attempt, names);
    expect(remarks.average).toBe(50);
    expect(remarks.overall).toMatch(/^Good result/);
    expect(remarks.tips[0]).toMatch(/You left 40 questions unanswered/);
    expect(remarks.improve.map((s) => s.name)).toEqual(['Mathematics', 'Chemistry']);
    expect(remarks.improve[0].topics).toEqual([{ name: 'Algebra', correct: 0, total: 40 }]);
    expect(remarks.improve[1]).toMatchObject({ grade: 'Weak', topics: [], hasTopics: false });

    const slip = await admin.get(`/api/exams/${exam._id}/attempts/${attemptId}/slip`);
    expect(slip.status).toBe(200);
    expect(slip.headers['content-type']).toMatch(/pdf/);
  });
});
