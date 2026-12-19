const mongoose = require('mongoose');
const PracticeAttempt = require('../models/PracticeAttempt');
const ExamAttempt = require('../models/ExamAttempt');
const Question = require('../models/Question');
const Topic = require('../models/Topic');
const Bookmark = require('../models/Bookmark');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { getPagination, pageResult } = require('../utils/pagination');
const { getStudentSubjectIds, getStudentSubjects } = require('../services/combinationService');
const { buildQuestionsForStudent, orderedSubjects, gradeItems, answerPatchUpdate } = require('../services/examService');
const { SAVE_GRACE_MS, JAMB, jambQuestionCount } = require('../utils/constants');
const Subject = require('../models/Subject');
const { idOf } = require('../utils/time');

const oid = (v) => new mongoose.Types.ObjectId(idOf(v));
const PRACTICE_MATCH = { status: 'approved', examOnly: { $ne: true } };

async function assertNotInLiveExam(studentId) {
  const live = await ExamAttempt.exists({ student: studentId, status: 'in_progress', expiresAt: { $gt: new Date() } });
  if (live) throw ApiError.forbidden('You have an exam in progress. Finish it before you practise.', { code: 'EXAM_IN_PROGRESS' });
}

async function assertOwnSubjects(studentId, ids) {
  const mine = await getStudentSubjectIds(studentId);
  if (!mine.length) throw ApiError.forbidden('You have not been given any subjects yet. Please see the school administrator.');
  const bad = ids.filter((id) => !mine.includes(String(id)));
  if (bad.length) throw ApiError.forbidden('You can only practise the subjects in your combination.');
  return mine;
}

async function sample(match, size) {
  const docs = await Question.aggregate([{ $match: match }, { $sample: { size } }, { $project: { _id: 1, subject: 1, topic: 1 } }]);
  return [...new Map(docs.map((d) => [String(d._id), d])).values()];
}

/** Subjects, topics (with question counts) and years the student can practise. */
exports.meta = asyncHandler(async (req, res) => {
  const subjects = await getStudentSubjects(req.user._id);
  const ids = subjects.map((s) => s._id);
  const [topicCounts, years, subjectCounts] = await Promise.all([
    Question.aggregate([{ $match: { ...PRACTICE_MATCH, subject: { $in: ids }, topic: { $exists: true } } }, { $group: { _id: '$topic', count: { $sum: 1 } } }]),
    Question.aggregate([{ $match: { ...PRACTICE_MATCH, subject: { $in: ids }, year: { $exists: true } } }, { $group: { _id: { subject: '$subject', year: '$year' }, count: { $sum: 1 } } }]),
    Question.aggregate([{ $match: { ...PRACTICE_MATCH, subject: { $in: ids } } }, { $group: { _id: '$subject', count: { $sum: 1 } } }]),
  ]);
  const topics = await Topic.find({ _id: { $in: topicCounts.map((t) => t._id) } }).select('name subject').sort({ name: 1 }).lean();
  const tc = new Map(topicCounts.map((t) => [String(t._id), t.count]));
  const sc = new Map(subjectCounts.map((s) => [String(s._id), s.count]));
  res.json({
    subjects: subjects.map((s) => ({
      ...s,
      questionCount: sc.get(String(s._id)) || 0,
      topics: topics.filter((t) => String(t.subject) === String(s._id)).map((t) => ({ _id: t._id, name: t.name, questionCount: tc.get(String(t._id)) })),
      years: years
        .filter((y) => String(y._id.subject) === String(s._id))
        .map((y) => ({ year: y._id.year, questionCount: y.count }))
        .sort((a, b) => b.year - a.year),
    })),
  });
});

exports.start = asyncHandler(async (req, res) => {
  const { mode, subjectId, subjectIds, topicId, year, count, jamb, timed } = req.body;
  const student = req.user;
  await assertNotInLiveExam(student._id);

  let items = [];
  let subjects;
  if (mode === 'practice') {
    // One subject (with optional topic and year), or several subjects at once with `count` questions from each
    subjects = [...new Set((subjectIds && subjectIds.length ? subjectIds : [subjectId]).map(String))];
    await assertOwnSubjects(student._id, subjects);
    const single = subjects.length === 1;
    const docs = await Subject.find({ _id: { $in: subjects } }).select('code isCompulsory').lean();
    const subjectById = new Map(docs.map((d) => [String(d._id), d]));
    // As in JAMB: Use of English (the compulsory subject) comes first
    subjects.sort((a, b) => Number(Boolean(subjectById.get(b)?.isCompulsory)) - Number(Boolean(subjectById.get(a)?.isCompulsory)));
    for (const sid of subjects) {
      const match = { ...PRACTICE_MATCH, subject: oid(sid) };
      if (single && topicId) match.topic = oid(topicId);
      if (single && year) match.year = year;
      // eslint-disable-next-line no-await-in-loop
      items.push(...(await sample(match, jamb ? jambQuestionCount(subjectById.get(sid)) : count)));
    }
    if (!items.length) {
      throw ApiError.notFound(
        single
          ? 'There are no questions for this choice yet. Try another topic or year, or choose "All topics".'
          : 'There are no practice questions for these subjects yet.'
      );
    }
  } else {
    subjects = [...new Set(subjectIds.map(String))];
    await assertOwnSubjects(student._id, subjects);
    // A mock exam follows the JAMB format: 60 Use of English questions, 40 for each other subject
    const docs = await Subject.find({ _id: { $in: subjects } }).select('name code isCompulsory').lean();
    const byId = new Map(docs.map((d) => [String(d._id), d]));
    subjects.sort((a, b) => Number(Boolean(byId.get(b)?.isCompulsory)) - Number(Boolean(byId.get(a)?.isCompulsory)));
    for (const sid of subjects) {
      // eslint-disable-next-line no-await-in-loop
      const picked = await sample({ ...PRACTICE_MATCH, subject: oid(sid) }, jambQuestionCount(byId.get(sid)));
      items.push(...picked);
    }
    if (!items.length) throw ApiError.notFound('There are no practice questions for these subjects yet.');
  }

  const now = new Date();
  // JAMB timing: 2 hours for 180 questions, i.e. 40 seconds a question
  const minutes = mode === 'mock' || timed ? Math.max(5, Math.ceil((items.length * JAMB.SECONDS_PER_QUESTION) / 60)) : undefined;
  const attempt = await PracticeAttempt.create({
    student: student._id,
    mode,
    subjects,
    topic: subjects.length === 1 ? topicId : undefined,
    year: subjects.length === 1 ? year : undefined,
    questions: items.map((q) => ({ question: q._id, subject: q.subject, topic: q.topic })),
    total: items.length,
    durationMinutes: minutes,
    startedAt: now,
    expiresAt: minutes ? new Date(now.getTime() + minutes * 60000) : undefined,
  });
  res.status(201).json(await payload(attempt));
});

async function payload(attempt) {
  const order = attempt.questions.map((q) => ({ question: q.question, subject: q.subject, optionOrder: ['A', 'B', 'C', 'D'] }));
  const [questions, subjects] = await Promise.all([buildQuestionsForStudent(order), orderedSubjects(order)]);
  const base = {
    _id: attempt._id,
    mode: attempt.mode,
    status: attempt.status,
    startedAt: attempt.startedAt,
    expiresAt: attempt.expiresAt,
    durationMinutes: attempt.durationMinutes,
    serverNow: new Date().toISOString(),
    subjects,
    questions,
    total: attempt.total,
    answers: Object.fromEntries(attempt.questions.filter((q) => q.answer).map((q) => [String(q.question), q.answer])),
  };
  // Practice mode reveals the answer for each question as soon as it is answered
  if (attempt.mode === 'practice' || attempt.status === 'submitted') {
    const answered = attempt.questions.filter((q) => q.answer || attempt.status === 'submitted').map((q) => q.question);
    const full = await Question.find({ _id: { $in: answered } }).select('+correctAnswer +explanation').lean();
    const byId = new Map(full.map((q) => [String(q._id), q]));
    base.feedback = Object.fromEntries(
      attempt.questions
        .filter((q) => byId.has(String(q.question)))
        .map((q) => {
          const f = byId.get(String(q.question));
          return [String(q.question), { correct: Boolean(q.correct), correctAnswer: f.correctAnswer, explanation: f.explanation }];
        })
    );
  }
  return base;
}

async function loadOwn(req) {
  const attempt = await PracticeAttempt.findOne({ _id: req.params.id, student: req.user._id });
  if (!attempt) throw ApiError.notFound('This practice session was not found.');
  return attempt;
}

/** True when a timed session's clock (plus the network grace) has run out. */
const timeIsUp = (attempt) => Boolean(attempt.expiresAt) && Date.now() > attempt.expiresAt.getTime() + SAVE_GRACE_MS;

/** Ends a practice session: unanswered questions count as wrong. */
async function finishPractice(attempt) {
  if (attempt.status === 'submitted') return attempt;
  attempt.status = 'submitted';
  attempt.submittedAt = new Date();
  attempt.score = attempt.total ? Math.round((attempt.correctCount / attempt.total) * 100) : 0;
  attempt.maxScore = 100;
  await attempt.save();
  return attempt;
}
exports.finishPractice = finishPractice;

exports.get = asyncHandler(async (req, res) => {
  const attempt = await loadOwn(req);
  if (attempt.status === 'in_progress' && timeIsUp(attempt)) {
    if (attempt.mode === 'mock') await finishMock(attempt);
    else await finishPractice(attempt);
  }
  res.json(await payload(attempt));
});

exports.answer = asyncHandler(async (req, res) => {
  const attempt = await loadOwn(req);
  if (attempt.mode !== 'practice') throw ApiError.badRequest('Answers in a mock exam are checked when you submit.');
  if (attempt.status !== 'in_progress') throw ApiError.gone('This practice session has ended.', { code: 'ALREADY_SUBMITTED' });
  if (timeIsUp(attempt)) {
    await finishPractice(attempt);
    throw ApiError.gone('Time is up. Your practice has been marked.', { code: 'TIME_UP' });
  }
  const item = attempt.questions.find((q) => String(q.question) === req.body.questionId);
  if (!item) throw ApiError.badRequest('This question is not part of your practice session.');
  const full = await Question.findById(item.question).select('+correctAnswer +explanation').lean();
  if (!full) throw ApiError.notFound('This question is no longer available.');

  if (!item.answer) {
    item.answer = req.body.answer;
    item.correct = req.body.answer === full.correctAnswer;
    item.answeredAt = new Date();
    attempt.answeredCount = attempt.questions.filter((q) => q.answer).length;
    attempt.correctCount = attempt.questions.filter((q) => q.correct).length;
    attempt.score = Math.round((attempt.correctCount / attempt.total) * 100);
    await attempt.save();
  }
  res.json({
    questionId: req.body.questionId,
    answer: item.answer,
    correct: item.correct,
    correctAnswer: full.correctAnswer,
    explanation: full.explanation,
    answeredCount: attempt.answeredCount,
    correctCount: attempt.correctCount,
  });
});

exports.saveMock = asyncHandler(async (req, res) => {
  const attempt = await loadOwn(req);
  if (attempt.mode !== 'mock' || attempt.status !== 'in_progress') throw ApiError.gone('This mock exam has ended.', { code: 'ALREADY_SUBMITTED' });
  if (Date.now() > attempt.expiresAt.getTime() + SAVE_GRACE_MS) {
    await finishMock(attempt);
    throw ApiError.gone('Time is up. Your mock exam has been marked.', { code: 'TIME_UP' });
  }
  applyMockAnswers(attempt, req.body.answers);
  await attempt.save();
  res.json({ savedAt: new Date().toISOString(), serverNow: new Date().toISOString(), expiresAt: attempt.expiresAt });
});

function applyMockAnswers(attempt, answers) {
  const order = attempt.questions.map((q) => ({ question: q.question }));
  const { $set, $unset } = answerPatchUpdate(order, answers, 'a');
  attempt.questions.forEach((q) => {
    const key = `a.${q.question}`;
    if ($set[key]) q.answer = $set[key];
    if (key in $unset) q.answer = undefined;
  });
}

async function finishMock(attempt) {
  if (attempt.status === 'submitted') return attempt;
  const answers = Object.fromEntries(attempt.questions.filter((q) => q.answer).map((q) => [String(q.question), q.answer]));
  const graded = await gradeItems(attempt.questions, answers);
  attempt.questions.forEach((q) => {
    q.correct = graded.perQuestion[String(q.question)] || false;
  });
  attempt.subjectScores = graded.subjectScores;
  attempt.score = graded.score;
  attempt.maxScore = graded.subjectScores.length * 100;
  attempt.answeredCount = Object.keys(answers).length;
  attempt.correctCount = graded.correctCount;
  attempt.status = 'submitted';
  attempt.submittedAt = new Date();
  await attempt.save();
  return attempt;
}
exports.finishMock = finishMock;

exports.submit = asyncHandler(async (req, res) => {
  const attempt = await loadOwn(req);
  if (attempt.status === 'in_progress') {
    if (attempt.mode === 'mock') {
      if (Date.now() <= attempt.expiresAt.getTime() + SAVE_GRACE_MS) applyMockAnswers(attempt, req.body?.answers || {});
      await finishMock(attempt);
    } else {
      await finishPractice(attempt);
    }
  }
  res.json(await review(attempt));
});

async function review(attempt) {
  const ids = attempt.questions.map((q) => q.question);
  const [full, subjects, bookmarks] = await Promise.all([
    Question.find({ _id: { $in: ids } }).select('text options image +correctAnswer +explanation').lean(),
    orderedSubjects(attempt.questions),
    Bookmark.find({ student: attempt.student, question: { $in: ids } }).select('question').lean(),
  ]);
  const byId = new Map(full.map((q) => [String(q._id), q]));
  const marked = new Set(bookmarks.map((b) => String(b.question)));
  const names = new Map(subjects.map((s) => [String(s._id), s.name]));
  return {
    _id: attempt._id,
    mode: attempt.mode,
    status: attempt.status,
    startedAt: attempt.startedAt,
    submittedAt: attempt.submittedAt,
    total: attempt.total,
    answeredCount: attempt.answeredCount,
    correctCount: attempt.correctCount,
    score: attempt.score,
    maxScore: attempt.maxScore,
    subjects,
    subjectScores: attempt.subjectScores.map((s) => ({ ...s.toObject?.() || s, name: names.get(String(s.subject)) })),
    questions: attempt.questions.map((item, i) => {
      const q = byId.get(String(item.question));
      return {
        number: i + 1,
        _id: item.question,
        subject: item.subject,
        text: q?.text || 'This question has been removed from the bank.',
        image: q?.image?.url || null,
        options: ['A', 'B', 'C', 'D'].map((key) => ({ key, text: q?.options?.[key] || '' })),
        chosen: item.answer || null,
        correct: Boolean(item.correct),
        correctAnswer: q?.correctAnswer || null,
        explanation: q?.explanation || '',
        bookmarked: marked.has(String(item.question)),
      };
    }),
  };
}

exports.review = asyncHandler(async (req, res) => {
  const attempt = await loadOwn(req);
  if (attempt.status !== 'submitted') {
    if (attempt.mode === 'mock') throw ApiError.badRequest('Submit the mock exam first to see the answers.');
  }
  res.json(await review(attempt));
});

exports.history = asyncHandler(async (req, res) => {
  const filter = { student: req.user._id };
  if (req.query.mode) filter.mode = req.query.mode;
  const p = getPagination(req.query);
  const [items, total] = await Promise.all([
    PracticeAttempt.find(filter)
      .sort({ createdAt: -1 })
      .skip(p.skip)
      .limit(p.limit)
      .select('-questions')
      .populate('subjects', 'name code')
      .populate('topic', 'name')
      .lean(),
    PracticeAttempt.countDocuments(filter),
  ]);
  res.json(pageResult(items, total, p));
});

/* ----------------------------- Bookmarks ----------------------------- */

exports.listBookmarks = asyncHandler(async (req, res) => {
  const filter = { student: req.user._id };
  const mine = await getStudentSubjectIds(req.user._id);
  filter.subject = { $in: mine };
  if (req.query.subject) filter.subject = mine.includes(String(req.query.subject)) ? req.query.subject : null;
  const p = getPagination(req.query);
  const [items, total] = await Promise.all([
    Bookmark.find(filter).sort({ createdAt: -1 }).skip(p.skip).limit(p.limit).populate('subject', 'name code').lean(),
    Bookmark.countDocuments(filter),
  ]);
  const questions = await Question.find({ _id: { $in: items.map((b) => b.question) } }).select('text options image +correctAnswer +explanation').lean();
  const byId = new Map(questions.map((q) => [String(q._id), q]));
  res.json(pageResult(items.map((b) => ({ ...b, question: byId.get(String(b.question)) || null })), total, p));
});

exports.addBookmark = asyncHandler(async (req, res) => {
  const q = await Question.findOne({ _id: req.body.questionId, ...PRACTICE_MATCH }).select('subject').lean();
  if (!q) throw ApiError.notFound('This question cannot be bookmarked.');
  const mine = await getStudentSubjectIds(req.user._id);
  if (!mine.includes(String(q.subject))) throw ApiError.forbidden('This question is not in your subjects.');
  // Only questions the student has already seen with answers (practice/mock) can be saved
  const seen = await PracticeAttempt.exists({
    student: req.user._id,
    'questions.question': q._id,
    $or: [{ mode: 'practice' }, { status: 'submitted' }],
  });
  if (!seen) throw ApiError.forbidden('You can only bookmark questions you have practised.');
  const bookmark = await Bookmark.findOneAndUpdate(
    { student: req.user._id, question: q._id },
    { $set: { subject: q.subject, note: req.body.note } },
    { upsert: true, new: true }
  );
  res.status(201).json(bookmark);
});

exports.removeBookmark = asyncHandler(async (req, res) => {
  const filter = { student: req.user._id, $or: [{ _id: req.params.id }, { question: req.params.id }] };
  await Bookmark.deleteOne(filter);
  res.status(204).end();
});
