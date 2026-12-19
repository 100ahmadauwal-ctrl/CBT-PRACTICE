const Exam = require('../models/Exam');
const ExamAttempt = require('../models/ExamAttempt');
const PracticeAttempt = require('../models/PracticeAttempt');
const { submitAttempt } = require('../services/examService');
const { releaseResults } = require('../services/resultService');
const { SAVE_GRACE_MS } = require('../utils/constants');

/** Submits exam scripts whose timer ran out while the student was offline or had closed the browser. */
async function autoSubmitExpiredAttempts(now = new Date()) {
  const expired = await ExamAttempt.find({ status: 'in_progress', expiresAt: { $lte: new Date(now.getTime() - SAVE_GRACE_MS) } })
    .select('_id')
    .limit(500)
    .lean();
  for (const a of expired) {
    // eslint-disable-next-line no-await-in-loop
    await submitAttempt(a._id, { type: 'auto', now });
  }
  return expired.length;
}

/** Marks mock exams and timed practice sessions that were abandoned after their time ran out. */
async function finishExpiredMocks(now = new Date()) {
  // Required lazily to avoid a circular import with the controller
  const { finishMock, finishPractice } = require('../controllers/practiceController');
  const expired = await PracticeAttempt.find({ status: 'in_progress', expiresAt: { $lte: new Date(now.getTime() - SAVE_GRACE_MS) } }).limit(200);
  for (const a of expired) {
    // eslint-disable-next-line no-await-in-loop
    await (a.mode === 'mock' ? finishMock(a) : finishPractice(a));
  }
  return expired.length;
}

/** Releases results for exams in automatic mode once their release time has passed. */
async function releaseDueResults(now = new Date()) {
  const due = await Exam.find({
    status: 'published',
    releaseMode: 'auto',
    released: false,
    autoReleasedAt: { $exists: false },
    releaseAt: { $lte: now },
    endAt: { $lte: now },
  })
    .select('_id')
    .lean();
  let released = 0;
  for (const exam of due) {
    // eslint-disable-next-line no-await-in-loop
    const r = await releaseResults(exam._id, { auto: true });
    if (r.changed) released += 1;
  }
  return released;
}

async function runExamJobs(now = new Date()) {
  const submitted = await autoSubmitExpiredAttempts(now);
  const mocks = await finishExpiredMocks(now);
  const released = await releaseDueResults(now);
  return { submitted, mocks, released };
}

module.exports = { autoSubmitExpiredAttempts, finishExpiredMocks, releaseDueResults, runExamJobs };
