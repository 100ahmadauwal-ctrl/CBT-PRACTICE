/* eslint-disable no-console, no-await-in-loop */
/**
 * Seeds the database.
 *   npm run seed            -> creates settings and the first admin; adds demo data if the database is empty
 *   npm run seed -- --reset -> wipes ALL data first, then seeds again (development only)
 */
const mongoose = require('mongoose');
const config = require('../config/env');
const { connectDB, disconnectDB } = require('../config/db');
const {
  User, Class, Subject, Topic, Question, StudentSubjectCombination, Exam, ExamAttempt,
  PracticeAttempt, Announcement, Setting, ActivationCode, Notification, AuditLog,
} = require('../models');
const bank = require('./questionBank');
const { prepareQuestionSets, buildQuestionOrder, subjectsForStudent, gradeItems } = require('../services/examService');
const { randomCode } = require('../utils/shuffle');

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const CLASSES = [
  { name: 'SS3 Science A', combo: ['MTH', 'PHY', 'CHM'] },
  { name: 'SS3 Science B', combo: ['BIO', 'CHM', 'PHY'] },
  { name: 'SS3 Commercial', combo: ['MTH', 'ECO', 'COM'] },
  { name: 'SS3 Social Science', combo: ['GOV', 'ECO', 'COM'] },
];

const STUDENT_NAMES = [
  'Aisha Bello', 'Chinedu Okeke', 'Fatima Abubakar', 'Tobi Adewale', 'Ngozi Eze', 'Ibrahim Musa',
  'Blessing Okon', 'Yusuf Danjuma', 'Chiamaka Nwosu', 'Samuel Adeyemi', 'Hauwa Sani', 'Emeka Obi',
  'Zainab Lawal', 'David Etim', 'Grace Akpan', 'Musa Garba', 'Funmilayo Ojo', 'Kelechi Uzor',
  'Amina Yakubu', 'Peter Okafor', 'Rukayat Salami', 'Daniel Ibe', 'Esther Bassey', 'Umar Faruk',
];

const STAFF = [
  { name: 'Mr. Emeka Okafor', regNumber: 'STF001', subjects: ['MTH', 'PHY'], classes: ['SS3 Science A', 'SS3 Science B', 'SS3 Commercial'], email: 'emeka.okafor@example.com' },
  { name: 'Mrs. Fatima Bello', regNumber: 'STF002', subjects: ['ENG'], classes: CLASSES.map((c) => c.name), email: 'fatima.bello@example.com' },
  { name: 'Mr. Tunde Adeyemi', regNumber: 'STF003', subjects: ['ECO', 'GOV', 'COM'], classes: ['SS3 Commercial', 'SS3 Social Science'], viewUnreleased: true },
];

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

async function ensureSettings() {
  await Setting.findOneAndUpdate(
    { key: 'global' },
    {
      $setOnInsert: {
        key: 'global',
        schoolName: 'JAMB CBT Practice',
        schoolShortName: 'CBT',
        motto: 'Knowledge and Service',
        address: 'Plot 14, Independence Way, Kaduna',
      },
    },
    { upsert: true }
  );
}

async function ensureAdmin() {
  const regNumber = config.seed.adminUsername.toUpperCase();
  let admin = await User.findOne({ regNumber });
  if (admin) {
    console.log(`Admin ${regNumber} already exists; left unchanged.`);
    return admin;
  }
  admin = new User({ name: config.seed.adminName, regNumber, role: 'admin', mustChangePassword: false });
  await admin.setPassword(config.seed.adminPassword);
  await admin.save();
  console.log(`Created admin: ${regNumber} / ${config.seed.adminPassword}`);
  return admin;
}

async function seedSubjectsAndQuestions(admin, staffByCode) {
  const subjects = {};
  for (const s of bank.subjects) {
    const subject = await Subject.create({ name: s.name, code: s.code, isCompulsory: Boolean(s.isCompulsory) });
    subjects[s.code] = subject;
    const topicIds = {};
    for (const name of [...new Set(s.questions.map((q) => q[0]))]) {
      topicIds[name] = (await Topic.create({ subject: subject._id, name }))._id;
    }
    const author = staffByCode[s.code] || admin;
    await Question.insertMany(
      s.questions.map(([topic, year, difficulty, text, opts, answer, explanation]) => ({
        subject: subject._id,
        topic: topicIds[topic],
        year,
        difficulty,
        text,
        options: { A: opts[0], B: opts[1], C: opts[2], D: opts[3] },
        correctAnswer: answer,
        explanation,
        status: 'approved',
        createdBy: author._id,
        approvedBy: admin._id,
        approvedAt: new Date(),
      }))
    );
  }

  // Two questions waiting for approval so the admin approval queue is not empty
  const emeka = staffByCode.MTH;
  if (emeka) {
    await Question.insertMany([
      {
        subject: subjects.MTH._id,
        year: 2024,
        difficulty: 'medium',
        text: 'Find the value of x if \\(2^{x+1} = 16\\).',
        options: { A: '2', B: '3', C: '4', D: '5' },
        correctAnswer: 'B',
        explanation: '\\(16 = 2^4\\), so \\(x + 1 = 4\\) and \\(x = 3\\).',
        status: 'pending',
        createdBy: emeka._id,
      },
      {
        subject: subjects.PHY._id,
        year: 2024,
        difficulty: 'easy',
        text: 'Which instrument is used to measure atmospheric pressure?',
        options: { A: 'thermometer', B: 'barometer', C: 'hydrometer', D: 'ammeter' },
        correctAnswer: 'B',
        explanation: 'A barometer measures atmospheric pressure.',
        status: 'pending',
        createdBy: emeka._id,
      },
    ]);
  }
  return subjects;
}

/** Simulates a student answering with a given chance of being right. */
async function simulatedAnswers(items, ability) {
  const docs = await Question.find({ _id: { $in: items.map((i) => i.question) } }).select('+correctAnswer').lean();
  const correct = new Map(docs.map((d) => [String(d._id), d.correctAnswer]));
  const answers = {};
  items.forEach((item) => {
    const id = String(item.question);
    if (Math.random() < 0.05) return; // left blank
    const right = correct.get(id);
    answers[id] = Math.random() < ability ? right : pick(['A', 'B', 'C', 'D'].filter((k) => k !== right));
  });
  return answers;
}

async function seedDemo(admin) {
  const now = Date.now();

  const classes = {};
  for (const c of CLASSES) classes[c.name] = await Class.create({ name: c.name, session: '2026/2027' });

  // Staff need to exist before questions so authorship is realistic
  const staffDocs = [];
  const staffHash = await User.hashPassword('Staff@12345');
  for (const s of STAFF) {
    staffDocs.push(
      await User.create({
        name: s.name,
        regNumber: s.regNumber,
        email: s.email,
        role: 'staff',
        passwordHash: staffHash,
        mustChangePassword: false,
        staffClasses: s.classes.map((n) => classes[n]._id),
        permissions: { viewUnreleasedResults: Boolean(s.viewUnreleased) },
      })
    );
  }
  const staffByCode = {};
  STAFF.forEach((s, i) => s.subjects.forEach((code) => { staffByCode[code] = staffDocs[i]; }));

  const subjects = await seedSubjectsAndQuestions(admin, staffByCode);
  for (let i = 0; i < STAFF.length; i += 1) {
    staffDocs[i].staffSubjects = STAFF[i].subjects.map((code) => subjects[code]._id);
    await staffDocs[i].save();
  }

  // Students: six per class, each with English plus the class's three subjects
  const studentHash = await User.hashPassword('Student@123');
  const students = [];
  let n = 1;
  for (const c of CLASSES) {
    for (let i = 0; i < 6; i += 1) {
      const regNumber = `CBT/2026/${String(n).padStart(3, '0')}`;
      const student = await User.create({
        name: STUDENT_NAMES[n - 1],
        regNumber,
        role: 'student',
        class: classes[c.name]._id,
        passwordHash: studentHash,
        // The last student shows the forced password change on first login
        mustChangePassword: n === STUDENT_NAMES.length,
      });
      await StudentSubjectCombination.create({
        student: student._id,
        subjects: [subjects.ENG._id, ...c.combo.map((code) => subjects[code]._id)],
        updatedBy: admin._id,
      });
      students.push({ doc: student, ability: 0.35 + Math.random() * 0.5, combo: ['ENG', ...c.combo] });
      n += 1;
    }
  }

  const allSubjects = Object.values(subjects).map((s) => s._id);
  const allClasses = Object.values(classes).map((c) => c._id);
  const base = {
    targets: { classes: allClasses, students: [] },
    questionSource: 'random',
    shuffleQuestions: true,
    shuffleOptions: true,
    status: 'draft',
    createdBy: admin._id,
  };

  // 1. A past exam with released results
  const past = new Exam({
    ...base,
    title: 'First Term JAMB Mock (Paper 1)',
    instructions: 'Answer all questions. Each subject is marked out of 100.',
    subjects: allSubjects.map((s) => ({ subject: s, questionCount: 15 })),
    durationMinutes: 60,
    startAt: new Date(now - 12 * DAY),
    endAt: new Date(now - 12 * DAY + 6 * HOUR),
    releaseMode: 'manual',
    allowReview: true,
  });
  await prepareQuestionSets(past);
  past.status = 'published';
  past.released = true;
  past.releasedAt = new Date(now - 11 * DAY);
  await past.save();

  for (const s of students) {
    const subjectIds = s.combo.map((code) => String(subjects[code]._id));
    const cfgs = subjectsForStudent(past, subjectIds);
    const order = buildQuestionOrder(past, cfgs);
    const answers = await simulatedAnswers(order, s.ability);
    const graded = await gradeItems(order, answers);
    const startedAt = new Date(past.startAt.getTime() + Math.random() * 2 * HOUR);
    const submittedAt = new Date(startedAt.getTime() + (35 + Math.random() * 24) * 60000);
    await ExamAttempt.create({
      exam: past._id,
      student: s.doc._id,
      class: s.doc.class,
      subjects: cfgs.map((c) => c.subject),
      questionOrder: order,
      answers,
      startedAt,
      expiresAt: new Date(startedAt.getTime() + 60 * 60000),
      submittedAt,
      lastSavedAt: submittedAt,
      status: 'submitted',
      submitType: 'manual',
      score: graded.score,
      subjectScores: graded.subjectScores,
      timeLeftSeconds: Math.round((startedAt.getTime() + 60 * 60000 - submittedAt.getTime()) / 1000),
      sessionId: 'seeded-session',
      violationCount: Math.random() < 0.15 ? 1 : 0,
    });
  }

  // 2. A live exam students can write now
  const live = new Exam({
    ...base,
    title: 'Second Term Mock: Practice Paper',
    instructions: 'This paper has 10 questions per subject. You have 30 minutes. Your answers are saved as you go.',
    subjects: allSubjects.map((s) => ({ subject: s, questionCount: 10 })),
    durationMinutes: 30,
    startAt: new Date(now - HOUR),
    endAt: new Date(now + 7 * DAY),
    releaseMode: 'auto',
    releaseDelayMinutes: 60,
    allowReview: true,
  });
  live.computeReleaseAt();
  await prepareQuestionSets(live);
  live.status = 'published';
  await live.save();

  // 3. An upcoming full-length exam with manual release
  const start = new Date(now + 5 * DAY);
  start.setHours(9, 0, 0, 0);
  const upcoming = new Exam({
    ...base,
    title: 'Pre-JAMB Final Mock',
    instructions:
      'This is a full-length mock. Bring nothing into the hall except your pen and admission slip. The calculator on screen is allowed.',
    subjects: allSubjects.map((s) => ({ subject: s, questionCount: 20 })),
    durationMinutes: 120,
    startAt: start,
    endAt: new Date(start.getTime() + 8 * HOUR),
    releaseMode: 'manual',
    allowReview: false,
  });
  await prepareQuestionSets(upcoming);
  upcoming.status = 'published';
  await upcoming.save();

  // Practice history for the first student in each class, so analytics have data
  for (const s of students.filter((_, i) => i % 6 === 0)) {
    for (let k = 0; k < 6; k += 1) {
      const code = pick(s.combo);
      const qs = await Question.aggregate([{ $match: { subject: subjects[code]._id, status: 'approved' } }, { $sample: { size: 10 } }]);
      const answers = await simulatedAnswers(qs.map((q) => ({ question: q._id })), s.ability);
      const items = qs.map((q) => ({ question: q._id, subject: q.subject, topic: q.topic }));
      const graded = await gradeItems(items, answers);
      const when = new Date(now - (20 - k * 3) * DAY);
      await PracticeAttempt.create({
        student: s.doc._id,
        mode: 'practice',
        subjects: [subjects[code]._id],
        questions: items.map((it) => ({ ...it, answer: answers[String(it.question)], correct: graded.perQuestion[String(it.question)], answeredAt: when })),
        startedAt: when,
        submittedAt: when,
        status: 'submitted',
        total: items.length,
        answeredCount: Object.keys(answers).length,
        correctCount: graded.correctCount,
        score: Math.round((graded.correctCount / items.length) * 100),
        maxScore: 100,
        createdAt: when,
      });
    }
  }

  await Announcement.create([
    {
      title: 'Pre-JAMB Final Mock next week',
      body: 'All SS3 students will write the Pre-JAMB Final Mock next week. It runs for two hours and covers your four JAMB subjects. Please be in the ICT hall 15 minutes before your time. Come with your registration number.',
      audience: 'students',
      pinned: true,
      author: admin._id,
    },
    {
      title: 'Extra Physics lessons',
      body: 'There will be extra Physics lessons on Saturdays from 9 am to 11 am in Lab 2, starting this weekend. We will go through past questions on electricity and waves.',
      audience: 'classes',
      classes: [classes['SS3 Science A']._id, classes['SS3 Science B']._id],
      author: staffDocs[0]._id,
    },
    {
      title: 'Marking of second term scripts',
      body: 'Teachers, please submit your new questions for the question bank by Friday so they can be approved before the final mock.',
      audience: 'staff',
      author: admin._id,
    },
  ]);

  await ActivationCode.insertMany(
    Array.from({ length: 5 }, () => ({
      code: `${randomCode(4)}-${randomCode(4)}-${randomCode(4)}`,
      plan: 'One term (4 months)',
      days: 120,
      batch: 'Demo batch',
      createdBy: admin._id,
    }))
  );

  console.log('Demo data created:');
  console.log(`  ${Object.keys(classes).length} classes, ${Object.keys(subjects).length} subjects, ${await Question.countDocuments()} questions`);
  console.log(`  ${STAFF.length} staff (password Staff@12345): ${STAFF.map((s) => s.regNumber).join(', ')}`);
  console.log(`  ${students.length} students (password Student@123): CBT/2026/001 to CBT/2026/${String(students.length).padStart(3, '0')}`);
  console.log('  3 exams: one ended with released results, one live now, one upcoming');
}

async function runSeed({ reset = false } = {}) {
  if (reset) {
    if (config.isProd) throw new Error('Refusing to reset the database in production.');
    await mongoose.connection.dropDatabase();
    console.log('Database cleared.');
  }
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  await ensureSettings();
  const admin = await ensureAdmin();

  if (!config.seed.demoData) return;
  if (await Subject.exists({})) {
    console.log('Subjects already exist, so demo data was not added. Use "npm run seed -- --reset" to start again.');
    return;
  }
  await seedDemo(admin);
  await Notification.deleteMany({});
  await AuditLog.create({ actorName: 'System', actorRole: 'system', action: 'system.seed', summary: 'Loaded demo data' });
}

if (require.main === module) {
  connectDB(config.mongoUri)
    .then(() => runSeed({ reset: process.argv.includes('--reset') }))
    .then(() => console.log('Seed complete.'))
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exitCode = 1;
    })
    .finally(() => disconnectDB());
}

module.exports = { runSeed };
