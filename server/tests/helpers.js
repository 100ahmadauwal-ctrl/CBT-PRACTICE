const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const models = require('../src/models');
const createApp = require('../src/app');
const { clearSettingsCache } = require('../src/services/settingsService');
const { clearAllCaches } = require('../src/services/memoryCache');

const { User, Subject, Class, Question, StudentSubjectCombination, Topic } = models;
const PASSWORD = 'Passw0rd1';

let mongo;
const app = createApp();

async function startDb() {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Promise.all(Object.values(models).map((m) => m.init()));
}

async function stopDb() {
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
}

async function clearDb() {
  await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})));
  clearSettingsCache();
  clearAllCaches(); // the collections were emptied directly, so the model hooks did not run
}

async function createUser(attrs) {
  const user = new User({ mustChangePassword: false, ...attrs });
  await user.setPassword(attrs.password || PASSWORD);
  await user.save();
  return user;
}

async function login(regNumber, password = PASSWORD) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ identifier: regNumber, password });
  if (res.status !== 200) throw new Error(`Login failed for ${regNumber}: ${res.status} ${JSON.stringify(res.body)}`);
  return agent;
}

const OPTIONS = { A: 'first', B: 'second', C: 'third', D: 'fourth' };

/**
 * Five subjects (English compulsory), one class, `perSubject` approved practice questions each (answer always B).
 * With `examPool`, also a JAMB-sized exam pool per subject (60 English, 40 others), kept out of practice.
 */
async function seedAcademics({ perSubject = 5, examPool = false } = {}) {
  const [eng, mth, phy, chm, bio] = await Subject.create([
    { name: 'Use of English', code: 'ENG', isCompulsory: true },
    { name: 'Mathematics', code: 'MTH' },
    { name: 'Physics', code: 'PHY' },
    { name: 'Chemistry', code: 'CHM' },
    { name: 'Biology', code: 'BIO' },
  ]);
  const cls = await Class.create({ name: 'SS3 A' });
  const topic = await Topic.create({ subject: mth._id, name: 'Algebra' });
  const subjects = { eng, mth, phy, chm, bio };
  for (const s of Object.values(subjects)) {
    // eslint-disable-next-line no-await-in-loop
    await Question.insertMany(
      Array.from({ length: perSubject }, (_, i) => ({
        subject: s._id,
        topic: s._id.equals(mth._id) ? topic._id : undefined,
        text: `${s.code} question ${i + 1}`,
        options: OPTIONS,
        correctAnswer: 'B',
        explanation: `Because B is right for ${s.code} ${i + 1}`,
        status: 'approved',
        year: 2020,
      }))
    );
    if (examPool) {
      // eslint-disable-next-line no-await-in-loop
      await Question.insertMany(
        Array.from({ length: s.isCompulsory ? 60 : 40 }, (_, i) => ({
          subject: s._id,
          text: `${s.code} exam question ${i + 1}`,
          options: OPTIONS,
          correctAnswer: 'B',
          status: 'approved',
          examOnly: true,
        }))
      );
    }
  }
  return { subjects, cls, topic };
}

async function createStudent({ regNumber = 'STU/001', cls, subjects, ...rest } = {}) {
  const student = await createUser({ name: 'Test Student', regNumber, role: 'student', class: cls?._id, ...rest });
  if (subjects) await StudentSubjectCombination.create({ student: student._id, subjects: subjects.map((s) => s._id) });
  return student;
}

module.exports = { app, request, startDb, stopDb, clearDb, createUser, login, seedAcademics, createStudent, PASSWORD, models };
