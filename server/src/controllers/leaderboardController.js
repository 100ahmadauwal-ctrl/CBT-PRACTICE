const mongoose = require('mongoose');
const Exam = require('../models/Exam');
const ExamAttempt = require('../models/ExamAttempt');
const PracticeAttempt = require('../models/PracticeAttempt');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { getPagination, pageResult } = require('../utils/pagination');
const { ROLES } = require('../utils/constants');
const { idOf } = require('../utils/time');
const { classMap } = require('../services/refData');

const DAY = 24 * 60 * 60 * 1000;
const PRACTICE_MIN_ANSWERED = 10;
const { ObjectId } = mongoose.Types;

/* ----------------------------- Who may see what ----------------------------- */

/**
 * Which submitted scripts of an exam the user may see on a leaderboard:
 * - admin: every script, released or not;
 * - staff: classes whose results are released, plus their own classes if they may see unreleased results;
 * - student: classes whose results are released.
 * Returns null when the user may see every script, [] when none, otherwise the class ids.
 */
function visibleClasses(exam, user) {
  if (user.role === ROLES.ADMIN || exam.released) return null;
  const classes = new Set((exam.releasedClasses || []).map(idOf));
  if (user.role === ROLES.STAFF && user.permissions?.viewUnreleasedResults) {
    (user.staffClasses || []).forEach((c) => classes.add(idOf(c)));
  }
  return [...classes];
}

/** Mongo filter for the scripts of one exam that the user may see, or null if none. */
function attemptFilter(exam, user) {
  const classes = visibleClasses(exam, user);
  if (classes && !classes.length) return null;
  const filter = { exam: exam._id, status: 'submitted' };
  if (classes) filter.class = { $in: classes.map((c) => new ObjectId(c)) };
  return filter;
}

/** Exams that have finished (time is up, or closed early) and have been published. */
async function finishedExams() {
  const now = new Date();
  return Exam.find({ status: 'published', $or: [{ endAt: { $lte: now } }, { closedAt: { $lte: now } }] })
    .select('title startAt endAt closedAt released releasedClasses subjects.subject')
    .sort({ endAt: -1 })
    .lean();
}

/** Students only see a short name (first name and surname initial) for other students. */
function displayName(user, viewer, isMe) {
  const full = user?.name || 'Deleted student';
  if (viewer.role !== ROLES.STUDENT || isMe) return full;
  const parts = full.trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : parts[0];
}

/** Ranks rows already sorted best first; equal keys share a position (1, 2, 2, 4). */
function rank(rows, key) {
  let position = 0;
  let prev;
  rows.forEach((r, i) => {
    const k = key(r);
    if (k !== prev) {
      position = i + 1;
      prev = k;
    }
    r.position = position;
  });
  return rows;
}

/** Pipeline stages that put { _id, name, regNumber, class } of the student in `studentDoc`. */
const withStudent = [
  { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'studentDoc', pipeline: [{ $project: { name: 1, regNumber: 1, class: 1 } }] } },
  { $set: { studentDoc: { $first: '$studentDoc' } } },
];

const percent = (score, max) => (max > 0 ? Math.round((score / max) * 1000) / 10 : 0);

/** { _id, name } of these classes (all classes when ids is not given), by name. From the cached table. */
async function classOptions(ids) {
  const table = await classMap(ids || []);
  const list = ids ? ids.map((id) => table.get(String(id))).filter(Boolean) : [...table.values()];
  return list.map((c) => ({ _id: c._id, name: c.name })).sort((a, b) => a.name.localeCompare(b.name));
}

/* ----------------------------- Live exams ----------------------------- */

/** Finished exams that have at least one script the user may see, newest first, with the number of scripts. */
async function examsList(user, finished) {
  const exams = finished || (await finishedExams());
  const filters = exams.map((e) => attemptFilter(e, user)).filter(Boolean);
  // The scripts of every exam are counted in one query
  const counts = filters.length
    ? await ExamAttempt.aggregate([{ $match: { $or: filters } }, { $group: { _id: '$exam', n: { $sum: 1 } } }])
    : [];
  const byExam = new Map(counts.map((c) => [String(c._id), c.n]));
  return exams
    .map((e) => ({
      _id: e._id,
      title: e.title,
      endAt: e.closedAt && e.closedAt < e.endAt ? e.closedAt : e.endAt,
      candidates: byExam.get(String(e._id)) || 0,
    }))
    .filter((e) => e.candidates > 0);
}

exports.exams = asyncHandler(async (req, res) => {
  res.json({ items: await examsList(req.user) });
});

/** One live exam: every student who sat it, ranked by total score regardless of class. */
async function examBoard(examOrId, user, query = {}) {
  // The summary passes the exam it has already read; the exam page passes its id
  const exam =
    examOrId && examOrId.title !== undefined
      ? { status: 'published', ...examOrId }
      : await Exam.findById(examOrId).select('title startAt endAt closedAt status released releasedClasses subjects.subject').lean();
  if (!exam || exam.status !== 'published') throw ApiError.notFound('This exam was not found.');
  const filter = attemptFilter(exam, user);
  if (!filter) throw ApiError.forbidden('The results of this exam have not been released yet.');

  const [raw, classTable] = await Promise.all([
    ExamAttempt.aggregate([
      { $match: filter },
      { $project: { _id: '$student', attemptId: '$_id', class: 1, score: 1, subjectScores: 1, submittedAt: 1, startedAt: 1 } },
      ...withStudent,
    ]),
    classMap(),
  ]);
  const attempts = raw.map((a) => ({
    ...a,
    _id: a.attemptId,
    student: a.studentDoc || null,
    class: a.class ? classTable.get(String(a.class)) || { _id: a.class } : null,
  }));

  const me = String(user._id);
  const rows = attempts
    .map((a) => {
      const isMe = String(a.student?._id) === me;
      const maxScore = (a.subjectScores?.length || 0) * 100;
      return {
        attemptId: a._id,
        studentId: a.student?._id,
        name: displayName(a.student, user, isMe),
        regNumber: user.role === ROLES.STUDENT ? undefined : a.student?.regNumber || '',
        classId: idOf(a.class),
        className: a.class?.name || '',
        score: a.score,
        maxScore,
        percent: percent(a.score, maxScore),
        // Time used breaks ties in the listing order only; equal scores share a position
        minutes: a.submittedAt && a.startedAt ? Math.max(1, Math.round((a.submittedAt - a.startedAt) / 60000)) : null,
        isMe,
      };
    })
    .sort((a, b) => b.score - a.score || (a.minutes ?? 1e9) - (b.minutes ?? 1e9) || a.name.localeCompare(b.name));
  rank(rows, (r) => r.score);

  // Position within each class, among the scripts the user may see
  const byClass = new Map();
  rows.forEach((r) => {
    const k = r.classId || 'none';
    if (!byClass.has(k)) byClass.set(k, []);
    byClass.get(k).push(r);
  });
  byClass.forEach((list) => {
    let pos = 0;
    let prev;
    list.forEach((r, i) => {
      if (r.score !== prev) {
        pos = i + 1;
        prev = r.score;
      }
      r.classPosition = pos;
      r.classSize = list.length;
    });
  });

  const scores = rows.map((r) => r.score);
  const summary = rows.length
    ? {
        candidates: rows.length,
        highest: Math.max(...scores),
        average: Math.round(scores.reduce((s, v) => s + v, 0) / rows.length),
        classes: byClass.size,
      }
    : { candidates: 0, highest: 0, average: 0, classes: 0 };

  const shown = query.class ? rows.filter((r) => r.classId === String(query.class)) : rows;
  const p = getPagination(query, { defaultLimit: 50, maxLimit: 200 });
  return {
    ...pageResult(shown.slice(p.skip, p.skip + p.limit), shown.length, p),
    exam: { _id: exam._id, title: exam.title, endAt: exam.endAt, released: exam.released },
    summary,
    me: rows.find((r) => r.isMe) || null,
    classes: await classOptions([...byClass.keys()].filter((k) => k !== 'none')),
  };
}

exports.exam = asyncHandler(async (req, res) => {
  res.json(await examBoard(req.params.id, req.user, req.query));
});

/* ----------------------------- Overall (all live exams) ----------------------------- */

/**
 * Every live exam the user may see, combined. Students are ranked by their total score over
 * those exams, highest first; equal totals share a position.
 */
async function overallBoard(user, query = {}, finished = null) {
  const exams = finished || (await finishedExams());
  const or = exams.map((e) => attemptFilter(e, user)).filter(Boolean);
  const rowsAgg = or.length
    ? await ExamAttempt.aggregate([
        { $match: { $or: or } },
        { $project: { student: 1, exam: 1, score: 1, max: { $multiply: [{ $size: { $ifNull: ['$subjectScores', []] } }, 100] } } },
        {
          $group: {
            _id: '$student',
            exams: { $sum: 1 },
            score: { $sum: '$score' },
            max: { $sum: '$max' },
            best: { $max: '$score' },
          },
        },
        ...withStudent,
      ])
    : [];

  const classTable = await classMap();
  const byId = new Map(
    rowsAgg
      .filter((r) => r.studentDoc)
      .map((r) => [String(r._id), { ...r.studentDoc, class: r.studentDoc.class ? classTable.get(String(r.studentDoc.class)) || { _id: r.studentDoc.class } : null }])
  );
  const me = String(user._id);

  const rows = rowsAgg
    .map((r) => {
      const u = byId.get(String(r._id));
      const isMe = String(r._id) === me;
      return {
        studentId: r._id,
        name: displayName(u, user, isMe),
        regNumber: user.role === ROLES.STUDENT ? undefined : u?.regNumber || '',
        classId: idOf(u?.class),
        className: u?.class?.name || '',
        exams: r.exams,
        totalScore: r.score,
        averageScore: Math.round(r.score / r.exams),
        best: r.best,
        percent: percent(r.score, r.max),
        isMe,
      };
    })
    .sort((a, b) => b.totalScore - a.totalScore || b.percent - a.percent || a.name.localeCompare(b.name));
  rank(rows, (r) => r.totalScore);

  const shown = query.class ? rows.filter((r) => r.classId === String(query.class)) : rows;
  const p = getPagination(query, { defaultLimit: 50, maxLimit: 200 });
  return {
    ...pageResult(shown.slice(p.skip, p.skip + p.limit), shown.length, p),
    examCount: or.length,
    me: rows.find((r) => r.isMe) || null,
    classes: await classOptions([...new Set(rows.map((r) => r.classId).filter(Boolean))]),
  };
}

exports.overall = asyncHandler(async (req, res) => {
  res.json(await overallBoard(req.user, req.query));
});

/* ----------------------------- Practice ----------------------------- */

/**
 * Practice and mock exams over the last 30 days, ranked by accuracy (share of answered questions that
 * were right), highest first; equal accuracy is ordered by more correct answers.
 */
exports.practice = asyncHandler(async (req, res) => {
  const isStudent = req.user.role === ROLES.STUDENT;
  const scope = isStudent && req.query.scope !== 'school' ? 'class' : 'school';
  const since = new Date(Date.now() - 30 * DAY);
  const match = { status: 'submitted', submittedAt: { $gte: since }, answeredCount: { $gt: 0 } };
  const classId = isStudent ? (scope === 'class' ? idOf(req.user.class) : null) : req.query.class || null;
  // One query: totals per student, joined with the student (and narrowed to the class if asked)
  const [agg, classTable] = await Promise.all([
    PracticeAttempt.aggregate([
      { $match: match },
      { $group: { _id: '$student', answered: { $sum: '$answeredCount' }, correct: { $sum: '$correctCount' }, sessions: { $sum: 1 } } },
      { $match: { answered: { $gte: PRACTICE_MIN_ANSWERED } } },
      ...withStudent,
      ...(classId ? [{ $match: { 'studentDoc.class': new ObjectId(classId) } }] : []),
      { $addFields: { exact: { $divide: ['$correct', '$answered'] } } },
      { $addFields: { accuracy: { $round: [{ $multiply: ['$exact', 100] }, 1] } } },
      { $sort: { exact: -1, correct: -1, answered: -1 } },
      { $limit: 500 },
    ]),
    classMap(),
  ]);
  const byId = new Map(
    agg
      .filter((r) => r.studentDoc)
      .map((r) => [String(r._id), { ...r.studentDoc, class: r.studentDoc.class ? classTable.get(String(r.studentDoc.class)) : null }])
  );
  const me = String(req.user._id);
  const rows = agg.map((r) => {
    const u = byId.get(String(r._id));
    const isMe = String(r._id) === me;
    return {
      studentId: r._id,
      name: displayName(u, req.user, isMe),
      regNumber: isStudent ? undefined : u?.regNumber || '',
      className: u?.class?.name || '',
      answered: r.answered,
      correct: r.correct,
      accuracy: r.accuracy,
      sessions: r.sessions,
      isMe,
    };
  });
  rank(rows, (r) => `${r.accuracy}|${r.correct}`);
  const p = getPagination(req.query, { defaultLimit: 50, maxLimit: 200 });
  res.json({
    ...pageResult(rows.slice(p.skip, p.skip + p.limit), rows.length, p),
    scope,
    since,
    minAnswered: PRACTICE_MIN_ANSWERED,
    me: rows.find((r) => r.isMe) || null,
    classes: isStudent ? [] : await classOptions(),
  });
});

/* ----------------------------- Dashboard card ----------------------------- */

/** Top five of the latest live exam and of the overall table, with the viewer's own places. */
exports.summary = asyncHandler(async (req, res) => {
  const pick = (data) => ({ top: data.items, me: data.me, total: data.total });
  // The finished exams are read once and shared by both tables, which are built at the same time
  const finished = await finishedExams();
  const [examData, overallData] = await Promise.all([
    examsList(req.user, finished).then(([latest]) =>
      latest ? examBoard(finished.find((e) => String(e._id) === String(latest._id)), req.user, { limit: 5 }) : null
    ),
    overallBoard(req.user, { limit: 5 }, finished),
  ]);
  res.json({
    latestExam: examData ? { ...pick(examData), exam: examData.exam, summary: examData.summary } : null,
    overall: { ...pick(overallData), examCount: overallData.examCount },
  });
});
