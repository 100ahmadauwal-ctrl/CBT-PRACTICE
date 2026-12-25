const Exam = require('../models/Exam');
const ExamAttempt = require('../models/ExamAttempt');
const ProctorCapture = require('../models/ProctorCapture');
const Subject = require('../models/Subject');
const User = require('../models/User');
const Class = require('../models/Class');
const Topic = require('../models/Topic');
const Question = require('../models/Question');
const QuestionBank = require('../models/QuestionBank');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { getPagination, pageResult, searchRegex } = require('../utils/pagination');
const { audit } = require('../services/auditService');
const { notifyUsers } = require('../services/notifyService');
const { getSettings } = require('../services/settingsService');
const { examPhase, applyJambCounts, prepareQuestionSets, submitAttempt, toPlainAnswers, EXAM_POOL } = require('../services/examService');
const { isReleasedFor, computePositions, releaseResults, unreleaseResults } = require('../services/resultService');
const { subjectMap, classRef } = require('../services/refData');
const { resultsWorkbook, resultsPdf, resultSlipPdf } = require('../services/exportService');
const { buildRemarks } = require('../services/remarkService');
const { ROLES, START_GRACE_MS } = require('../utils/constants');
const { idOf, formatDateTime } = require('../utils/time');

const EXAM_POPULATE = [
  { path: 'subjects.subject', select: 'name code isCompulsory' },
  { path: 'subjects.bank', select: 'name' },
  { path: 'subjects.topics', select: 'name' },
  { path: 'targets.classes', select: 'name' },
  { path: 'targets.students', select: 'name regNumber' },
  { path: 'releasedClasses', select: 'name' },
  { path: 'createdBy', select: 'name' },
];

function phaseFilter(phase, now = new Date()) {
  switch (phase) {
    case 'draft': return { status: 'draft' };
    case 'upcoming': return { status: 'published', startAt: { $gt: now } };
    case 'live': return { status: 'published', startAt: { $lte: now }, endAt: { $gt: now } };
    case 'ended': return { status: 'published', endAt: { $lte: now } };
    default: return {};
  }
}

function resultStatus(exam) {
  if (exam.status === 'draft') return 'Not published';
  if (exam.released) return 'Released';
  if (exam.releasedClasses?.length) return 'Partly released';
  if (exam.releaseMode === 'auto' && exam.releaseAt && !exam.autoReleasedAt) return `Releases ${formatDateTime(exam.releaseAt)}`;
  return 'Awaiting release';
}

function decorate(exam, extra = {}) {
  return {
    ...exam,
    phase: examPhase(exam),
    resultStatus: resultStatus(exam),
    totalQuestions: exam.subjects.reduce((s, x) => s + (x.questionCount || 0), 0),
    ...extra,
  };
}

function eligibleFilter(exam) {
  return {
    role: ROLES.STUDENT,
    $or: [{ class: { $in: exam.targets.classes.map(idOf) } }, { _id: { $in: exam.targets.students.map(idOf) } }],
  };
}

async function loadExam(id) {
  const exam = await Exam.findById(id);
  if (!exam) throw ApiError.notFound('This exam was not found. It may have been deleted.');
  return exam;
}

/** Staff only see exams written by their classes. */
function staffExamFilter(user) {
  return { status: 'published', 'targets.classes': { $in: user.staffClasses || [] } };
}

async function assertSubjectsExist(subjects) {
  const ids = subjects.map((s) => s.subject);
  const banks = [...new Set(subjects.map((s) => s.bank).filter(Boolean).map(String))];
  const topicIds = subjects.flatMap((s) => s.topics || []);
  const [count, bankCount, topics] = await Promise.all([
    Subject.countDocuments({ _id: { $in: ids } }),
    banks.length ? QuestionBank.countDocuments({ _id: { $in: banks } }) : 0,
    topicIds.length ? Topic.find({ _id: { $in: topicIds } }).select('subject').lean() : [],
  ]);
  if (count !== ids.length) throw ApiError.badRequest('One of the chosen subjects does not exist.');
  if (bankCount !== banks.length) throw ApiError.badRequest('One of the chosen exam banks no longer exists. Choose the banks again.');
  const topicSubject = new Map(topics.map((t) => [String(t._id), String(t.subject)]));
  subjects.forEach((s) => {
    s.topics = [...new Set((s.topics || []).map(String))];
    if (s.topics.some((t) => topicSubject.get(t) !== String(s.subject))) {
      throw ApiError.badRequest('A chosen topic does not belong to its subject, or was deleted. Choose the topics again.');
    }
  });
}

/**
 * Students can start an exam only from its opening time. Publishing an exam whose opening time
 * has already passed would let them start at once, so the opening time must be now or later.
 */
function assertOpensLater(exam, now = new Date()) {
  if (new Date(exam.startAt).getTime() < now.getTime() - START_GRACE_MS) {
    throw ApiError.badRequest(
      `The opening time (${formatDateTime(exam.startAt)}) has already passed, so students could start straight away. Choose the time the exam should really start.`,
      { code: 'START_IN_PAST', details: [{ path: 'startAt', message: 'This time has already passed. Choose when students may start.' }] }
    );
  }
}

async function notifyNewExam(exam) {
  const students = await User.find({ ...eligibleFilter(exam), status: 'active' }).select('_id').lean();
  await notifyUsers(students.map((s) => s._id), {
    type: 'exam',
    title: `New exam: ${exam.title}`,
    message: `Opens ${formatDateTime(exam.startAt)} and closes ${formatDateTime(exam.endAt)}. Duration: ${exam.durationMinutes} minutes.`,
    link: `/student/exams/${exam._id}`,
  });
}

exports.list = asyncHandler(async (req, res) => {
  const filter = { ...phaseFilter(req.query.phase) };
  if (req.user.role === ROLES.STAFF) Object.assign(filter, staffExamFilter(req.user), req.query.phase === 'draft' ? { _id: null } : {});
  const rx = searchRegex(req.query.q);
  if (rx) filter.title = rx;
  const p = getPagination(req.query);
  const [items, total] = await Promise.all([
    Exam.find(filter).sort({ startAt: -1 }).skip(p.skip).limit(p.limit)
      .select('-subjects.questions')
      .populate('subjects.subject', 'name code')
      .populate('targets.classes', 'name')
      .lean(),
    Exam.countDocuments(filter),
  ]);
  const counts = await ExamAttempt.aggregate([
    { $match: { exam: { $in: items.map((e) => e._id) } } },
    { $group: { _id: { exam: '$exam', status: '$status' }, count: { $sum: 1 } } },
  ]);
  const byExam = {};
  counts.forEach((c) => {
    const k = String(c._id.exam);
    byExam[k] = byExam[k] || { submitted: 0, in_progress: 0 };
    byExam[k][c._id.status] = c.count;
  });
  res.json(pageResult(items.map((e) => decorate(e, { attempts: byExam[String(e._id)] || { submitted: 0, in_progress: 0 } })), total, p));
});

/**
 * Approved exam questions available for random drawing, counted by subject, bank and topic,
 * so the exam wizard can show what each choice of bank and topics gives.
 */
exports.questionPool = asyncHandler(async (req, res) => {
  const [rows, banks] = await Promise.all([
    Question.aggregate([
      { $match: EXAM_POOL },
      { $group: { _id: { subject: '$subject', bank: '$bank', topic: '$topic' }, count: { $sum: 1 } } },
    ]),
    QuestionBank.find().sort({ name: 1 }).select('name').lean(),
  ]);
  res.json({
    banks,
    rows: rows.map((r) => ({
      subject: String(r._id.subject),
      bank: r._id.bank ? String(r._id.bank) : null,
      topic: r._id.topic ? String(r._id.topic) : null,
      count: r.count,
    })),
  });
});

exports.get = asyncHandler(async (req, res) => {
  // The access code is shown to the admin and the staff who supervise the exam, never to students
  let q = Exam.findById(req.params.id).select('+accessCode');
  EXAM_POPULATE.forEach((pp) => { q = q.populate(pp); });
  const exam = await q.lean();
  if (!exam) throw ApiError.notFound('This exam was not found.');
  if (req.user.role === ROLES.STAFF) {
    const mine = (req.user.staffClasses || []).map(String);
    if (exam.status !== 'published' || !exam.targets.classes.some((c) => mine.includes(idOf(c)))) throw ApiError.notFound('This exam was not found.');
    exam.subjects.forEach((s) => { delete s.questions; });
  }
  const [attemptCount, eligible] = await Promise.all([
    ExamAttempt.countDocuments({ exam: exam._id }),
    User.countDocuments(eligibleFilter(exam)),
  ]);
  res.json(decorate(exam, { attemptCount, eligibleCount: eligible }));
});

exports.create = asyncHandler(async (req, res) => {
  const { publish, ...data } = req.body;
  await assertSubjectsExist(data.subjects);
  if (data.questionSource === 'random') data.subjects.forEach((s) => { s.questions = []; });

  const exam = new Exam({ ...data, createdBy: req.user._id, status: 'draft' });
  exam.computeReleaseAt();
  await applyJambCounts(exam);
  if (publish) {
    if (exam.endAt <= new Date()) throw ApiError.badRequest('The end time is already in the past. Choose a later end time.');
    assertOpensLater(exam);
    await prepareQuestionSets(exam);
    exam.status = 'published';
  }
  await exam.save();
  await audit(req, { action: 'exam.create', entity: 'Exam', entityId: exam._id, summary: `Created exam "${exam.title}"${publish ? ' and published it' : ' as a draft'}` });
  if (publish) await notifyNewExam(exam);
  res.status(201).json(decorate(exam.toObject()));
});

exports.update = asyncHandler(async (req, res) => {
  const exam = await loadExam(req.params.id);
  const { publish, ...data } = req.body;
  const attempts = await ExamAttempt.countDocuments({ exam: exam._id });
  let limited = false;

  if (attempts > 0) {
    // Students have already started: only safe changes are allowed
    limited = true;
    if (data.endAt <= new Date() && data.endAt.getTime() !== exam.endAt.getTime()) {
      throw ApiError.badRequest('The new end time is already in the past.');
    }
    if (data.endAt < exam.startAt) throw ApiError.badRequest('The end time must be after the start time.');
    Object.assign(exam, {
      title: data.title,
      instructions: data.instructions,
      endAt: data.endAt,
      releaseMode: data.releaseMode,
      releaseDelayMinutes: data.releaseDelayMinutes,
      allowReview: data.allowReview,
      // Malpractice rules can still be tightened or relaxed while students write
      maxViolations: data.maxViolations,
      requireFullscreen: data.requireFullscreen,
      requireCamera: data.requireCamera,
      monitorNoise: data.monitorNoise,
      accessCode: data.accessCode,
    });
  } else {
    await assertSubjectsExist(data.subjects);
    if (data.questionSource === 'random') data.subjects.forEach((s) => { s.questions = []; });
    const wasDraft = exam.status === 'draft';
    const oldStart = exam.startAt.getTime();
    Object.assign(exam, data);
    await applyJambCounts(exam);
    if (publish || exam.status === 'published') {
      if (exam.endAt <= new Date()) throw ApiError.badRequest('The end time is already in the past. Choose a later end time.');
      if (wasDraft || exam.startAt.getTime() !== oldStart) assertOpensLater(exam);
      await prepareQuestionSets(exam);
      exam.status = 'published';
    }
  }
  if (!exam.autoReleasedAt) exam.computeReleaseAt();
  await exam.save();
  await audit(req, { action: 'exam.update', entity: 'Exam', entityId: exam._id, summary: `Edited exam "${exam.title}"` });
  res.json(decorate(exam.toObject(), { limited }));
});

exports.publish = asyncHandler(async (req, res) => {
  const exam = await loadExam(req.params.id);
  if (exam.status === 'published') throw ApiError.badRequest('This exam is already published.');
  if (exam.endAt <= new Date()) throw ApiError.badRequest('The end time is already in the past. Edit the schedule first.');
  assertOpensLater(exam);
  await prepareQuestionSets(exam);
  exam.status = 'published';
  exam.computeReleaseAt();
  await exam.save();
  await audit(req, { action: 'exam.publish', entity: 'Exam', entityId: exam._id, summary: `Published exam "${exam.title}"` });
  await notifyNewExam(exam);
  res.json(decorate(exam.toObject()));
});

exports.unpublish = asyncHandler(async (req, res) => {
  const exam = await loadExam(req.params.id);
  if (await ExamAttempt.exists({ exam: exam._id })) {
    throw ApiError.conflict('Students have already started this exam, so it cannot go back to draft. You can close it instead.');
  }
  exam.status = 'draft';
  await exam.save();
  await audit(req, { action: 'exam.unpublish', entity: 'Exam', entityId: exam._id, summary: `Moved exam "${exam.title}" back to draft` });
  res.json(decorate(exam.toObject()));
});

exports.remove = asyncHandler(async (req, res) => {
  const exam = await loadExam(req.params.id);
  if (await ExamAttempt.exists({ exam: exam._id })) {
    throw ApiError.conflict('Students have written this exam, so it cannot be deleted. Their results would be lost.');
  }
  await exam.deleteOne();
  await audit(req, { action: 'exam.delete', entity: 'Exam', entityId: exam._id, summary: `Deleted exam "${exam.title}"` });
  res.status(204).end();
});

exports.close = asyncHandler(async (req, res) => {
  const exam = await loadExam(req.params.id);
  if (examPhase(exam) !== 'live') throw ApiError.badRequest('Only a live exam can be closed.');
  const now = new Date();
  exam.endAt = now;
  exam.closedAt = now;
  if (!exam.autoReleasedAt) exam.computeReleaseAt();
  await exam.save();

  const open = await ExamAttempt.find({ exam: exam._id, status: 'in_progress' }).select('_id').lean();
  for (const a of open) {
    // eslint-disable-next-line no-await-in-loop
    await submitAttempt(a._id, { type: 'admin', now });
  }
  await audit(req, { action: 'exam.close', entity: 'Exam', entityId: exam._id, summary: `Closed exam "${exam.title}" early; ${open.length} script(s) submitted automatically` });
  res.json({ ...decorate(exam.toObject()), autoSubmitted: open.length });
});

/**
 * Turns the camera and the noise recording on or off for the whole exam, at any time. Students
 * already writing follow the change within seconds.
 */
exports.supervision = asyncHandler(async (req, res) => {
  const exam = await Exam.findById(req.params.id);
  if (!exam) throw ApiError.notFound('This exam was not found.');
  const changes = [];
  ['requireCamera', 'monitorNoise'].forEach((key) => {
    if (typeof req.body[key] === 'boolean' && req.body[key] !== (exam[key] ?? true)) {
      exam[key] = req.body[key];
      changes.push(`${key === 'requireCamera' ? 'camera' : 'noise recording'} ${req.body[key] ? 'on' : 'off'}`);
    }
  });
  if (changes.length) {
    await exam.save();
    await audit(req, { action: 'exam.supervision', entity: 'Exam', entityId: exam._id, summary: `Turned the ${changes.join(' and the ')} for "${exam.title}"` });
  }
  res.json({ requireCamera: exam.requireCamera ?? true, monitorNoise: exam.monitorNoise ?? true });
});

/** Turns the camera or the noise recording off (or back on) for one student of the exam. */
exports.attemptSupervision = asyncHandler(async (req, res) => {
  const exam = await Exam.findById(req.params.id).select('title').lean();
  if (!exam) throw ApiError.notFound('This exam was not found.');
  const attempt = await ExamAttempt.findOne({ _id: req.params.attemptId, exam: exam._id }).populate('student', 'name regNumber');
  if (!attempt) throw ApiError.notFound('This student has not started the exam.');
  const changes = [];
  [['camera', 'camera'], ['microphone', 'noise recording']].forEach(([key, label]) => {
    if (typeof req.body[key] !== 'boolean') return;
    const off = !req.body[key];
    if (Boolean(attempt.supervisionOff?.[key]) === off) return;
    attempt.set(`supervisionOff.${key}`, off);
    changes.push(`${label} ${off ? 'off' : 'on'}`);
  });
  if (changes.length) {
    attempt.events.push({ type: 'supervision', at: new Date(), detail: `The administrator turned the ${changes.join(' and the ')}` });
    if (attempt.events.length > 200) attempt.events.splice(0, attempt.events.length - 200);
    await attempt.save();
    await audit(req, {
      action: 'exam.supervision',
      entity: 'ExamAttempt',
      entityId: attempt._id,
      summary: `Turned the ${changes.join(' and the ')} for ${attempt.student?.name || 'a student'} in "${exam.title}"`,
    });
  }
  res.json({ cameraOff: Boolean(attempt.supervisionOff?.camera), microphoneOff: Boolean(attempt.supervisionOff?.microphone) });
});

exports.monitor = asyncHandler(async (req, res) => {
  const exam = await loadExam(req.params.id);
  const now = Date.now();
  const [students, attempts] = await Promise.all([
    User.find(eligibleFilter(exam)).select('name regNumber class status').populate('class', 'name').lean(),
    ExamAttempt.find({ exam: exam._id })
      .select('student status startedAt lastSavedAt submittedAt expiresAt violationCount deviceChanges flagCount supervisionOff answers questionOrder.question submitType score events')
      .populate('student', 'name regNumber class')
      .lean(),
  ]);
  const classNames = new Map((await Class.find().select('name').lean()).map((c) => [String(c._id), c.name]));
  // Newest camera photo of every candidate, for the live camera view
  const photos = await ProctorCapture.aggregate([
    { $match: { exam: exam._id, kind: 'photo' } },
    { $sort: { at: -1 } },
    { $group: { _id: '$attempt', id: { $first: '$_id' }, at: { $first: '$at' } } },
  ]);
  const lastPhoto = new Map(photos.map((p) => [String(p._id), p]));
  const byStudent = new Map(attempts.map((a) => [idOf(a.student), a]));

  const rows = students.map((s) => ({ student: s, attempt: byStudent.get(String(s._id)) }));
  attempts.forEach((a) => {
    if (a.student && !students.some((s) => String(s._id) === idOf(a.student))) rows.push({ student: a.student, attempt: a });
  });

  let items = rows.map(({ student, attempt }) => {
    let status = 'not_started';
    if (attempt) status = attempt.status === 'submitted' ? 'submitted' : 'writing';
    return {
      studentId: student._id,
      name: student.name,
      regNumber: student.regNumber,
      className: student.class?.name || classNames.get(idOf(student.class)) || '',
      classId: idOf(student.class),
      status,
      attemptId: attempt?._id,
      startedAt: attempt?.startedAt,
      lastSavedAt: attempt?.lastSavedAt,
      submittedAt: attempt?.submittedAt,
      submitType: attempt?.submitType,
      answered: attempt ? Object.keys(toPlainAnswers(attempt.answers)).length : 0,
      totalQuestions: attempt ? attempt.questionOrder.length : 0,
      timeLeftSeconds: attempt && attempt.status === 'in_progress' ? Math.max(0, Math.round((new Date(attempt.expiresAt).getTime() - now) / 1000)) : null,
      violations: attempt?.violationCount || 0,
      deviceChanges: attempt?.deviceChanges || 0,
      flags: attempt?.flagCount || 0,
      lastPhotoId: attempt ? lastPhoto.get(String(attempt._id))?.id : undefined,
      lastPhotoAt: attempt ? lastPhoto.get(String(attempt._id))?.at : undefined,
      lastEvents: (attempt?.events || []).slice(-3),
      cameraOff: Boolean(attempt?.supervisionOff?.camera),
      microphoneOff: Boolean(attempt?.supervisionOff?.microphone),
    };
  });

  const summary = {
    eligible: items.length,
    notStarted: items.filter((i) => i.status === 'not_started').length,
    writing: items.filter((i) => i.status === 'writing').length,
    submitted: items.filter((i) => i.status === 'submitted').length,
    flaggedForViolations: items.filter((i) => i.violations > 0).length,
  };

  if (req.query.status) items = items.filter((i) => i.status === req.query.status);
  if (req.query.class) items = items.filter((i) => i.classId === String(req.query.class));
  const rx = searchRegex(req.query.q);
  if (rx) items = items.filter((i) => rx.test(i.name) || rx.test(i.regNumber));
  const order = { writing: 0, not_started: 1, submitted: 2 };
  items.sort((a, b) => order[a.status] - order[b.status] || a.name.localeCompare(b.name));

  const p = getPagination(req.query, { defaultLimit: 50, maxLimit: 200 });
  res.json({ ...pageResult(items.slice(p.skip, p.skip + p.limit), items.length, p), summary, phase: examPhase(exam), serverNow: new Date().toISOString() });
});

/* ----------------------------- Results ----------------------------- */

function resultScope(user) {
  if (user.role === ROLES.ADMIN) return { classIds: null, releasedOnly: false };
  return {
    classIds: (user.staffClasses || []).map(String),
    releasedOnly: !user.permissions?.viewUnreleasedResults,
  };
}

async function buildResultRows(exam, user, { classId, q } = {}) {
  const scope = resultScope(user);
  if (scope.classIds && !exam.targets.classes.some((c) => scope.classIds.includes(idOf(c)))) {
    throw ApiError.notFound('This exam was not found.');
  }
  const filter = { exam: exam._id, status: 'submitted' };
  let allowed = scope.classIds;
  if (scope.releasedOnly && !exam.released) {
    const released = (exam.releasedClasses || []).map(idOf);
    allowed = (allowed || released).filter((c) => released.includes(c));
  }
  if (classId) {
    if (allowed && !allowed.includes(String(classId))) {
      throw ApiError.forbidden(scope.releasedOnly ? 'Results for this class have not been released yet.' : 'This class is not assigned to you.');
    }
    filter.class = classId;
  } else if (allowed) {
    filter.class = { $in: allowed };
  }

  const [attempts, positions, subjects] = await Promise.all([
    ExamAttempt.find(filter).select('student class subjectScores score submittedAt submitType violationCount').populate('student', 'name regNumber').populate('class', 'name').lean(),
    computePositions(exam._id),
    Subject.find({ _id: { $in: exam.subjects.map((s) => idOf(s.subject)) } }).select('name code isCompulsory').sort({ isCompulsory: -1, name: 1 }).lean(),
  ]);

  let rows = attempts.map((a) => {
    const pos = positions.get(String(a._id)) || {};
    return {
      attemptId: a._id,
      studentId: a.student?._id,
      name: a.student?.name || 'Deleted student',
      regNumber: a.student?.regNumber || '',
      classId: idOf(a.class),
      className: a.class?.name || '',
      scores: Object.fromEntries(a.subjectScores.map((s) => [String(s.subject), s.score])),
      subjectScores: a.subjectScores,
      score: a.score,
      maxScore: a.subjectScores.length * 100,
      // Position among everyone who sat the exam, and within the student's class
      position: pos.position,
      outOf: pos.outOf,
      classPosition: pos.classPosition,
      classOutOf: pos.classOutOf,
      submittedAt: a.submittedAt,
      submitType: a.submitType,
      violations: a.violationCount,
      released: isReleasedFor(exam, a.class),
    };
  });
  const rx = searchRegex(q);
  if (rx) rows = rows.filter((r) => rx.test(r.name) || rx.test(r.regNumber));
  // Highest score first; equal scores share a position and are listed by name
  rows.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return { rows, subjects, scope };
}

function summarise(rows, subjects) {
  if (!rows.length) return { count: 0, average: 0, highest: 0, lowest: 0, subjects: [] };
  const scores = rows.map((r) => r.score);
  return {
    count: rows.length,
    average: Math.round(scores.reduce((a, b) => a + b, 0) / rows.length),
    highest: Math.max(...scores),
    lowest: Math.min(...scores),
    subjects: subjects.map((s) => {
      const vals = rows.map((r) => r.scores[String(s._id)]).filter((v) => typeof v === 'number');
      return { _id: s._id, name: s.name, average: vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null, candidates: vals.length };
    }),
  };
}

exports.results = asyncHandler(async (req, res) => {
  const exam = await loadExam(req.params.id);
  const { rows, subjects, scope } = await buildResultRows(exam, req.user, { classId: req.query.class, q: req.query.q });
  const p = getPagination(req.query, { defaultLimit: 50, maxLimit: 200 });
  const classes = await Class.find({ _id: { $in: scope.classIds || exam.targets.classes } }).select('name').sort({ name: 1 }).lean();
  res.json({
    ...pageResult(rows.slice(p.skip, p.skip + p.limit), rows.length, p),
    subjects,
    summary: summarise(rows, subjects),
    exam: {
      _id: exam._id,
      title: exam.title,
      phase: examPhase(exam),
      released: exam.released,
      releasedClasses: (exam.releasedClasses || []).map(idOf),
      releaseMode: exam.releaseMode,
      releaseAt: exam.releaseAt,
      resultStatus: resultStatus(exam),
      allowReview: exam.allowReview,
    },
    classes,
    canRelease: req.user.role === ROLES.ADMIN,
  });
});

exports.exportResults = asyncHandler(async (req, res) => {
  const exam = await loadExam(req.params.id);
  const { rows, subjects } = await buildResultRows(exam, req.user, { classId: req.query.class, q: req.query.q });
  const settings = await getSettings();
  const safeTitle = exam.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  await audit(req, { action: 'exam.export', entity: 'Exam', entityId: exam._id, summary: `Exported results for "${exam.title}" as ${req.query.format === 'pdf' ? 'PDF' : 'Excel'}` });
  if (req.query.format === 'pdf') {
    const className = req.query.class ? (await Class.findById(req.query.class).select('name').lean())?.name || '' : '';
    const pdf = await resultsPdf({ settings, exam, subjects, rows, className });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeTitle}-results.pdf"`);
    return res.send(pdf);
  }
  const buf = await resultsWorkbook({ schoolName: settings.schoolName, exam, subjects, rows });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${safeTitle}-results.xlsx"`);
  return res.send(Buffer.from(buf));
});

/** Grades, overall comment and weak topics for one submitted attempt (for the result slip). */
async function remarksForAttempt(attempt, subjectNames) {
  const answers = toPlainAnswers(attempt.answers);
  const questions = await Question.find({ _id: { $in: attempt.questionOrder.map((i) => i.question) } })
    .select('topic +correctAnswer')
    .lean();
  const byId = new Map(questions.map((q) => [String(q._id), q]));
  const topicIds = [...new Set(questions.map((q) => q.topic && String(q.topic)).filter(Boolean))];
  const topicNames = new Map((await Topic.find({ _id: { $in: topicIds } }).select('name').lean()).map((t) => [String(t._id), t.name]));

  const perTopic = new Map();
  let unanswered = 0;
  attempt.questionOrder.forEach((item) => {
    const qid = String(item.question);
    const chosen = answers[qid];
    if (!chosen) unanswered += 1;
    const q = byId.get(qid);
    const topicName = q?.topic && topicNames.get(String(q.topic));
    if (!topicName) return;
    const key = `${idOf(item.subject)}|${topicName}`;
    if (!perTopic.has(key)) perTopic.set(key, { subjectId: idOf(item.subject), name: topicName, correct: 0, total: 0 });
    const t = perTopic.get(key);
    t.total += 1;
    if (chosen && chosen === q.correctAnswer) t.correct += 1;
  });

  return buildRemarks({
    subjects: attempt.subjectScores.map((s) => ({ id: idOf(s.subject), name: subjectNames.get(String(s.subject)) || 'Subject', score: s.score, correct: s.correct, total: s.total })),
    topics: [...perTopic.values()],
    unanswered,
  });
}

/** Builds a result slip PDF for one attempt. Shared with the student controller. */
async function slipForAttempt(exam, attempt) {
  const [settings, positions, subjectTable, student, cls] = await Promise.all([
    getSettings(),
    computePositions(exam._id),
    subjectMap(attempt.subjectScores.map((s) => s.subject)),
    User.findById(attempt.student).select('name regNumber').lean(),
    classRef(attempt.class),
  ]);
  const names = new Map([...subjectTable].map(([id, s]) => [id, s.name]));
  const pos = positions.get(String(attempt._id)) || {};
  const remarks = await remarksForAttempt(attempt, names);
  return resultSlipPdf({
    remarks,
    settings,
    exam,
    student: student || { name: 'Deleted student', regNumber: '' },
    className: cls?.name || '',
    subjectRows: attempt.subjectScores.map((s) => ({ ...s, name: names.get(String(s.subject)) || 'Subject' })),
    total: attempt.score,
    maxTotal: attempt.subjectScores.length * 100,
    position: pos.position,
    outOf: pos.outOf,
    classPosition: pos.classPosition,
    classOutOf: pos.classOutOf,
    submittedAt: attempt.submittedAt,
  });
}
exports.slipForAttempt = slipForAttempt;
exports.remarksForAttempt = remarksForAttempt;

exports.resultSlip = asyncHandler(async (req, res) => {
  const exam = await loadExam(req.params.id);
  const attempt = await ExamAttempt.findOne({ _id: req.params.attemptId, exam: exam._id, status: 'submitted' }).lean();
  if (!attempt) throw ApiError.notFound('This result was not found.');
  const scope = resultScope(req.user);
  if (scope.classIds && !scope.classIds.includes(idOf(attempt.class))) throw ApiError.forbidden('This student is not in your classes.');
  if (scope.releasedOnly && !isReleasedFor(exam, attempt.class)) throw ApiError.forbidden('This result has not been released yet.');
  const pdf = await slipForAttempt(exam, attempt);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="result-slip-${attempt._id}.pdf"`);
  res.send(pdf);
});

exports.release = asyncHandler(async (req, res) => {
  const exam = await loadExam(req.params.id);
  if (exam.status !== 'published') throw ApiError.badRequest('Publish the exam before releasing results.');
  if (examPhase(exam) !== 'ended') {
    throw ApiError.badRequest('The exam is still open. Close it or wait until it ends before releasing results.');
  }
  const result = await releaseResults(exam._id, { classId: req.body.classId, req });
  res.json({
    changed: result.changed,
    notified: result.notified,
    message: result.changed ? `Results released. ${result.notified} student(s) have been notified.` : 'These results were already released.',
  });
});

exports.unrelease = asyncHandler(async (req, res) => {
  const exam = await unreleaseResults(req.params.id, { classId: req.body.classId, req });
  res.json({ message: 'Results have been hidden from students again.', released: exam.released, releasedClasses: exam.releasedClasses });
});

/** The full malpractice log of one candidate. */
exports.attemptEvents = asyncHandler(async (req, res) => {
  const attempt = await ExamAttempt.findOne({ _id: req.params.attemptId, exam: req.params.id })
    .select('student events violationCount deviceChanges flagCount ip userAgent startedAt submitType status')
    .populate('student', 'name regNumber')
    .lean();
  if (!attempt) throw ApiError.notFound('This attempt was not found.');
  res.json(attempt);
});

/** Camera photos and recordings of one candidate (without the files themselves). */
exports.attemptCaptures = asyncHandler(async (req, res) => {
  const items = await ProctorCapture.find({ exam: req.params.id, attempt: req.params.attemptId })
    .select('kind reason mime size at')
    .sort({ at: 1 })
    .limit(500)
    .lean();
  res.json({ items });
});

/** One photo or recording. */
exports.captureFile = asyncHandler(async (req, res) => {
  const capture = await ProctorCapture.findOne({ _id: req.params.captureId, exam: req.params.id }).select('+data mime').lean();
  if (!capture) throw ApiError.notFound('This photo or recording was not found. It may have been deleted after the retention period.');
  res.set({ 'Content-Type': capture.mime, 'Cache-Control': 'private, max-age=86400', 'Content-Disposition': 'inline' });
  res.send(Buffer.from(capture.data.buffer || capture.data));
});

/** Submits one candidate's script now, e.g. when the invigilator catches malpractice. */
exports.forceSubmit = asyncHandler(async (req, res) => {
  const attempt = await ExamAttempt.findOne({ _id: req.params.attemptId, exam: req.params.id }).populate('student', 'name regNumber');
  if (!attempt) throw ApiError.notFound('This attempt was not found.');
  if (attempt.status === 'submitted') throw ApiError.badRequest('This script has already been submitted.');
  const exam = await loadExam(req.params.id);
  await ExamAttempt.updateOne({ _id: attempt._id }, { $push: { events: { type: 'submitted_by_officer', at: new Date(), detail: req.user.name } } });
  const done = await submitAttempt(attempt._id, { type: 'admin' });
  await audit(req, {
    action: 'exam.attempt_submit',
    entity: 'Exam',
    entityId: exam._id,
    summary: `Submitted the script of ${attempt.student?.name || 'a student'} (${attempt.student?.regNumber || ''}) in "${exam.title}"`,
  });
  res.json({ submitted: true, score: done.score });
});

exports.resetAttempt = asyncHandler(async (req, res) => {
  const attempt = await ExamAttempt.findOne({ _id: req.params.attemptId, exam: req.params.id }).populate('student', 'name regNumber');
  if (!attempt) throw ApiError.notFound('This attempt was not found.');
  const exam = await loadExam(req.params.id);
  await attempt.deleteOne();
  await ProctorCapture.deleteMany({ attempt: attempt._id });
  await audit(req, {
    action: 'exam.attempt_reset',
    entity: 'Exam',
    entityId: exam._id,
    summary: `Allowed ${attempt.student?.name || 'a student'} (${attempt.student?.regNumber || ''}) to retake "${exam.title}"; previous score ${attempt.score}`,
  });
  res.status(204).end();
});
