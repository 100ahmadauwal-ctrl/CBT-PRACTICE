const mongoose = require('mongoose');
const PracticeAttempt = require('../models/PracticeAttempt');
const ExamAttempt = require('../models/ExamAttempt');
const Question = require('../models/Question');
const Bookmark = require('../models/Bookmark');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { getPagination, pageResult } = require('../utils/pagination');
const { getStudentSubjectIds, getStudentSubjects } = require('../services/combinationService');
const { buildQuestionsForStudent, orderedSubjects, gradeItems, answerPatchUpdate } = require('../services/examService');
const { SAVE_GRACE_MS, JAMB, jambQuestionCount } = require('../utils/constants');
const { idOf } = require('../utils/time');
const caches = require('../services/caches');
const { subjectMap, topicMap, getQuestions, primeQuestions, questionsVersion, QUESTION_PROJECTION } = require('../services/refData');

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
  // The whole question comes back with the draw and goes into the cache, so showing it needs no second read
  const version = questionsVersion();
  const docs = await Question.aggregate([{ $match: match }, { $sample: { size } }, { $project: QUESTION_PROJECTION }]);
  primeQuestions(docs, version);
  return [...new Map(docs.map((d) => [String(d._id), d])).values()];
}

/**
 * Practice question counts for each subject: { total, topics: Map topicId -> n, years: Map year -> n }.
 * Cached per subject; any change to a question or topic clears the cache.
 */
async function practiceStats(subjectIds) {
  const out = new Map();
  const missing = [];
  subjectIds.map(String).forEach((id) => {
    const hit = caches.practiceStats.get(id);
    if (hit) out.set(id, hit);
    else missing.push(id);
  });
  if (missing.length) {
    const generation = caches.practiceStats.generation;
    const [facets] = await Question.aggregate([
      { $match: { ...PRACTICE_MATCH, subject: { $in: missing.map(oid) } } },
      {
        $facet: {
          total: [{ $group: { _id: '$subject', count: { $sum: 1 } } }],
          topics: [{ $match: { topic: { $ne: null } } }, { $group: { _id: { subject: '$subject', topic: '$topic' }, count: { $sum: 1 } } }],
          years: [{ $match: { year: { $ne: null } } }, { $group: { _id: { subject: '$subject', year: '$year' }, count: { $sum: 1 } } }],
        },
      },
    ]);
    const fresh = new Map(missing.map((id) => [id, { total: 0, topics: new Map(), years: new Map() }]));
    facets.total.forEach((t) => fresh.has(String(t._id)) && (fresh.get(String(t._id)).total = t.count));
    facets.topics.forEach((t) => fresh.get(String(t._id.subject))?.topics.set(String(t._id.topic), t.count));
    facets.years.forEach((y) => fresh.get(String(y._id.subject))?.years.set(y._id.year, y.count));
    fresh.forEach((stats, id) => {
      if (generation === caches.practiceStats.generation) caches.practiceStats.set(id, stats);
      out.set(id, stats);
    });
  }
  return out;
}

/**
 * Subjects, topics and years the student can practise. Only topics and years that have
 * questions are listed; the number of questions in the bank is never shown to students.
 */
exports.meta = asyncHandler(async (req, res) => {
  const subjects = await getStudentSubjects(req.user._id);
  const [stats, topicTable] = await Promise.all([practiceStats(subjects.map((s) => s._id)), topicMap()]);
  res.json({
    subjects: subjects.map((s) => {
      const st = stats.get(String(s._id));
      return {
        ...s,
        hasQuestions: st.total > 0,
        topics: [...st.topics.keys()]
          .map((id) => topicTable.get(id))
          .filter((t) => t && String(t.subject) === String(s._id))
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((t) => ({ _id: t._id, name: t.name })),
        years: [...st.years.keys()].sort((a, b) => b - a).map((year) => ({ year })),
      };
    }),
  });
});

exports.start = asyncHandler(async (req, res) => {
  const { mode, subjectId, subjectIds, topicId, year, years, count, jamb, timed } = req.body;
  const student = req.user;
  const requested = mode === 'practice' ? (subjectIds && subjectIds.length ? subjectIds : [subjectId]) : subjectIds;
  let subjects = [...new Set(requested.map(String))];
  // The checks and the subject details are read at the same time
  const checks = await Promise.allSettled([
    assertNotInLiveExam(student._id),
    assertOwnSubjects(student._id, subjects),
    subjectMap(subjects),
  ]);
  const failed = checks.find((c) => c.status === 'rejected');
  if (failed) throw failed.reason;
  const subjectById = checks[2].value;
  // As in JAMB: Use of English (the compulsory subject) comes first
  subjects.sort((a, b) => Number(Boolean(subjectById.get(b)?.isCompulsory)) - Number(Boolean(subjectById.get(a)?.isCompulsory)));
  const single = subjects.length === 1;
  // The past-paper year of each subject: chosen per subject, or the one year of a single-subject practice
  const yearOf = new Map((years || []).filter((y) => subjects.includes(String(y.subject))).map((y) => [String(y.subject), y.year]));
  if (mode === 'practice' && single && year && !yearOf.has(subjects[0])) yearOf.set(subjects[0], year);
  const topicOnly = mode === 'practice' && single && topicId;

  // JAMB length (60 Use of English, 40 for each other subject) in a mock exam or a "JAMB standard" practice
  const needFor = (sid) => (mode === 'mock' || jamb ? jambQuestionCount(subjectById.get(sid)) : count);
  const papers = new Map();
  const draw = async (sid) => {
    const need = needFor(sid);
    const base = { ...PRACTICE_MATCH, subject: oid(sid) };
    if (topicOnly) base.topic = oid(topicId);
    const y = yearOf.get(sid);
    if (!y) return sample(base, need);
    const own = await sample({ ...base, year: y }, need);
    // A year with fewer questions in the bank than needed is completed from the subject's other years
    // (practice on one topic keeps to its topic and year instead)
    const extra = own.length < need && !topicOnly ? await sample({ ...base, year: { $ne: y } }, need - own.length) : [];
    papers.set(sid, { subject: oid(sid), year: y, fromYear: own.length, fromOtherYears: extra.length });
    return [...own, ...extra];
  };
  // Every subject's questions are drawn at the same time
  const items = (await Promise.all(subjects.map(draw))).flat();
  if (!items.length) {
    throw ApiError.notFound(
      mode === 'practice' && single
        ? 'There are no questions for this choice yet. Try another topic or year, or choose "All topics".'
        : 'There are no practice questions for these subjects yet.'
    );
  }

  const now = new Date();
  // JAMB timing: 2 hours for 180 questions, i.e. 40 seconds a question
  const minutes = mode === 'mock' || timed ? Math.max(5, Math.ceil((items.length * JAMB.SECONDS_PER_QUESTION) / 60)) : undefined;
  const attempt = await PracticeAttempt.create({
    student: student._id,
    mode,
    subjects,
    topic: subjects.length === 1 ? topicId : undefined,
    year: subjects.length === 1 ? yearOf.get(subjects[0]) : undefined,
    papers: subjects.filter((sid) => papers.has(sid)).map((sid) => papers.get(sid)),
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
    papers: attempt.papers || [],
    answers: Object.fromEntries(attempt.questions.filter((q) => q.answer).map((q) => [String(q.question), q.answer])),
  };
  // Correct answers and explanations are only sent once the session has been submitted (practice and mock alike)
  if (attempt.status === 'submitted') {
    const byId = await getQuestions(attempt.questions.map((q) => q.question));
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

/** Ends a practice session and marks it: unanswered questions count as wrong. The score is a percentage. */
async function finishPractice(attempt) {
  if (attempt.status === 'submitted') return attempt;
  const answers = Object.fromEntries(attempt.questions.filter((q) => q.answer).map((q) => [String(q.question), q.answer]));
  const graded = await gradeItems(attempt.questions, answers);
  attempt.questions.forEach((q) => {
    q.correct = graded.perQuestion[String(q.question)] || false;
  });
  attempt.subjectScores = graded.subjectScores;
  attempt.answeredCount = Object.keys(answers).length;
  attempt.correctCount = graded.correctCount;
  attempt.score = attempt.total ? Math.round((graded.correctCount / attempt.total) * 100) : 0;
  attempt.maxScore = 100;
  attempt.status = 'submitted';
  attempt.submittedAt = new Date();
  await attempt.save();
  return attempt;
}

const finishAttempt = (attempt) => (attempt.mode === 'mock' ? finishMock(attempt) : finishPractice(attempt));
exports.finishPractice = finishPractice;

exports.get = asyncHandler(async (req, res) => {
  const attempt = await loadOwn(req);
  if (attempt.status === 'in_progress' && timeIsUp(attempt)) await finishAttempt(attempt);
  res.json(await payload(attempt));
});

/** Saves one practice answer (it can be changed until the end). It is not marked until the practice is submitted. */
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
  item.answer = req.body.answer;
  item.answeredAt = new Date();
  attempt.answeredCount = attempt.questions.filter((q) => q.answer).length;
  await attempt.save();
  res.json({ questionId: req.body.questionId, answer: item.answer, answeredCount: attempt.answeredCount });
});

/** Saves answers of a mock exam or a practice (changed or cleared ones). Nothing is marked until submission. */
exports.saveMock = asyncHandler(async (req, res) => {
  const attempt = await loadOwn(req);
  const what = attempt.mode === 'mock' ? 'mock exam' : 'practice';
  if (attempt.status !== 'in_progress') throw ApiError.gone(`This ${what} has ended.`, { code: 'ALREADY_SUBMITTED' });
  if (timeIsUp(attempt)) {
    await finishAttempt(attempt);
    throw ApiError.gone(`Time is up. Your ${what} has been marked.`, { code: 'TIME_UP' });
  }
  applyMockAnswers(attempt, req.body.answers);
  attempt.answeredCount = attempt.questions.filter((q) => q.answer).length;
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
    // Answers sent with the submission count unless the time (plus the network grace) had already run out
    if (!timeIsUp(attempt)) applyMockAnswers(attempt, req.body?.answers || {});
    await finishAttempt(attempt);
  }
  res.json(await review(attempt));
});

async function review(attempt) {
  const ids = attempt.questions.map((q) => q.question);
  const [byId, subjects, bookmarks] = await Promise.all([
    getQuestions(ids),
    orderedSubjects(attempt.questions),
    Bookmark.find({ student: attempt.student, question: { $in: ids } }).select('question').lean(),
  ]);
  const marked = new Set(bookmarks.map((b) => String(b.question)));
  const names = new Map(subjects.map((s) => [String(s._id), s.name]));
  return {
    _id: attempt._id,
    mode: attempt.mode,
    status: attempt.status,
    startedAt: attempt.startedAt,
    submittedAt: attempt.submittedAt,
    total: attempt.total,
    papers: attempt.papers || [],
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
    throw ApiError.badRequest(attempt.mode === 'mock' ? 'Submit the mock exam first to see the answers.' : 'Finish the practice first to see your result and the answers.');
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
