const crypto = require('crypto');
const mongoose = require('mongoose');
const Question = require('../models/Question');
const Subject = require('../models/Subject');
const ExamAttempt = require('../models/ExamAttempt');
const ApiError = require('../utils/ApiError');
const { shuffle } = require('../utils/shuffle');
const { OPTION_KEYS, jambQuestionCount } = require('../utils/constants');
const { idOf } = require('../utils/time');
const { getQuestions, subjectMap } = require('./refData');

const toObjectId = (v) => new mongoose.Types.ObjectId(idOf(v));

function toPlainAnswers(answers) {
  if (!answers) return {};
  if (answers instanceof Map) return Object.fromEntries(answers);
  return { ...answers };
}

/** draft | upcoming | live | ended */
function examPhase(exam, now = new Date()) {
  if (exam.status === 'draft') return 'draft';
  if (now < new Date(exam.startAt)) return 'upcoming';
  if (now >= new Date(exam.endAt)) return 'ended';
  return 'live';
}

function isTargeted(exam, student) {
  const classes = (exam.targets?.classes || []).map(idOf);
  const students = (exam.targets?.students || []).map(idOf);
  return (student.class && classes.includes(idOf(student.class))) || students.includes(idOf(student._id));
}

/** The exam's subject entries that belong to the student's own combination. */
function subjectsForStudent(exam, studentSubjectIds) {
  const allowed = new Set(studentSubjectIds.map(String));
  return exam.subjects.filter((s) => allowed.has(idOf(s.subject)));
}

/**
 * Live exams draw only from exam questions (added by staff or the admin for exams).
 * The practice bank (examOnly false) is kept for practice and mock exams.
 */
const EXAM_POOL = { status: 'approved', examOnly: true };

/** Approved exam-question counts per subject id, e.g. { "<id>": 52 }. */
async function approvedCounts(subjectIds) {
  const match = { ...EXAM_POOL };
  if (subjectIds) match.subject = { $in: subjectIds.map(toObjectId) };
  const rows = await Question.aggregate([{ $match: match }, { $group: { _id: '$subject', count: { $sum: 1 } } }]);
  return Object.fromEntries(rows.map((r) => [String(r._id), r.count]));
}

/** Sets every subject to the JAMB question count: 60 for Use of English, 40 for the others. */
async function applyJambCounts(exam) {
  const subjects = await Subject.find({ _id: { $in: exam.subjects.map((s) => idOf(s.subject)) } }).select('name code isCompulsory').lean();
  const byId = new Map(subjects.map((s) => [String(s._id), s]));
  exam.subjects.forEach((cfg) => {
    cfg.questionCount = jambQuestionCount(byId.get(idOf(cfg.subject)));
  });
  return byId;
}

/**
 * Fixes each subject's question set before the exam goes live, in the JAMB format.
 * Manual: the picked questions must be approved exam questions of the subject, exactly 60 or 40 of them.
 * Random: draws 60 or 40 approved exam questions from the exam pool.
 */
async function prepareQuestionSets(exam) {
  const byId = await applyJambCounts(exam);
  const problems = [];

  for (const cfg of exam.subjects) {
    const sid = idOf(cfg.subject);
    const name = byId.get(sid)?.name || 'A subject';
    if (exam.questionSource === 'manual') {
      const valid = await Question.find({ _id: { $in: cfg.questions || [] }, subject: sid, ...EXAM_POOL }).select('_id').lean();
      const validSet = new Set(valid.map((v) => String(v._id)));
      cfg.questions = [...new Set((cfg.questions || []).map(idOf))].filter((q) => validSet.has(q));
      if (cfg.questions.length !== cfg.questionCount) {
        problems.push(`${name} needs exactly ${cfg.questionCount} approved exam questions, but ${cfg.questions.length} are picked.`);
      }
    } else {
      const sampled = await Question.aggregate([
        { $match: { subject: toObjectId(sid), ...EXAM_POOL } },
        { $sample: { size: cfg.questionCount } },
        { $project: { _id: 1 } },
      ]);
      const unique = [...new Map(sampled.map((d) => [String(d._id), d._id])).values()];
      if (unique.length < cfg.questionCount) {
        problems.push(`${name} has only ${unique.length} approved exam questions, but the exam needs ${cfg.questionCount}. Add more exam questions to the question bank first.`);
      }
      cfg.questions = unique;
    }
  }

  if (problems.length) {
    throw ApiError.badRequest(problems.join(' '), { code: 'NOT_ENOUGH_QUESTIONS', details: problems });
  }
  return exam;
}

/** Builds a per-student question order, shuffling questions and options when the exam asks for it. */
function buildQuestionOrder(exam, subjectCfgs) {
  const order = [];
  for (const cfg of subjectCfgs) {
    const ids = exam.shuffleQuestions ? shuffle(cfg.questions) : [...cfg.questions];
    for (const q of ids) {
      order.push({
        question: q,
        subject: idOf(cfg.subject),
        optionOrder: exam.shuffleOptions ? shuffle(OPTION_KEYS) : [...OPTION_KEYS],
      });
    }
  }
  return order;
}

const newSessionId = () => crypto.randomUUID();

/** Shapes questions for a student: no correct answers, no explanations. */
async function buildQuestionsForStudent(questionOrder) {
  // From the question cache: when a whole class starts together, the questions are read once
  const byId = await getQuestions(questionOrder.map((q) => q.question));
  return questionOrder.map((item) => {
    const q = byId.get(idOf(item.question));
    return {
      _id: idOf(item.question),
      subject: idOf(item.subject),
      text: q ? q.text : 'This question is no longer available. Move on to the next one.',
      image: q?.image?.url || null,
      options: (item.optionOrder?.length ? item.optionOrder : OPTION_KEYS).map((key) => ({ key, text: q?.options?.[key] ?? '' })),
    };
  });
}

async function orderedSubjects(questionOrder) {
  const seen = [];
  questionOrder.forEach((q) => {
    const id = idOf(q.subject);
    if (!seen.includes(id)) seen.push(id);
  });
  const byId = await subjectMap(seen);
  return seen
    .map((id) => byId.get(id))
    .filter(Boolean)
    .map((s) => ({ _id: s._id, name: s.name, code: s.code }));
}

async function buildAttemptPayload(attempt, exam, { sessionId } = {}) {
  const [questions, subjects] = await Promise.all([
    buildQuestionsForStudent(attempt.questionOrder),
    orderedSubjects(attempt.questionOrder),
  ]);
  return {
    attemptId: attempt._id,
    examId: exam._id,
    title: exam.title,
    sessionId,
    serverNow: new Date().toISOString(),
    startedAt: attempt.startedAt,
    expiresAt: attempt.expiresAt,
    durationMinutes: exam.durationMinutes,
    subjects,
    questions,
    answers: toPlainAnswers(attempt.answers),
    flagged: (attempt.flagged || []).map(String),
  };
}

/**
 * Turns a client answer patch into a Mongo update, ignoring question ids that are not part of this attempt.
 * @returns {{ $set: object, $unset: object, count: number }}
 */
function answerPatchUpdate(questionOrder, answers, prefix = 'answers') {
  const valid = new Set(questionOrder.map((q) => idOf(q.question)));
  const $set = {};
  const $unset = {};
  let count = 0;
  Object.entries(answers || {}).forEach(([qid, value]) => {
    if (!valid.has(qid)) return;
    if (value === null || value === '') {
      $unset[`${prefix}.${qid}`] = '';
      count += 1;
    } else if (OPTION_KEYS.includes(value)) {
      $set[`${prefix}.${qid}`] = value;
      count += 1;
    }
  });
  return { $set, $unset, count };
}

function validFlagged(questionOrder, flagged) {
  if (!Array.isArray(flagged)) return undefined;
  const valid = new Set(questionOrder.map((q) => idOf(q.question)));
  return [...new Set(flagged.map(String))].filter((id) => valid.has(id));
}

/**
 * Grades a list of { question, subject } items against an answers map, on the server only.
 * Each subject is scored out of 100 (JAMB style), the total is the sum (400 for four subjects).
 */
async function gradeItems(items, answers) {
  const questions = await getQuestions(items.map((i) => i.question));
  const correctById = new Map([...questions].map(([id, q]) => [id, q.correctAnswer]));
  const bySubject = new Map();
  const perQuestion = {};

  items.forEach((item) => {
    const sid = idOf(item.subject);
    if (!bySubject.has(sid)) bySubject.set(sid, { subject: item.subject, correct: 0, total: 0 });
    const entry = bySubject.get(sid);
    entry.total += 1;
    const qid = idOf(item.question);
    const isCorrect = Boolean(answers[qid]) && answers[qid] === correctById.get(qid);
    perQuestion[qid] = isCorrect;
    if (isCorrect) entry.correct += 1;
  });

  const subjectScores = [...bySubject.values()].map((s) => ({
    ...s,
    score: s.total ? Math.round((s.correct / s.total) * 100) : 0,
  }));
  return {
    subjectScores,
    score: subjectScores.reduce((sum, s) => sum + s.score, 0),
    correctCount: subjectScores.reduce((sum, s) => sum + s.correct, 0),
    perQuestion,
  };
}

/**
 * Grades and closes an attempt. Safe to call twice: only the first call changes anything.
 * Takes the attempt id, or the attempt itself when it was just read with its latest answers.
 */
async function submitAttempt(attemptOrId, { type = 'manual', now = new Date() } = {}) {
  const attempt = attemptOrId?.questionOrder ? attemptOrId : await ExamAttempt.findById(attemptOrId);
  if (!attempt) throw ApiError.notFound('This exam attempt was not found.');
  if (attempt.status === 'submitted') return attempt;

  const answers = toPlainAnswers(attempt.answers);
  const { score, subjectScores } = await gradeItems(attempt.questionOrder, answers);
  const timeLeftSeconds = Math.max(0, Math.round((attempt.expiresAt.getTime() - now.getTime()) / 1000));

  const updated = await ExamAttempt.findOneAndUpdate(
    { _id: attempt._id, status: 'in_progress' },
    { $set: { status: 'submitted', submittedAt: now, submitType: type, score, subjectScores, timeLeftSeconds } },
    { new: true }
  );
  return updated || ExamAttempt.findById(attempt._id);
}

module.exports = {
  toPlainAnswers,
  examPhase,
  isTargeted,
  subjectsForStudent,
  EXAM_POOL,
  approvedCounts,
  applyJambCounts,
  prepareQuestionSets,
  buildQuestionOrder,
  newSessionId,
  buildQuestionsForStudent,
  orderedSubjects,
  buildAttemptPayload,
  answerPatchUpdate,
  validFlagged,
  gradeItems,
  submitAttempt,
};
