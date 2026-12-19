const Exam = require('../models/Exam');
const ExamAttempt = require('../models/ExamAttempt');
const Question = require('../models/Question');
const Subject = require('../models/Subject');
const Announcement = require('../models/Announcement');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { getPagination, pageResult } = require('../utils/pagination');
const { getStudentSubjectIds, getStudentSubjects } = require('../services/combinationService');
const {
  examPhase, isTargeted, subjectsForStudent, buildQuestionOrder, newSessionId,
  buildAttemptPayload, answerPatchUpdate, validFlagged, submitAttempt, toPlainAnswers,
} = require('../services/examService');
const { releaseInfo, isReleasedFor, computePositions } = require('../services/resultService');
const { slipForAttempt } = require('./examController');
const { SAVE_GRACE_MS } = require('../utils/constants');
const { idOf, formatDateTime } = require('../utils/time');

function targetFilter(student) {
  const or = [{ 'targets.students': student._id }];
  if (student.class) or.push({ 'targets.classes': student.class });
  return { status: 'published', $or: or };
}

async function loadTargetedExam(student, examId) {
  const exam = await Exam.findOne({ _id: examId, ...targetFilter(student) });
  if (!exam) throw ApiError.notFound('This exam was not found, or it is not meant for you.');
  return exam;
}

function examCard(exam, attempt, studentSubjectIds, classId) {
  const mine = subjectsForStudent(exam, studentSubjectIds);
  const phase = examPhase(exam);
  let state = 'not_started';
  if (attempt) state = attempt.status === 'submitted' ? 'submitted' : 'in_progress';
  if (!attempt && phase === 'ended') state = 'missed';
  return {
    _id: exam._id,
    title: exam.title,
    startAt: exam.startAt,
    endAt: exam.endAt,
    durationMinutes: exam.durationMinutes,
    phase,
    state,
    subjects: mine.map((s) => ({ _id: idOf(s.subject), name: s.subject.name, code: s.subject.code, questionCount: s.questionCount })),
    totalQuestions: mine.reduce((sum, s) => sum + s.questionCount, 0),
    attemptId: attempt?._id,
    canStart: phase === 'live' && state !== 'submitted' && mine.length > 0,
    result: attempt && attempt.status === 'submitted' ? releaseInfo(exam, classId) : null,
  };
}

async function examCards(student, { phase } = {}) {
  const exams = await Exam.find(targetFilter(student)).sort({ startAt: 1 }).populate('subjects.subject', 'name code').select('-subjects.questions').lean();
  const [subjectIds, attempts] = await Promise.all([
    getStudentSubjectIds(student._id),
    ExamAttempt.find({ student: student._id, exam: { $in: exams.map((e) => e._id) } }).select('exam status class').lean(),
  ]);
  const byExam = new Map(attempts.map((a) => [String(a.exam), a]));
  let cards = exams.map((e) => {
    const a = byExam.get(String(e._id));
    return examCard(e, a, subjectIds, a?.class || student.class);
  });
  if (phase) cards = cards.filter((c) => c.phase === phase);
  return cards;
}

exports.dashboard = asyncHandler(async (req, res) => {
  const student = req.user;
  const cards = await examCards(student);
  const live = cards.filter((c) => c.phase === 'live' && c.state !== 'submitted');
  const upcoming = cards.filter((c) => c.phase === 'upcoming');
  const nextExam = live[0] || upcoming[0] || null;

  const [recentResults, announcements, subjects] = await Promise.all([
    ExamAttempt.find({ student: student._id, status: 'submitted' }).sort({ submittedAt: -1 }).limit(5).populate('exam').lean(),
    Announcement.find({
      $or: [{ audience: 'everyone' }, { audience: 'students' }, { audience: 'classes', classes: student.class }],
    }).sort({ pinned: -1, createdAt: -1 }).limit(5).populate('author', 'name').lean(),
    getStudentSubjects(student._id),
  ]);

  const results = recentResults
    .filter((a) => a.exam)
    .map((a) => {
      const info = releaseInfo(a.exam, a.class);
      return {
        attemptId: a._id,
        examTitle: a.exam.title,
        submittedAt: a.submittedAt,
        released: info.released,
        message: info.message,
        score: info.released ? a.score : null,
        maxScore: a.subjectScores.length * 100,
      };
    });

  res.json({
    nextExam,
    live,
    upcoming: upcoming.slice(0, 5),
    results,
    announcements,
    subjects,
  });
});

exports.listExams = asyncHandler(async (req, res) => {
  const cards = await examCards(req.user, { phase: req.query.phase });
  const order = { live: 0, upcoming: 1, ended: 2 };
  cards.sort((a, b) => order[a.phase] - order[b.phase] || (a.phase === 'ended' ? new Date(b.endAt) - new Date(a.endAt) : new Date(a.startAt) - new Date(b.startAt)));
  const p = getPagination(req.query);
  res.json(pageResult(cards.slice(p.skip, p.skip + p.limit), cards.length, p));
});

exports.getExam = asyncHandler(async (req, res) => {
  const exam = await loadTargetedExam(req.user, req.params.id);
  await exam.populate('subjects.subject', 'name code');
  const [subjectIds, attempt] = await Promise.all([
    getStudentSubjectIds(req.user._id),
    ExamAttempt.findOne({ exam: exam._id, student: req.user._id }).select('status class').lean(),
  ]);
  const card = examCard(exam.toObject(), attempt, subjectIds, attempt?.class || req.user.class);
  res.json({ ...card, instructions: exam.instructions, serverNow: new Date().toISOString() });
});

/**
 * Starts the exam or resumes it. The server decides the deadline; resuming rotates the
 * session id so only the newest browser can keep writing (one active session per student).
 */
exports.startExam = asyncHandler(async (req, res) => {
  const student = req.user;
  const exam = await loadTargetedExam(student, req.params.id);
  const now = new Date();
  const phase = examPhase(exam, now);

  let attempt = await ExamAttempt.findOne({ exam: exam._id, student: student._id });
  if (attempt && attempt.status === 'submitted') {
    throw ApiError.conflict('You have already submitted this exam. You can only write it once.', { code: 'ALREADY_SUBMITTED' });
  }
  if (attempt && now.getTime() >= attempt.expiresAt.getTime()) {
    await submitAttempt(attempt._id, { type: 'auto', now });
    throw ApiError.gone('Your time for this exam is over, so your answers have been submitted.', { code: 'TIME_UP' });
  }
  if (!attempt) {
    if (phase === 'upcoming') throw ApiError.forbidden(`This exam has not started yet. It opens on ${formatDateTime(exam.startAt)}.`, { code: 'NOT_OPEN' });
    if (phase === 'ended') throw ApiError.forbidden('This exam has ended. You can no longer start it.', { code: 'ENDED' });

    const subjectIds = await getStudentSubjectIds(student._id);
    const mine = subjectsForStudent(exam, subjectIds);
    if (!mine.length) {
      throw ApiError.forbidden('None of your subjects are in this exam. Please speak to the exam officer.', { code: 'NO_SUBJECTS' });
    }
    const expiresAt = new Date(Math.min(now.getTime() + exam.durationMinutes * 60000, exam.endAt.getTime()));
    try {
      attempt = await ExamAttempt.create({
        exam: exam._id,
        student: student._id,
        class: student.class,
        subjects: mine.map((s) => s.subject),
        questionOrder: buildQuestionOrder(exam, mine),
        startedAt: now,
        expiresAt,
        sessionId: newSessionId(),
        ip: req.ip,
        userAgent: String(req.headers['user-agent'] || '').slice(0, 300),
      });
    } catch (err) {
      if (err.code !== 11000) throw err;
      // Started at the same moment in another tab: use that attempt
      attempt = await ExamAttempt.findOne({ exam: exam._id, student: student._id });
    }
  }

  const sessionId = newSessionId();
  await ExamAttempt.updateOne({ _id: attempt._id }, { $set: { sessionId } });
  res.json(await buildAttemptPayload(attempt, exam, { sessionId }));
});

async function loadOwnAttempt(req) {
  const attempt = await ExamAttempt.findOne({ _id: req.params.attemptId, student: req.user._id }).select('+sessionId');
  if (!attempt) throw ApiError.notFound('This exam attempt was not found.');
  return attempt;
}

function assertSession(attempt, sessionId) {
  if (attempt.sessionId !== sessionId) {
    throw ApiError.conflict('This exam was opened on another computer or tab. Continue there, or reload this page to continue here.', {
      code: 'SESSION_REPLACED',
    });
  }
}

exports.saveAnswers = asyncHandler(async (req, res) => {
  const attempt = await loadOwnAttempt(req);
  if (attempt.status === 'submitted') {
    throw ApiError.gone('This exam has already been submitted.', { code: 'ALREADY_SUBMITTED' });
  }
  assertSession(attempt, req.body.sessionId);
  const now = new Date();
  const late = now.getTime() > attempt.expiresAt.getTime() + SAVE_GRACE_MS;

  if (!late) {
    const { $set, $unset } = answerPatchUpdate(attempt.questionOrder, req.body.answers);
    const flagged = validFlagged(attempt.questionOrder, req.body.flagged);
    if (flagged) $set.flagged = flagged;
    $set.lastSavedAt = now;
    const update = { $set };
    if (Object.keys($unset).length) update.$unset = $unset;
    await ExamAttempt.updateOne({ _id: attempt._id, status: 'in_progress' }, update);
  }
  if (now.getTime() >= attempt.expiresAt.getTime()) {
    await submitAttempt(attempt._id, { type: 'auto', now });
    throw ApiError.gone('Time is up. Your answers have been submitted.', { code: 'TIME_UP' });
  }
  res.json({ savedAt: now.toISOString(), serverNow: now.toISOString(), expiresAt: attempt.expiresAt });
});

exports.logEvent = asyncHandler(async (req, res) => {
  const attempt = await loadOwnAttempt(req);
  if (attempt.status !== 'in_progress') return res.json({ ok: true });
  assertSession(attempt, req.body.sessionId);
  await ExamAttempt.updateOne(
    { _id: attempt._id },
    {
      $push: { events: { $each: [{ type: req.body.type, at: new Date(), detail: req.body.detail }], $slice: -200 } },
      $inc: { violationCount: 1 },
    }
  );
  return res.json({ ok: true, violations: attempt.violationCount + 1 });
});

exports.submitExam = asyncHandler(async (req, res) => {
  const attempt = await loadOwnAttempt(req);
  const exam = await Exam.findById(attempt.exam);
  if (attempt.status === 'in_progress') {
    assertSession(attempt, req.body.sessionId);
    const now = new Date();
    if (now.getTime() <= attempt.expiresAt.getTime() + SAVE_GRACE_MS) {
      const { $set, $unset } = answerPatchUpdate(attempt.questionOrder, req.body.answers);
      const flagged = validFlagged(attempt.questionOrder, req.body.flagged);
      if (flagged) $set.flagged = flagged;
      const update = { $set: { ...$set, lastSavedAt: now } };
      if (Object.keys($unset).length) update.$unset = $unset;
      await ExamAttempt.updateOne({ _id: attempt._id, status: 'in_progress' }, update);
    }
    await submitAttempt(attempt._id, { type: now.getTime() >= attempt.expiresAt.getTime() ? 'auto' : 'manual', now });
  }
  const fresh = await ExamAttempt.findById(attempt._id).lean();
  res.json({
    submitted: true,
    submittedAt: fresh.submittedAt,
    examTitle: exam?.title,
    answered: Object.keys(toPlainAnswers(fresh.answers)).length,
    totalQuestions: fresh.questionOrder.length,
    release: exam ? releaseInfo(exam, fresh.class) : null,
  });
});

/* ----------------------------- Results ----------------------------- */

exports.listResults = asyncHandler(async (req, res) => {
  const filter = { student: req.user._id, status: 'submitted' };
  const p = getPagination(req.query);
  const [attempts, total] = await Promise.all([
    ExamAttempt.find(filter).sort({ submittedAt: -1 }).skip(p.skip).limit(p.limit).populate('exam', 'title released releasedClasses releaseMode releaseAt autoReleasedAt releasedAt').lean(),
    ExamAttempt.countDocuments(filter),
  ]);
  const subjectNames = new Map((await Subject.find().select('name code').lean()).map((s) => [String(s._id), s]));
  const positionsByExam = new Map();
  const items = [];
  for (const a of attempts) {
    if (!a.exam) continue;
    const info = releaseInfo(a.exam, a.class);
    let position = null;
    if (info.released) {
      if (!positionsByExam.has(String(a.exam._id))) {
        // eslint-disable-next-line no-await-in-loop
        positionsByExam.set(String(a.exam._id), await computePositions(a.exam._id));
      }
      position = positionsByExam.get(String(a.exam._id)).get(String(a._id)) || null;
    }
    items.push({
      attemptId: a._id,
      examId: a.exam._id,
      examTitle: a.exam.title,
      submittedAt: a.submittedAt,
      release: info,
      score: info.released ? a.score : null,
      maxScore: a.subjectScores.length * 100,
      subjectScores: info.released
        ? a.subjectScores.map((s) => ({ ...s, name: subjectNames.get(String(s.subject))?.name, code: subjectNames.get(String(s.subject))?.code }))
        : [],
      position,
    });
  }
  res.json(pageResult(items, total, p));
});

exports.getResult = asyncHandler(async (req, res) => {
  const attempt = await ExamAttempt.findOne({ _id: req.params.attemptId, student: req.user._id, status: 'submitted' }).lean();
  if (!attempt) throw ApiError.notFound('This result was not found.');
  const exam = await Exam.findById(attempt.exam).lean();
  if (!exam) throw ApiError.notFound('This exam no longer exists.');
  const info = releaseInfo(exam, attempt.class);
  const base = {
    attemptId: attempt._id,
    examId: exam._id,
    examTitle: exam.title,
    submittedAt: attempt.submittedAt,
    release: info,
    answered: Object.keys(toPlainAnswers(attempt.answers)).length,
    totalQuestions: attempt.questionOrder.length,
  };
  if (!info.released) return res.json(base);

  const [positions, subjects] = await Promise.all([
    computePositions(exam._id),
    Subject.find({ _id: { $in: attempt.subjectScores.map((s) => s.subject) } }).select('name code').lean(),
  ]);
  const names = new Map(subjects.map((s) => [String(s._id), s]));
  const result = {
    ...base,
    score: attempt.score,
    maxScore: attempt.subjectScores.length * 100,
    subjectScores: attempt.subjectScores.map((s) => ({ ...s, name: names.get(String(s.subject))?.name, code: names.get(String(s.subject))?.code })),
    position: positions.get(String(attempt._id)) || null,
    reviewAllowed: exam.allowReview,
  };

  if (exam.allowReview) {
    const answers = toPlainAnswers(attempt.answers);
    const questions = await Question.find({ _id: { $in: attempt.questionOrder.map((q) => q.question) } })
      .select('text options image +correctAnswer +explanation')
      .lean();
    const byId = new Map(questions.map((q) => [String(q._id), q]));
    result.review = attempt.questionOrder.map((item, i) => {
      const q = byId.get(String(item.question));
      return {
        number: i + 1,
        _id: item.question,
        subject: item.subject,
        text: q?.text || 'This question has been removed from the bank.',
        image: q?.image?.url || null,
        options: (item.optionOrder?.length ? item.optionOrder : ['A', 'B', 'C', 'D']).map((key) => ({ key, text: q?.options?.[key] || '' })),
        chosen: answers[String(item.question)] || null,
        correctAnswer: q?.correctAnswer || null,
        explanation: q?.explanation || '',
      };
    });
  }
  return res.json(result);
});

exports.resultSlip = asyncHandler(async (req, res) => {
  const attempt = await ExamAttempt.findOne({ _id: req.params.attemptId, student: req.user._id, status: 'submitted' }).lean();
  if (!attempt) throw ApiError.notFound('This result was not found.');
  const exam = await Exam.findById(attempt.exam).lean();
  if (!exam || !isReleasedFor(exam, attempt.class)) throw ApiError.forbidden('This result has not been released yet.');
  const pdf = await slipForAttempt(exam, attempt);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="result-slip.pdf"`);
  res.send(pdf);
});
