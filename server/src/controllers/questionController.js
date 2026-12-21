const Question = require('../models/Question');
const Subject = require('../models/Subject');
const Topic = require('../models/Topic');
const Exam = require('../models/Exam');
const QuestionBank = require('../models/QuestionBank');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { getPagination, pageResult, searchRegex } = require('../utils/pagination');
const { cleanRich, stripHtml } = require('../utils/html');
const { audit } = require('../services/auditService');
const { notifyUsers } = require('../services/notifyService');
const { uploadImage, deleteImage } = require('../services/storageService');
const { parseSpreadsheet, toCsv } = require('../services/importService');
const { ROLES, OPTION_KEYS, DIFFICULTIES } = require('../utils/constants');

const FULL = '+correctAnswer +explanation';
const POPULATE = [
  { path: 'subject', select: 'name code' },
  { path: 'topic', select: 'name' },
  { path: 'bank', select: 'name' },
  { path: 'createdBy', select: 'name regNumber role' },
  { path: 'approvedBy', select: 'name' },
];

const short = (html) => {
  const t = stripHtml(html);
  return t.length > 60 ? `${t.slice(0, 57)}...` : t;
};

function staffSubjectIds(user) {
  return (user.staffSubjects || []).map(String);
}

function assertStaffSubject(user, subjectId) {
  if (user.role !== ROLES.STAFF) return;
  const mine = staffSubjectIds(user);
  if (mine.length && !mine.includes(String(subjectId))) {
    throw ApiError.forbidden('You can only add questions to the subjects assigned to you.');
  }
}

/** Staff may see their own questions plus approved questions in their subjects. */
function canView(user, q) {
  if (user.role === ROLES.ADMIN) return true;
  if (String(q.createdBy?._id || q.createdBy) === String(user._id)) return true;
  const mine = staffSubjectIds(user);
  return q.status === 'approved' && (!mine.length || mine.includes(String(q.subject?._id || q.subject)));
}

async function assertTopic(subjectId, topicId) {
  if (!topicId) return;
  const ok = await Topic.exists({ _id: topicId, subject: subjectId });
  if (!ok) throw ApiError.badRequest('The chosen topic does not belong to this subject.');
}

/** The exam bank a question goes into: only exam questions are kept in a bank. */
async function resolveBank(bankId, examOnly) {
  if (!examOnly || !bankId) return undefined;
  if (!(await QuestionBank.exists({ _id: bankId }))) throw ApiError.badRequest('The chosen exam bank no longer exists. Choose another bank.');
  return bankId;
}

function cleanBody(body) {
  const out = { ...body };
  if (body.text !== undefined) out.text = cleanRich(body.text);
  if (body.options) out.options = Object.fromEntries(OPTION_KEYS.map((k) => [k, cleanRich(body.options[k])]));
  if (body.explanation !== undefined) out.explanation = cleanRich(body.explanation);
  if (out.text === '' || (out.options && Object.values(out.options).some((v) => !v))) {
    throw ApiError.badRequest('The question and all four options need some text.');
  }
  return out;
}

exports.list = asyncHandler(async (req, res) => {
  const { subject, topic, topics, bank, status, difficulty, year, q, mine, pool } = req.query;
  const and = [];
  if (subject) and.push({ subject });
  if (topic) and.push({ topic });
  if (status) and.push({ status });
  if (difficulty) and.push({ difficulty });
  if (year) and.push({ year });
  if (pool === 'exam') and.push({ examOnly: true });
  if (pool === 'practice') and.push({ examOnly: { $ne: true } });
  if (bank === 'none') and.push({ examOnly: true, bank: { $exists: false } });
  else if (bank) and.push({ bank });
  if (topics) and.push({ topic: { $in: topics.split(',') } });
  const rx = searchRegex(q);
  if (rx) and.push({ text: rx });
  if (mine === 'true') and.push({ createdBy: req.user._id });
  if (req.user.role === ROLES.STAFF) {
    const subs = staffSubjectIds(req.user);
    const shared = subs.length ? { status: 'approved', subject: { $in: subs } } : { status: 'approved' };
    and.push({ $or: [{ createdBy: req.user._id }, shared] });
  }
  const filter = and.length ? { $and: and } : {};
  const p = getPagination(req.query);
  let query = Question.find(filter).select(FULL).sort({ createdAt: -1, _id: -1 }).skip(p.skip).limit(p.limit);
  POPULATE.forEach((pp) => { query = query.populate(pp); });
  const [items, total] = await Promise.all([query.lean(), Question.countDocuments(filter)]);
  res.json(pageResult(items, total, p));
});

exports.counts = asyncHandler(async (req, res) => {
  const match = req.user.role === ROLES.STAFF ? { createdBy: req.user._id } : {};
  const rows = await Question.aggregate([{ $match: match }, { $group: { _id: '$status', count: { $sum: 1 } } }]);
  const out = { pending: 0, approved: 0, rejected: 0 };
  rows.forEach((r) => { out[r._id] = r.count; });
  res.json(out);
});

exports.get = asyncHandler(async (req, res) => {
  let query = Question.findById(req.params.id).select(FULL);
  POPULATE.forEach((pp) => { query = query.populate(pp); });
  const q = await query.lean();
  if (!q || !canView(req.user, q)) throw ApiError.notFound('This question was not found.');
  res.json(q);
});

exports.create = asyncHandler(async (req, res) => {
  const body = cleanBody(req.body);
  assertStaffSubject(req.user, body.subject);
  if (!(await Subject.exists({ _id: body.subject }))) throw ApiError.badRequest('The chosen subject does not exist.');
  await assertTopic(body.subject, body.topic);
  const isAdmin = req.user.role === ROLES.ADMIN;
  const bank = await resolveBank(body.bank, body.examOnly);
  const question = await Question.create({
    ...body,
    bank,
    image: body.image || undefined,
    status: isAdmin ? 'approved' : 'pending',
    createdBy: req.user._id,
    approvedBy: isAdmin ? req.user._id : undefined,
    approvedAt: isAdmin ? new Date() : undefined,
  });
  await audit(req, {
    action: 'question.create',
    entity: 'Question',
    entityId: question._id,
    summary: `Added question "${short(question.text)}"${isAdmin ? '' : ' (waiting for approval)'}`,
  });
  res.status(201).json(question);
});

exports.update = asyncHandler(async (req, res) => {
  const question = await Question.findById(req.params.id).select(FULL);
  if (!question) throw ApiError.notFound('This question was not found.');
  const isAdmin = req.user.role === ROLES.ADMIN;
  if (!isAdmin && String(question.createdBy) !== String(req.user._id)) {
    throw ApiError.forbidden('You can only edit questions you wrote.');
  }
  const body = cleanBody(req.body);
  const subject = body.subject || question.subject;
  if (body.subject) assertStaffSubject(req.user, body.subject);
  if (body.topic !== undefined || body.subject) await assertTopic(subject, body.topic === undefined ? question.topic : body.topic);

  const oldImage = question.image?.publicId;
  ['subject', 'text', 'options', 'correctAnswer', 'explanation', 'year', 'difficulty', 'examOnly'].forEach((k) => {
    if (body[k] !== undefined) question[k] = body[k];
  });
  if ('topic' in req.body) question.topic = body.topic || undefined;
  if ('image' in req.body) question.image = body.image || undefined;
  if ('bank' in req.body) question.bank = await resolveBank(body.bank, question.examOnly);
  // Practice questions are never in an exam bank
  if (!question.examOnly) question.bank = undefined;

  if (!isAdmin) {
    question.status = 'pending';
    question.rejectionReason = undefined;
    question.approvedBy = undefined;
    question.approvedAt = undefined;
  }
  await question.save();
  if (oldImage && oldImage !== question.image?.publicId) await deleteImage(oldImage);
  await audit(req, { action: 'question.update', entity: 'Question', entityId: question._id, summary: `Edited question "${short(question.text)}"` });
  res.json(question);
});

exports.remove = asyncHandler(async (req, res) => {
  const question = await Question.findById(req.params.id);
  if (!question) throw ApiError.notFound('This question was not found.');
  const isAdmin = req.user.role === ROLES.ADMIN;
  if (!isAdmin && (String(question.createdBy) !== String(req.user._id) || question.status === 'approved')) {
    throw ApiError.forbidden('You can only delete your own questions that have not been approved yet.');
  }
  if (await Exam.exists({ 'subjects.questions': question._id })) {
    throw ApiError.conflict('This question is used in an exam, so it cannot be deleted.');
  }
  await question.deleteOne();
  if (question.image?.publicId) await deleteImage(question.image.publicId);
  await audit(req, { action: 'question.delete', entity: 'Question', entityId: question._id, summary: `Deleted question "${short(question.text)}"` });
  res.status(204).end();
});

async function approveMany(req, ids) {
  const questions = await Question.find({ _id: { $in: ids }, status: { $ne: 'approved' } }).select('createdBy text').lean();
  if (!questions.length) return 0;
  await Question.updateMany(
    { _id: { $in: questions.map((q) => q._id) } },
    { $set: { status: 'approved', approvedBy: req.user._id, approvedAt: new Date() }, $unset: { rejectionReason: '' } }
  );
  const byAuthor = new Map();
  questions.forEach((q) => {
    if (q.createdBy && String(q.createdBy) !== String(req.user._id)) {
      byAuthor.set(String(q.createdBy), (byAuthor.get(String(q.createdBy)) || 0) + 1);
    }
  });
  await Promise.all(
    [...byAuthor.entries()].map(([author, n]) =>
      notifyUsers([author], {
        type: 'question',
        title: `${n} of your question(s) approved`,
        message: 'They are now in the question bank and can be used in exams and practice.',
        link: '/staff/questions',
      })
    )
  );
  await audit(req, { action: 'question.approve', entity: 'Question', summary: `Approved ${questions.length} question(s)`, meta: { ids: questions.map((q) => String(q._id)) } });
  return questions.length;
}

exports.approve = asyncHandler(async (req, res) => {
  const n = await approveMany(req, [req.params.id]);
  if (!n && !(await Question.exists({ _id: req.params.id }))) throw ApiError.notFound('This question was not found.');
  res.json({ approved: n });
});

exports.bulkApprove = asyncHandler(async (req, res) => {
  res.json({ approved: await approveMany(req, req.body.ids) });
});

exports.reject = asyncHandler(async (req, res) => {
  const q = await Question.findById(req.params.id);
  if (!q) throw ApiError.notFound('This question was not found.');
  if (await Exam.exists({ 'subjects.questions': q._id, status: 'published' })) {
    throw ApiError.conflict('This question is used in a published exam, so it cannot be rejected.');
  }
  q.status = 'rejected';
  q.rejectionReason = req.body.reason || undefined;
  q.approvedBy = undefined;
  q.approvedAt = undefined;
  await q.save();
  if (q.createdBy && String(q.createdBy) !== String(req.user._id)) {
    await notifyUsers([q.createdBy], {
      type: 'question',
      title: 'A question needs changes',
      message: `"${short(q.text)}" was not approved.${q.rejectionReason ? ` Reason: ${q.rejectionReason}` : ''}`,
      link: `/staff/questions/${q._id}/edit`,
    });
  }
  await audit(req, { action: 'question.reject', entity: 'Question', entityId: q._id, summary: `Rejected question "${short(q.text)}"` });
  res.json(q);
});

exports.uploadImage = asyncHandler(async (req, res) => {
  if (!req.file) throw ApiError.badRequest('Please choose an image to upload.');
  const image = await uploadImage(req.file, 'questions');
  res.status(201).json(image);
});

const TEMPLATE_HEADERS = ['subject', 'topic', 'year', 'difficulty', 'question', 'option_a', 'option_b', 'option_c', 'option_d', 'answer', 'explanation', 'exam_only', 'bank'];

exports.importTemplate = asyncHandler(async (req, res) => {
  const rows = [
    ['Mathematics', 'Algebra', '2019', 'easy', 'Solve for x: 2x + 3 = 11', '3', '4', '5', '7', 'B', '2x = 8, so x = 4.', '', ''],
    ['Physics', 'Mechanics', '2021', 'medium', 'The SI unit of force is the', 'joule', 'watt', 'newton', 'pascal', 'C', 'Force is measured in newtons (N).', '', ''],
  ];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="question-import-template.csv"');
  res.send(toCsv(TEMPLATE_HEADERS, rows));
});

exports.importQuestions = asyncHandler(async (req, res) => {
  const rows = await parseSpreadsheet(req.file);
  const subjects = await Subject.find().select('name code').lean();
  const subjectByKey = new Map();
  subjects.forEach((s) => {
    subjectByKey.set(s.name.toLowerCase(), s._id);
    subjectByKey.set(s.code.toLowerCase(), s._id);
  });
  const topics = await Topic.find().select('name subject').lean();
  const topicKey = (sid, name) => `${sid}:${name.toLowerCase()}`;
  const topicMap = new Map(topics.map((t) => [topicKey(t.subject, t.name), t._id]));

  const isAdmin = req.user.role === ROLES.ADMIN;
  const banks = await QuestionBank.find().select('name').lean();
  const bankByName = new Map(banks.map((b) => [b.name.trim().toLowerCase(), b._id]));
  const fileBank = req.body?.bank ? banks.find((b) => String(b._id) === String(req.body.bank))?._id : undefined;
  if (req.body?.bank && !fileBank) throw ApiError.badRequest('The chosen exam bank no longer exists. Choose another bank.');
  // The whole file is for live exams unless the uploader chose practice; an exam_only column (yes/no) overrides per row
  const fileIsExam = String(req.body?.pool || 'exam') !== 'practice';
  const YES = ['yes', 'true', '1', 'y'];
  const NO = ['no', 'false', '0', 'n'];
  const failed = [];
  const docs = [];
  let topicsCreated = 0;

  for (const row of rows) {
    const fail = (message) => failed.push({ row: row._row, message, question: short(row.question || '') });
    const sid = subjectByKey.get(String(row.subject || '').trim().toLowerCase());
    if (!sid) { fail(`Unknown subject "${row.subject || ''}".`); continue; }
    if (req.user.role === ROLES.STAFF) {
      const mine = staffSubjectIds(req.user);
      if (mine.length && !mine.includes(String(sid))) { fail('You are not assigned to this subject.'); continue; }
    }
    const text = cleanRich(row.question);
    const options = { A: cleanRich(row.option_a), B: cleanRich(row.option_b), C: cleanRich(row.option_c), D: cleanRich(row.option_d) };
    if (!text) { fail('Question text is missing.'); continue; }
    if (Object.values(options).some((o) => !o)) { fail('All four options (option_a to option_d) are needed.'); continue; }
    const answer = String(row.answer || '').trim().toUpperCase();
    if (!OPTION_KEYS.includes(answer)) { fail('Answer must be A, B, C or D.'); continue; }
    const year = row.year ? parseInt(row.year, 10) : undefined;
    if (row.year && (!year || year < 1978 || year > 2100)) { fail('Year is not valid.'); continue; }
    const difficulty = String(row.difficulty || 'medium').trim().toLowerCase();
    if (!DIFFICULTIES.includes(difficulty)) { fail('Difficulty must be easy, medium or hard.'); continue; }

    let topic;
    const topicName = String(row.topic || '').trim();
    if (topicName) {
      const key = topicKey(sid, topicName);
      topic = topicMap.get(key);
      if (!topic) {
        // eslint-disable-next-line no-await-in-loop
        const created = await Topic.create({ subject: sid, name: topicName });
        topic = created._id;
        topicMap.set(key, topic);
        topicsCreated += 1;
      }
    }
    let rowBank = fileBank;
    const bankName = String(row.bank || '').trim();
    if (bankName) {
      rowBank = bankByName.get(bankName.toLowerCase());
      if (!rowBank) { fail(`Unknown exam bank "${bankName}". Create it under Exam banks first, or leave the bank column empty.`); continue; }
    }
    docs.push({
      subject: sid,
      topic,
      text,
      options,
      correctAnswer: answer,
      explanation: cleanRich(row.explanation),
      year,
      difficulty,
      examOnly: (() => {
        const v = String(row.exam_only || '').trim().toLowerCase();
        if (YES.includes(v)) return true;
        if (NO.includes(v)) return false;
        return fileIsExam;
      })(),
      status: isAdmin ? 'approved' : 'pending',
      createdBy: req.user._id,
      approvedBy: isAdmin ? req.user._id : undefined,
      approvedAt: isAdmin ? new Date() : undefined,
    });
    const doc = docs[docs.length - 1];
    if (doc.examOnly && rowBank) doc.bank = rowBank;
  }

  if (docs.length) await Question.insertMany(docs, { ordered: false });
  await audit(req, {
    action: 'question.import',
    entity: 'Question',
    summary: `Imported ${docs.length} question(s) from ${req.file.originalname}; ${failed.length} row(s) skipped`,
  });
  res.status(201).json({ total: rows.length, created: docs.length, topicsCreated, failed, status: isAdmin ? 'approved' : 'pending' });
});

/* ----------------------------- Exam banks ----------------------------- */

/** Moves exam questions into a bank (or back to the general exam pool). Practice questions are left alone. */
exports.bulkBank = asyncHandler(async (req, res) => {
  const { ids, bank } = req.body;
  const target = bank ? await QuestionBank.findById(bank).select('name').lean() : null;
  if (bank && !target) throw ApiError.badRequest('The chosen exam bank no longer exists.');
  const filter = { _id: { $in: ids }, examOnly: true };
  const result = target
    ? await Question.updateMany(filter, { $set: { bank: target._id } })
    : await Question.updateMany(filter, { $unset: { bank: '' } });
  const moved = result.modifiedCount ?? result.nModified ?? 0;
  const examCount = await Question.countDocuments(filter);
  await audit(req, {
    action: 'question.bank',
    entity: 'Question',
    summary: `Moved ${examCount} question(s) to ${target ? `the exam bank "${target.name}"` : 'the general exam pool'}`,
    meta: { ids, bank: bank || null },
  });
  res.json({ moved, matched: examCount, skipped: ids.length - examCount });
});

/** Every exam bank with its question counts, plus the general pool (exam questions in no bank). */
exports.listBanks = asyncHandler(async (req, res) => {
  const [banks, rows] = await Promise.all([
    QuestionBank.find().sort({ name: 1 }).populate('createdBy', 'name').lean(),
    Question.aggregate([
      { $match: { examOnly: true } },
      { $group: { _id: { bank: '$bank', subject: '$subject', approved: { $eq: ['$status', 'approved'] } }, count: { $sum: 1 } } },
    ]),
  ]);
  const subjects = new Map((await Subject.find().select('name code').lean()).map((x) => [String(x._id), x]));
  const stats = new Map();
  rows.forEach((r) => {
    const key = r._id.bank ? String(r._id.bank) : 'none';
    const st = stats.get(key) || { total: 0, approved: 0, bySubject: {} };
    st.total += r.count;
    if (r._id.approved) {
      st.approved += r.count;
      const sid = String(r._id.subject);
      st.bySubject[sid] = (st.bySubject[sid] || 0) + r.count;
    }
    stats.set(key, st);
  });
  const shape = (key) => {
    const st = stats.get(key) || { total: 0, approved: 0, bySubject: {} };
    return {
      total: st.total,
      approved: st.approved,
      subjects: Object.entries(st.bySubject)
        .map(([sid, count]) => ({ _id: sid, name: subjects.get(sid)?.name || 'Unknown subject', count }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  };
  res.json({
    items: banks.map((b) => ({ ...b, ...shape(String(b._id)) })),
    general: shape('none'),
  });
});

exports.createBank = asyncHandler(async (req, res) => {
  const bank = await QuestionBank.create({ ...req.body, createdBy: req.user._id });
  await audit(req, { action: 'bank.create', entity: 'QuestionBank', entityId: bank._id, summary: `Created the exam bank "${bank.name}"` });
  res.status(201).json(bank);
});

exports.updateBank = asyncHandler(async (req, res) => {
  const bank = await QuestionBank.findById(req.params.id);
  if (!bank) throw ApiError.notFound('This exam bank was not found.');
  const old = bank.name;
  bank.name = req.body.name;
  bank.description = req.body.description;
  await bank.save();
  await audit(req, { action: 'bank.update', entity: 'QuestionBank', entityId: bank._id, summary: old === bank.name ? `Edited the exam bank "${bank.name}"` : `Renamed the exam bank "${old}" to "${bank.name}"` });
  res.json(bank);
});

/** Deletes a bank. Its questions are kept and go back to the general exam pool. */
exports.deleteBank = asyncHandler(async (req, res) => {
  const bank = await QuestionBank.findById(req.params.id);
  if (!bank) throw ApiError.notFound('This exam bank was not found.');
  // Exams that have not drawn their questions yet still depend on the bank
  const waiting = await Exam.find({
    'subjects.bank': bank._id,
    $or: [{ status: 'draft' }, { status: 'published', startAt: { $gt: new Date() } }],
  }).select('title').lean();
  if (waiting.length) {
    throw ApiError.conflict(
      `This bank is used by ${waiting.length === 1 ? 'the exam' : 'the exams'} ${waiting.map((e) => `"${e.title}"`).join(', ')}. Choose another bank for ${waiting.length === 1 ? 'it' : 'them'} first.`
    );
  }
  const { modifiedCount = 0 } = await Question.updateMany({ bank: bank._id }, { $unset: { bank: '' } });
  await bank.deleteOne();
  await audit(req, { action: 'bank.delete', entity: 'QuestionBank', entityId: bank._id, summary: `Deleted the exam bank "${bank.name}"; ${modifiedCount} question(s) moved to the general exam pool` });
  res.status(204).end();
});

