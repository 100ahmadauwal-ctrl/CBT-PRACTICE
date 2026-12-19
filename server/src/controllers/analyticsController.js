const mongoose = require('mongoose');
const User = require('../models/User');
const Class = require('../models/Class');
const Subject = require('../models/Subject');
const Topic = require('../models/Topic');
const Question = require('../models/Question');
const Exam = require('../models/Exam');
const ExamAttempt = require('../models/ExamAttempt');
const PracticeAttempt = require('../models/PracticeAttempt');
const StudentSubjectCombination = require('../models/StudentSubjectCombination');
const AuditLog = require('../models/AuditLog');
const asyncHandler = require('../utils/asyncHandler');
const { getStudentSubjectIds } = require('../services/combinationService');
const { examPhase } = require('../services/examService');
const { isReleasedFor } = require('../services/resultService');
const { ROLES } = require('../utils/constants');
const { idOf } = require('../utils/time');

const DAY = 24 * 60 * 60 * 1000;

/* ----------------------------- Student ----------------------------- */

exports.studentAnalytics = asyncHandler(async (req, res) => {
  const studentId = req.user._id;
  const subjectIds = (await getStudentSubjectIds(studentId)).map((id) => new mongoose.Types.ObjectId(id));

  const [attempts, examAttempts, bySubject, byTopic, subjects] = await Promise.all([
    PracticeAttempt.find({ student: studentId, status: 'submitted' }).sort({ submittedAt: 1 }).select('mode score maxScore submittedAt total correctCount answeredCount').lean(),
    ExamAttempt.find({ student: studentId, status: 'submitted' }).sort({ submittedAt: 1 }).select('exam class score subjectScores submittedAt').populate('exam', 'title released releasedClasses').lean(),
    PracticeAttempt.aggregate([
      { $match: { student: studentId } },
      { $unwind: '$questions' },
      { $match: { 'questions.answer': { $exists: true, $ne: null }, 'questions.subject': { $in: subjectIds } } },
      { $group: { _id: '$questions.subject', answered: { $sum: 1 }, correct: { $sum: { $cond: ['$questions.correct', 1, 0] } } } },
    ]),
    PracticeAttempt.aggregate([
      { $match: { student: studentId } },
      { $unwind: '$questions' },
      { $match: { 'questions.answer': { $exists: true, $ne: null }, 'questions.topic': { $exists: true, $ne: null }, 'questions.subject': { $in: subjectIds } } },
      { $group: { _id: '$questions.topic', subject: { $first: '$questions.subject' }, answered: { $sum: 1 }, correct: { $sum: { $cond: ['$questions.correct', 1, 0] } } } },
    ]),
    Subject.find({ _id: { $in: subjectIds } }).select('name code isCompulsory').sort({ isCompulsory: -1, name: 1 }).lean(),
  ]);

  const progress = [
    ...attempts
      .filter((a) => a.mode === 'mock' || a.answeredCount > 0)
      .map((a) => ({ date: a.submittedAt, type: a.mode === 'mock' ? 'Mock exam' : 'Practice', percent: a.maxScore ? Math.round((a.score / a.maxScore) * 100) : 0 })),
    ...examAttempts
      .filter((a) => a.exam && isReleasedFor(a.exam, a.class))
      .map((a) => ({ date: a.submittedAt, type: 'School exam', title: a.exam.title, percent: Math.round((a.score / Math.max(1, a.subjectScores.length * 100)) * 100) })),
  ]
    .sort((a, b) => new Date(a.date) - new Date(b.date))
    .slice(-30);

  const subjectStats = subjects.map((s) => {
    const row = bySubject.find((r) => String(r._id) === String(s._id));
    return {
      _id: s._id,
      name: s.name,
      code: s.code,
      answered: row?.answered || 0,
      correct: row?.correct || 0,
      accuracy: row?.answered ? Math.round((row.correct / row.answered) * 100) : null,
    };
  });

  const topicNames = new Map((await Topic.find({ _id: { $in: byTopic.map((t) => t._id) } }).select('name').lean()).map((t) => [String(t._id), t.name]));
  const subjectNames = new Map(subjects.map((s) => [String(s._id), s.name]));
  const topics = byTopic
    .filter((t) => t.answered >= 3)
    .map((t) => ({
      _id: t._id,
      name: topicNames.get(String(t._id)) || 'Topic',
      subject: subjectNames.get(String(t.subject)) || '',
      subjectId: t.subject,
      answered: t.answered,
      accuracy: Math.round((t.correct / t.answered) * 100),
    }))
    .sort((a, b) => a.accuracy - b.accuracy);

  const answered = subjectStats.reduce((s, x) => s + x.answered, 0);
  const correct = subjectStats.reduce((s, x) => s + x.correct, 0);
  res.json({
    totals: {
      questionsAnswered: answered,
      accuracy: answered ? Math.round((correct / answered) * 100) : null,
      practiceSessions: attempts.filter((a) => a.mode === 'practice').length,
      mockExams: attempts.filter((a) => a.mode === 'mock').length,
    },
    progress,
    subjects: subjectStats,
    weakTopics: topics.filter((t) => t.accuracy < 60).slice(0, 6),
    strongTopics: topics.filter((t) => t.accuracy >= 75).reverse().slice(0, 6),
  });
});

exports.leaderboard = asyncHandler(async (req, res) => {
  const scope = req.query.scope === 'school' ? 'school' : 'class';
  const since = new Date(Date.now() - 30 * DAY);
  const match = { status: 'submitted', submittedAt: { $gte: since }, answeredCount: { $gt: 0 } };
  if (scope === 'class' && req.user.class) {
    const classmates = await User.find({ role: ROLES.STUDENT, class: req.user.class }).distinct('_id');
    match.student = { $in: classmates };
  }
  const rows = await PracticeAttempt.aggregate([
    { $match: match },
    { $group: { _id: '$student', answered: { $sum: '$answeredCount' }, correct: { $sum: '$correctCount' }, sessions: { $sum: 1 } } },
    { $match: { answered: { $gte: 10 } } },
    { $addFields: { accuracy: { $round: [{ $multiply: [{ $divide: ['$correct', '$answered'] }, 100] }, 0] } } },
    { $sort: { correct: -1, accuracy: -1 } },
    { $limit: 200 },
  ]);
  const users = await User.find({ _id: { $in: rows.map((r) => r._id) } }).select('name class').populate('class', 'name').lean();
  const byId = new Map(users.map((u) => [String(u._id), u]));
  let rank = 0;
  let prev = null;
  const ranked = rows.map((r, i) => {
    if (r.correct !== prev) { rank = i + 1; prev = r.correct; }
    const u = byId.get(String(r._id));
    const parts = (u?.name || 'Student').split(' ');
    return {
      rank,
      studentId: r._id,
      // Only first name and surname initial are shown to other students
      name: parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : parts[0],
      className: u?.class?.name || '',
      answered: r.answered,
      correct: r.correct,
      accuracy: r.accuracy,
      sessions: r.sessions,
      isMe: String(r._id) === String(req.user._id),
    };
  });
  res.json({ scope, since, items: ranked.slice(0, 20), me: ranked.find((r) => r.isMe) || null, total: ranked.length });
});

/* ----------------------------- Admin ----------------------------- */

exports.adminOverview = asyncHandler(async (req, res) => {
  const now = new Date();
  const since = new Date(now.getTime() - 13 * DAY);
  since.setHours(0, 0, 0, 0);

  const [
    students, suspended, staff, classes, questionStatus, studentIds, withCombo,
    liveExams, upcomingExams, awaiting, examDaily, practiceDaily, subjectAverages, recentActivity, activeWeek,
  ] = await Promise.all([
    User.countDocuments({ role: ROLES.STUDENT, status: 'active' }),
    User.countDocuments({ status: 'suspended' }),
    User.countDocuments({ role: ROLES.STAFF }),
    Class.countDocuments(),
    Question.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    User.find({ role: ROLES.STUDENT }).distinct('_id'),
    StudentSubjectCombination.countDocuments(),
    Exam.find({ status: 'published', startAt: { $lte: now }, endAt: { $gt: now } }).select('title startAt endAt').sort({ endAt: 1 }).lean(),
    Exam.find({ status: 'published', startAt: { $gt: now } }).select('title startAt endAt').sort({ startAt: 1 }).limit(5).lean(),
    Exam.find({ status: 'published', endAt: { $lte: now }, released: false, $or: [{ releaseMode: 'manual' }, { autoReleasedAt: { $exists: true } }] })
      .select('title endAt releasedClasses').sort({ endAt: -1 }).limit(10).lean(),
    ExamAttempt.aggregate([
      { $match: { status: 'submitted', submittedAt: { $gte: since } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$submittedAt', timezone: 'Africa/Lagos' } }, count: { $sum: 1 } } },
    ]),
    PracticeAttempt.aggregate([
      { $match: { createdAt: { $gte: since } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'Africa/Lagos' } }, count: { $sum: 1 } } },
    ]),
    ExamAttempt.aggregate([
      { $match: { status: 'submitted', submittedAt: { $gte: new Date(now.getTime() - 120 * DAY) } } },
      { $unwind: '$subjectScores' },
      { $group: { _id: '$subjectScores.subject', average: { $avg: '$subjectScores.score' }, candidates: { $sum: 1 } } },
    ]),
    AuditLog.find().sort({ createdAt: -1 }).limit(8).lean(),
    User.countDocuments({ role: ROLES.STUDENT, lastLoginAt: { $gte: new Date(now.getTime() - 7 * DAY) } }),
  ]);

  const liveCounts = await ExamAttempt.aggregate([
    { $match: { exam: { $in: liveExams.map((e) => e._id) } } },
    { $group: { _id: { exam: '$exam', status: '$status' }, count: { $sum: 1 } } },
  ]);
  const subjectNames = new Map((await Subject.find().select('name').lean()).map((s) => [String(s._id), s.name]));
  const qs = { pending: 0, approved: 0, rejected: 0 };
  questionStatus.forEach((r) => { qs[r._id] = r.count; });

  const days = [];
  for (let i = 0; i < 14; i += 1) {
    const d = new Date(since.getTime() + i * DAY);
    const key = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(d);
    days.push({
      date: key,
      exams: examDaily.find((x) => x._id === key)?.count || 0,
      practice: practiceDaily.find((x) => x._id === key)?.count || 0,
    });
  }

  res.json({
    counts: {
      students,
      suspended,
      staff,
      classes,
      questions: qs,
      studentsWithoutSubjects: Math.max(0, studentIds.length - withCombo),
      activeStudentsThisWeek: activeWeek,
    },
    liveExams: liveExams.map((e) => {
      const c = (status) => liveCounts.find((x) => String(x._id.exam) === String(e._id) && x._id.status === status)?.count || 0;
      return { ...e, writing: c('in_progress'), submitted: c('submitted') };
    }),
    upcomingExams,
    awaitingRelease: awaiting,
    activity: days,
    subjectAverages: subjectAverages
      .map((s) => ({ subject: subjectNames.get(String(s._id)) || 'Subject', average: Math.round(s.average), candidates: s.candidates }))
      .sort((a, b) => a.subject.localeCompare(b.subject)),
    recentActivity,
  });
});

/* ----------------------------- Staff ----------------------------- */

exports.staffOverview = asyncHandler(async (req, res) => {
  const staff = req.user;
  const classIds = (staff.staffClasses || []).map(String);
  const subjectIds = (staff.staffSubjects || []).map(String);
  const releasedOnly = !staff.permissions?.viewUnreleasedResults;

  const [questionStatus, rejected, classes, exams] = await Promise.all([
    Question.aggregate([{ $match: { createdBy: staff._id } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    Question.find({ createdBy: staff._id, status: 'rejected' }).sort({ updatedAt: -1 }).limit(5).select('text rejectionReason updatedAt').populate('subject', 'name').lean(),
    Class.find({ _id: { $in: classIds } }).select('name').sort({ name: 1 }).lean(),
    Exam.find({ status: 'published', 'targets.classes': { $in: classIds }, endAt: { $lte: new Date() } }).sort({ endAt: -1 }).limit(10).select('title endAt released releasedClasses targets subjects.subject subjects.questionCount status startAt').lean(),
  ]);
  const studentCounts = await User.aggregate([
    { $match: { role: ROLES.STUDENT, class: { $in: classes.map((c) => c._id) } } },
    { $group: { _id: '$class', count: { $sum: 1 } } },
  ]);
  const qs = { pending: 0, approved: 0, rejected: 0 };
  questionStatus.forEach((r) => { qs[r._id] = r.count; });

  // Class averages per subject for recent exams (released results only unless permitted)
  const subjectNames = new Map((await Subject.find().select('name').lean()).map((s) => [String(s._id), s.name]));
  const performance = [];
  for (const exam of exams) {
    const visibleClasses = classes.filter((c) => !releasedOnly || isReleasedFor(exam, c._id)).map((c) => c._id);
    if (!visibleClasses.length) {
      performance.push({ examId: exam._id, title: exam.title, endAt: exam.endAt, released: false, rows: [] });
      continue;
    }
    // eslint-disable-next-line no-await-in-loop
    const rows = await ExamAttempt.aggregate([
      { $match: { exam: exam._id, status: 'submitted', class: { $in: visibleClasses } } },
      { $unwind: '$subjectScores' },
      ...(subjectIds.length ? [{ $match: { 'subjectScores.subject': { $in: subjectIds.map((id) => new mongoose.Types.ObjectId(id)) } } }] : []),
      { $group: { _id: { class: '$class', subject: '$subjectScores.subject' }, average: { $avg: '$subjectScores.score' }, candidates: { $sum: 1 } } },
    ]);
    performance.push({
      examId: exam._id,
      title: exam.title,
      endAt: exam.endAt,
      phase: examPhase(exam),
      released: true,
      rows: rows.map((r) => ({
        className: classes.find((c) => String(c._id) === idOf(r._id.class))?.name || '',
        subject: subjectNames.get(String(r._id.subject)) || '',
        average: Math.round(r.average),
        candidates: r.candidates,
      })).sort((a, b) => a.className.localeCompare(b.className) || a.subject.localeCompare(b.subject)),
    });
  }

  res.json({
    questions: qs,
    rejected,
    classes: classes.map((c) => ({ ...c, studentCount: studentCounts.find((s) => String(s._id) === String(c._id))?.count || 0 })),
    subjects: subjectIds.map((id) => ({ _id: id, name: subjectNames.get(id) })),
    performance,
    releasedOnly,
  });
});
