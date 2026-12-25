const Exam = require('../models/Exam');
const ExamAttempt = require('../models/ExamAttempt');
const ApiError = require('../utils/ApiError');
const { notifyUsers } = require('./notifyService');
const { audit } = require('./auditService');
const { formatDateTime, idOf } = require('../utils/time');

function isReleasedFor(exam, classId) {
  if (exam.released) return true;
  if (!classId) return false;
  return (exam.releasedClasses || []).some((c) => idOf(c) === idOf(classId));
}

/** What a student sees about their result before and after release. */
function releaseInfo(exam, classId) {
  if (isReleasedFor(exam, classId)) {
    return { released: true, releaseAt: exam.releasedAt || null, message: 'Your result has been released.' };
  }
  if (exam.releaseMode === 'auto' && exam.releaseAt && !exam.autoReleasedAt) {
    return {
      released: false,
      releaseAt: exam.releaseAt,
      message: `Results will be available on ${formatDateTime(exam.releaseAt)}.`,
    };
  }
  return {
    released: false,
    releaseAt: null,
    message: 'Your result is awaiting release by the school. You will get a notification when it is ready.',
  };
}

/** Ranks a list highest score first; equal scores share a position (1, 2, 2, 4). Calls set(attempt, position). */
function rankByScore(list, set) {
  const sorted = [...list].sort((a, b) => b.score - a.score);
  let rank = 0;
  let prev = null;
  sorted.forEach((a, i) => {
    if (a.score !== prev) {
      rank = i + 1;
      prev = a.score;
    }
    set(a, rank);
  });
}

/**
 * Positions from a list of submitted attempts ({ _id, class, score }), highest score first; ties share a position.
 * position / outOf: among everyone who sat the exam. classPosition / classOutOf: within the student's class.
 * @returns {Map<string, {position: number, outOf: number, classPosition: number, classOutOf: number}>}
 */
function positionsOf(attempts) {
  const positions = new Map();
  rankByScore(attempts, (a, rank) => positions.set(String(a._id), { position: rank, outOf: attempts.length }));
  const groups = new Map();
  attempts.forEach((a) => {
    const key = a.class ? String(a.class) : 'none';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(a);
  });
  groups.forEach((list) => {
    rankByScore(list, (a, rank) => Object.assign(positions.get(String(a._id)), { classPosition: rank, classOutOf: list.length }));
  });
  return positions;
}

/** Exam and class positions for every submitted attempt of one exam. */
async function computePositions(examId) {
  const attempts = await ExamAttempt.find({ exam: examId, status: 'submitted' }).select('class score').lean();
  return positionsOf(attempts);
}

/** computePositions for several exams with one query: Map examId -> positions. */
async function computePositionsMany(examIds) {
  const out = new Map(examIds.map((id) => [String(id), new Map()]));
  if (!examIds.length) return out;
  const attempts = await ExamAttempt.find({ exam: { $in: examIds }, status: 'submitted' }).select('exam class score').lean();
  const byExam = new Map();
  attempts.forEach((a) => {
    const key = String(a.exam);
    if (!byExam.has(key)) byExam.set(key, []);
    byExam.get(key).push(a);
  });
  byExam.forEach((list, key) => out.set(key, positionsOf(list)));
  return out;
}

async function notifyReleased(exam, classId) {
  const filter = { exam: exam._id, status: 'submitted' };
  if (classId) filter.class = classId;
  const attempts = await ExamAttempt.find(filter).select('student').lean();
  await notifyUsers(
    attempts.map((a) => a.student),
    {
      type: 'result',
      title: `Result released: ${exam.title}`,
      message: `Your result for "${exam.title}" is now available. Open Results to see your scores.`,
      link: '/student/results',
    },
    { email: true }
  );
  return attempts.length;
}

/**
 * Releases results for the whole exam, or for one class.
 * Uses atomic updates so the scheduled job and an admin click cannot notify twice.
 */
async function releaseResults(examId, { classId, req, auto = false } = {}) {
  const now = new Date();
  let exam;
  if (classId) {
    exam = await Exam.findOneAndUpdate(
      { _id: examId, released: false, releasedClasses: { $ne: classId } },
      { $addToSet: { releasedClasses: classId } },
      { new: true }
    );
  } else {
    const set = { released: true, releasedAt: now };
    if (auto) set.autoReleasedAt = now;
    exam = await Exam.findOneAndUpdate({ _id: examId, released: false }, { $set: set }, { new: true });
  }
  if (!exam) return { changed: false, notified: 0 };

  const notified = await notifyReleased(exam, classId);
  await audit(req, {
    action: 'exam.release',
    entity: 'Exam',
    entityId: exam._id,
    summary: `${auto ? 'Automatically released' : 'Released'} results for "${exam.title}"${classId ? ' (one class)' : ''}`,
    meta: { classId: classId ? String(classId) : undefined, auto },
  });
  return { changed: true, notified, exam };
}

async function unreleaseResults(examId, { classId, req } = {}) {
  const exam = await Exam.findById(examId);
  if (!exam) throw ApiError.notFound('Exam not found.');

  if (classId) {
    if (exam.released) {
      // Convert the whole-exam release into per-class releases without this class
      const classes = await ExamAttempt.distinct('class', { exam: exam._id, status: 'submitted' });
      exam.released = false;
      exam.releasedClasses = classes.filter((c) => c && idOf(c) !== idOf(classId));
    } else {
      exam.releasedClasses = (exam.releasedClasses || []).filter((c) => idOf(c) !== idOf(classId));
    }
  } else {
    exam.released = false;
    exam.releasedAt = undefined;
    exam.releasedClasses = [];
  }
  // Once an admin takes results back, the scheduled job must not release them again
  if (exam.releaseMode === 'auto' && !exam.autoReleasedAt) exam.autoReleasedAt = new Date();
  await exam.save();

  await audit(req, {
    action: 'exam.unrelease',
    entity: 'Exam',
    entityId: exam._id,
    summary: `Withdrew results for "${exam.title}"${classId ? ' (one class)' : ''}`,
    meta: { classId: classId ? String(classId) : undefined },
  });
  return exam;
}

module.exports = { isReleasedFor, releaseInfo, computePositions, computePositionsMany, releaseResults, unreleaseResults };
