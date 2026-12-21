const User = require('../models/User');
const Class = require('../models/Class');
const Subject = require('../models/Subject');
const Topic = require('../models/Topic');
const Question = require('../models/Question');
const Exam = require('../models/Exam');
const AuditLog = require('../models/AuditLog');
const StudentSubjectCombination = require('../models/StudentSubjectCombination');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { getPagination, pageResult, searchRegex } = require('../utils/pagination');
const { audit } = require('../services/auditService');
const { getStudentSubjectIds, normaliseCombination, setCombination } = require('../services/combinationService');
const { ROLES, jambQuestionCount } = require('../utils/constants');

/* ----------------------------- Classes ----------------------------- */

exports.listClasses = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.user.role === ROLES.STAFF) filter._id = { $in: req.user.staffClasses || [] };
  const rx = searchRegex(req.query.q);
  if (rx) filter.name = rx;
  const p = getPagination(req.query, { defaultLimit: 100, maxLimit: 200 });
  const [items, total] = await Promise.all([
    Class.find(filter).sort({ name: 1 }).skip(p.skip).limit(p.limit).lean(),
    Class.countDocuments(filter),
  ]);
  const counts = await User.aggregate([
    { $match: { role: ROLES.STUDENT, class: { $in: items.map((c) => c._id) } } },
    { $group: { _id: '$class', count: { $sum: 1 } } },
  ]);
  const byClass = new Map(counts.map((c) => [String(c._id), c.count]));
  res.json(pageResult(items.map((c) => ({ ...c, studentCount: byClass.get(String(c._id)) || 0 })), total, p));
});

exports.createClass = asyncHandler(async (req, res) => {
  const cls = await Class.create(req.body);
  await audit(req, { action: 'class.create', entity: 'Class', entityId: cls._id, summary: `Created class ${cls.name}` });
  res.status(201).json(cls);
});

exports.updateClass = asyncHandler(async (req, res) => {
  const cls = await Class.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true });
  if (!cls) throw ApiError.notFound('This class was not found.');
  await audit(req, { action: 'class.update', entity: 'Class', entityId: cls._id, summary: `Updated class ${cls.name}` });
  res.json(cls);
});

exports.deleteClass = asyncHandler(async (req, res) => {
  const cls = await Class.findById(req.params.id);
  if (!cls) throw ApiError.notFound('This class was not found.');
  const students = await User.countDocuments({ class: cls._id });
  if (students) throw ApiError.conflict(`Move the ${students} student(s) in ${cls.name} to another class before deleting it.`);
  await Promise.all([
    User.updateMany({ staffClasses: cls._id }, { $pull: { staffClasses: cls._id } }),
    Exam.updateMany({ 'targets.classes': cls._id }, { $pull: { 'targets.classes': cls._id } }),
  ]);
  await cls.deleteOne();
  await audit(req, { action: 'class.delete', entity: 'Class', entityId: cls._id, summary: `Deleted class ${cls.name}` });
  res.status(204).end();
});

/* ----------------------------- Subjects ----------------------------- */

exports.listSubjects = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.user.role === ROLES.STUDENT) {
    // Students only ever see their own combination
    filter._id = { $in: await getStudentSubjectIds(req.user._id) };
  } else if (req.query.active === 'true') {
    filter.active = true;
  }
  const subjects = await Subject.find(filter).sort({ isCompulsory: -1, name: 1 }).lean();

  if (req.user.role === ROLES.STUDENT) return res.json({ items: subjects, total: subjects.length, page: 1, pages: 1, limit: subjects.length });

  const ids = subjects.map((s) => s._id);
  const [questionCounts, topicCounts, studentCounts] = await Promise.all([
    Question.aggregate([
      { $match: { subject: { $in: ids } } },
      { $group: { _id: { subject: '$subject', status: '$status', exam: { $eq: ['$examOnly', true] } }, count: { $sum: 1 } } },
    ]),
    Topic.aggregate([{ $match: { subject: { $in: ids } } }, { $group: { _id: '$subject', count: { $sum: 1 } } }]),
    StudentSubjectCombination.aggregate([{ $unwind: '$subjects' }, { $match: { subjects: { $in: ids } } }, { $group: { _id: '$subjects', count: { $sum: 1 } } }]),
  ]);
  const qc = {};
  questionCounts.forEach((r) => {
    const k = String(r._id.subject);
    qc[k] = qc[k] || { approved: 0, pending: 0, rejected: 0, exam: 0, practice: 0 };
    qc[k][r._id.status] += r.count;
    // Approved questions split by pool: exam questions for live exams, the rest for practice
    if (r._id.status === 'approved') qc[k][r._id.exam ? 'exam' : 'practice'] += r.count;
  });
  const tc = new Map(topicCounts.map((r) => [String(r._id), r.count]));
  const sc = new Map(studentCounts.map((r) => [String(r._id), r.count]));
  const items = subjects.map((s) => ({
    ...s,
    questions: qc[String(s._id)] || { approved: 0, pending: 0, rejected: 0, exam: 0, practice: 0 },
    examQuestionCount: jambQuestionCount(s),
    topicCount: tc.get(String(s._id)) || 0,
    studentCount: sc.get(String(s._id)) || 0,
  }));
  return res.json({ items, total: items.length, page: 1, pages: 1, limit: items.length });
});

async function enforceSingleCompulsory(subject) {
  if (subject.isCompulsory) await Subject.updateMany({ _id: { $ne: subject._id } }, { $set: { isCompulsory: false } });
}

exports.createSubject = asyncHandler(async (req, res) => {
  const subject = await Subject.create(req.body);
  await enforceSingleCompulsory(subject);
  await audit(req, { action: 'subject.create', entity: 'Subject', entityId: subject._id, summary: `Created subject ${subject.name}` });
  res.status(201).json(subject);
});

exports.updateSubject = asyncHandler(async (req, res) => {
  const subject = await Subject.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true });
  if (!subject) throw ApiError.notFound('This subject was not found.');
  await enforceSingleCompulsory(subject);
  await audit(req, { action: 'subject.update', entity: 'Subject', entityId: subject._id, summary: `Updated subject ${subject.name}` });
  res.json(subject);
});

exports.deleteSubject = asyncHandler(async (req, res) => {
  const subject = await Subject.findById(req.params.id);
  if (!subject) throw ApiError.notFound('This subject was not found.');
  const [questions, students] = await Promise.all([
    Question.countDocuments({ subject: subject._id }),
    StudentSubjectCombination.countDocuments({ subjects: subject._id }),
  ]);
  if (questions || students) {
    throw ApiError.conflict(
      `${subject.name} has ${questions} question(s) and ${students} student(s). Mark it inactive instead of deleting it.`
    );
  }
  await Topic.deleteMany({ subject: subject._id });
  await subject.deleteOne();
  await audit(req, { action: 'subject.delete', entity: 'Subject', entityId: subject._id, summary: `Deleted subject ${subject.name}` });
  res.status(204).end();
});

/* ----------------------------- Topics ----------------------------- */

async function assertSubjectAccess(user, subjectId) {
  if (user.role === ROLES.STUDENT) {
    const mine = await getStudentSubjectIds(user._id);
    if (!mine.includes(String(subjectId))) throw ApiError.forbidden('This subject is not part of your subject combination.');
  }
  if (user.role === ROLES.STAFF && user.staffSubjects?.length) {
    if (!user.staffSubjects.map(String).includes(String(subjectId))) {
      throw ApiError.forbidden('You are not assigned to this subject.');
    }
  }
}

exports.listTopics = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.subject) {
    if (req.user.role === ROLES.STUDENT) await assertSubjectAccess(req.user, req.query.subject);
    filter.subject = req.query.subject;
  } else if (req.user.role === ROLES.STUDENT) {
    filter.subject = { $in: await getStudentSubjectIds(req.user._id) };
  }
  const topics = await Topic.find(filter).sort({ name: 1 }).populate('subject', 'name code').lean();
  // Students are never told how many questions the bank holds
  if (req.user.role === ROLES.STUDENT) return res.json({ items: topics, total: topics.length, page: 1, pages: 1, limit: topics.length });
  const counts = await Question.aggregate([
    { $match: { topic: { $in: topics.map((t) => t._id) }, status: 'approved' } },
    { $group: { _id: '$topic', count: { $sum: 1 } } },
  ]);
  const byTopic = new Map(counts.map((c) => [String(c._id), c.count]));
  const items = topics.map((t) => ({ ...t, questionCount: byTopic.get(String(t._id)) || 0 }));
  res.json({ items, total: items.length, page: 1, pages: 1, limit: items.length });
});

exports.createTopic = asyncHandler(async (req, res) => {
  await assertSubjectAccess(req.user, req.body.subject);
  if (!(await Subject.exists({ _id: req.body.subject }))) throw ApiError.badRequest('The chosen subject does not exist.');
  const topic = await Topic.create(req.body);
  await audit(req, { action: 'topic.create', entity: 'Topic', entityId: topic._id, summary: `Created topic ${topic.name}` });
  res.status(201).json(topic);
});

exports.updateTopic = asyncHandler(async (req, res) => {
  const topic = await Topic.findByIdAndUpdate(req.params.id, { name: req.body.name }, { new: true, runValidators: true });
  if (!topic) throw ApiError.notFound('This topic was not found.');
  await audit(req, { action: 'topic.update', entity: 'Topic', entityId: topic._id, summary: `Renamed topic to ${topic.name}` });
  res.json(topic);
});

exports.deleteTopic = asyncHandler(async (req, res) => {
  const topic = await Topic.findById(req.params.id);
  if (!topic) throw ApiError.notFound('This topic was not found.');
  await Question.updateMany({ topic: topic._id }, { $unset: { topic: '' } });
  await topic.deleteOne();
  await audit(req, { action: 'topic.delete', entity: 'Topic', entityId: topic._id, summary: `Deleted topic ${topic.name}` });
  res.status(204).end();
});

/* ----------------------------- Subject combinations ----------------------------- */

exports.listCombinations = asyncHandler(async (req, res) => {
  const filter = { role: ROLES.STUDENT };
  if (req.query.class) filter.class = req.query.class;
  const rx = searchRegex(req.query.q);
  if (rx) filter.$or = [{ name: rx }, { regNumber: rx }];
  if (req.query.missing === 'true') {
    const withCombo = await StudentSubjectCombination.distinct('student');
    filter._id = { $nin: withCombo };
  }
  const p = getPagination(req.query);
  const [students, total] = await Promise.all([
    User.find(filter).sort({ name: 1 }).skip(p.skip).limit(p.limit).select('name regNumber class status').populate('class', 'name').lean(),
    User.countDocuments(filter),
  ]);
  const combos = await StudentSubjectCombination.find({ student: { $in: students.map((s) => s._id) } })
    .populate('subjects', 'name code isCompulsory')
    .lean();
  const byStudent = new Map(combos.map((c) => [String(c.student), c]));
  const items = students.map((s) => {
    const c = byStudent.get(String(s._id));
    return { ...s, subjects: c ? c.subjects : [], updatedAt: c?.updatedAt || null };
  });
  res.json(pageResult(items, total, p));
});

exports.setStudentCombination = asyncHandler(async (req, res) => {
  const student = await User.findOne({ _id: req.params.studentId, role: ROLES.STUDENT });
  if (!student) throw ApiError.notFound('This student was not found.');
  const change = await setCombination(student, req.body.subjects, { req });
  const combo = await StudentSubjectCombination.findOne({ student: student._id }).populate('subjects', 'name code isCompulsory').lean();
  res.json({ student: { _id: student._id, name: student.name, regNumber: student.regNumber }, subjects: combo.subjects, change });
});

exports.bulkSetCombination = asyncHandler(async (req, res) => {
  const { classId, subjects, onlyMissing } = req.body;
  const cls = await Class.findById(classId).lean();
  if (!cls) throw ApiError.notFound('This class was not found.');
  const normalised = await normaliseCombination(subjects);

  const filter = { role: ROLES.STUDENT, class: classId };
  if (onlyMissing) filter._id = { $nin: await StudentSubjectCombination.distinct('student') };
  const students = await User.find(filter).select('name regNumber');

  let changed = 0;
  for (const student of students) {
    // eslint-disable-next-line no-await-in-loop
    const result = await setCombination(student, null, { req, normalised });
    if (result.before.join('|') !== result.after.join('|')) changed += 1;
  }
  await audit(req, {
    action: 'combination.bulk_update',
    entity: 'Class',
    entityId: cls._id,
    summary: `Set subjects ${normalised.subjects.map((s) => s.name).join(', ')} for ${changed} student(s) in ${cls.name}`,
  });
  res.json({ matched: students.length, changed });
});

exports.combinationHistory = asyncHandler(async (req, res) => {
  const logs = await AuditLog.find({ entity: 'StudentSubjectCombination', entityId: String(req.params.studentId) })
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();
  res.json({ items: logs });
});
