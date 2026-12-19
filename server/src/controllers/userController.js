const mongoose = require('mongoose');
const User = require('../models/User');
const Class = require('../models/Class');
const Subject = require('../models/Subject');
const StudentSubjectCombination = require('../models/StudentSubjectCombination');
const ExamAttempt = require('../models/ExamAttempt');
const PracticeAttempt = require('../models/PracticeAttempt');
const Bookmark = require('../models/Bookmark');
const Notification = require('../models/Notification');
const Subscription = require('../models/Subscription');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { getPagination, pageResult, searchRegex } = require('../utils/pagination');
const { audit } = require('../services/auditService');
const { normaliseCombination, setCombination } = require('../services/combinationService');
const { parseSpreadsheet, toCsv } = require('../services/importService');
const { ROLES } = require('../utils/constants');

const ROLE_LABEL = { student: 'student', staff: 'staff member', admin: 'administrator' };

async function attachSubjects(users) {
  const students = users.filter((u) => u.role === ROLES.STUDENT).map((u) => u._id);
  if (!students.length) return users;
  const combos = await StudentSubjectCombination.find({ student: { $in: students } })
    .populate('subjects', 'name code isCompulsory')
    .lean();
  const byStudent = new Map(combos.map((c) => [String(c.student), c.subjects]));
  return users.map((u) => ({ ...u, subjects: byStudent.get(String(u._id)) || [] }));
}

async function loadUser(id) {
  const user = await User.findById(id)
    .populate('class', 'name')
    .populate('staffClasses', 'name')
    .populate('staffSubjects', 'name code')
    .lean();
  if (!user) throw ApiError.notFound('This account was not found. It may have been deleted.');
  const [withSubjects] = await attachSubjects([user]);
  return withSubjects;
}

async function assertClassExists(classId) {
  if (!classId) return;
  if (!(await Class.exists({ _id: classId }))) throw ApiError.badRequest('The chosen class does not exist.');
}

exports.list = asyncHandler(async (req, res) => {
  const { role, status, q } = req.query;
  const filter = {};
  if (role) filter.role = role;
  if (status) filter.status = status;
  if (req.query.class) filter.class = req.query.class;
  const rx = searchRegex(q);
  if (rx) filter.$or = [{ name: rx }, { regNumber: rx }, { email: rx }];

  const p = getPagination(req.query);
  const [items, total] = await Promise.all([
    User.find(filter)
      .sort({ name: 1 })
      .skip(p.skip)
      .limit(p.limit)
      .populate('class', 'name')
      .populate('staffClasses', 'name')
      .populate('staffSubjects', 'name code')
      .lean(),
    User.countDocuments(filter),
  ]);
  res.json(pageResult(await attachSubjects(items), total, p));
});

exports.get = asyncHandler(async (req, res) => {
  res.json(await loadUser(req.params.id));
});

exports.create = asyncHandler(async (req, res) => {
  const { role, name, regNumber, email, phone, password, classId, subjects, staffClasses, staffSubjects, permissions } = req.body;
  if (role === ROLES.STUDENT) await assertClassExists(classId);

  let normalised;
  if (role === ROLES.STUDENT && subjects && subjects.length) normalised = await normaliseCombination(subjects);

  const user = new User({
    role,
    name,
    regNumber,
    email,
    phone,
    class: role === ROLES.STUDENT ? classId : undefined,
    staffClasses: role === ROLES.STAFF ? staffClasses || [] : [],
    staffSubjects: role === ROLES.STAFF ? staffSubjects || [] : [],
    permissions: role === ROLES.STAFF ? { viewUnreleasedResults: Boolean(permissions?.viewUnreleasedResults) } : undefined,
    mustChangePassword: true,
  });
  await user.setPassword(password);
  await user.save();

  if (normalised) await setCombination(user, null, { req, normalised });

  await audit(req, {
    action: 'user.create',
    entity: 'User',
    entityId: user._id,
    summary: `Created ${ROLE_LABEL[role]} account for ${user.name} (${user.regNumber})`,
  });
  res.status(201).json(await loadUser(user._id));
});

exports.update = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) throw ApiError.notFound('This account was not found.');
  const { name, regNumber, email, phone, classId, staffClasses, staffSubjects, permissions } = req.body;

  if (name !== undefined) user.name = name;
  if (regNumber !== undefined) user.regNumber = regNumber;
  if (email !== undefined) user.email = email;
  if (phone !== undefined) user.phone = phone;
  if (user.role === ROLES.STUDENT && classId !== undefined) {
    await assertClassExists(classId);
    user.class = classId;
  }
  if (user.role === ROLES.STAFF) {
    if (staffClasses) user.staffClasses = staffClasses;
    if (staffSubjects) user.staffSubjects = staffSubjects;
    if (permissions && permissions.viewUnreleasedResults !== undefined) {
      user.permissions = { viewUnreleasedResults: permissions.viewUnreleasedResults };
    }
  }
  await user.save();
  await audit(req, { action: 'user.update', entity: 'User', entityId: user._id, summary: `Updated details for ${user.name} (${user.regNumber})` });
  res.json(await loadUser(user._id));
});

async function setStatus(req, res, status) {
  if (String(req.params.id) === String(req.user._id)) throw ApiError.badRequest('You cannot change the status of your own account.');
  const update = { status };
  const inc = status === 'suspended' ? { tokenVersion: 1 } : {};
  const user = await User.findByIdAndUpdate(req.params.id, { $set: update, $inc: inc }, { new: true });
  if (!user) throw ApiError.notFound('This account was not found.');
  await audit(req, {
    action: status === 'suspended' ? 'user.suspend' : 'user.reactivate',
    entity: 'User',
    entityId: user._id,
    summary: `${status === 'suspended' ? 'Suspended' : 'Reactivated'} ${user.name} (${user.regNumber})`,
  });
  res.json(await loadUser(user._id));
}

exports.suspend = asyncHandler((req, res) => setStatus(req, res, 'suspended'));
exports.reactivate = asyncHandler((req, res) => setStatus(req, res, 'active'));

exports.resetPassword = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id).select('+tokenVersion');
  if (!user) throw ApiError.notFound('This account was not found.');
  await user.setPassword(req.body.password);
  user.mustChangePassword = true;
  user.tokenVersion += 1;
  await user.save();
  await audit(req, { action: 'user.reset_password', entity: 'User', entityId: user._id, summary: `Reset the password for ${user.name} (${user.regNumber})` });
  res.json({ message: `Password reset. ${user.name} will be asked to choose a new password at the next login.` });
});

exports.remove = asyncHandler(async (req, res) => {
  if (String(req.params.id) === String(req.user._id)) throw ApiError.badRequest('You cannot delete your own account.');
  const user = await User.findById(req.params.id);
  if (!user) throw ApiError.notFound('This account was not found.');
  if (user.role === ROLES.ADMIN && (await User.countDocuments({ role: ROLES.ADMIN })) <= 1) {
    throw ApiError.badRequest('You cannot delete the last administrator account.');
  }
  await Promise.all([
    StudentSubjectCombination.deleteMany({ student: user._id }),
    ExamAttempt.deleteMany({ student: user._id }),
    PracticeAttempt.deleteMany({ student: user._id }),
    Bookmark.deleteMany({ student: user._id }),
    Notification.deleteMany({ user: user._id }),
    Subscription.deleteMany({ user: user._id }),
  ]);
  await user.deleteOne();
  await audit(req, { action: 'user.delete', entity: 'User', entityId: user._id, summary: `Deleted ${ROLE_LABEL[user.role]} ${user.name} (${user.regNumber})` });
  res.status(204).end();
});

const TEMPLATES = {
  student: {
    headers: ['name', 'reg_number', 'class', 'subjects', 'email', 'phone', 'password'],
    rows: [
      ['Aisha Bello', 'CBT/2026/101', 'SS3 Science A', 'Mathematics; Physics; Chemistry', 'aisha.bello@example.com', '08031234567', ''],
      ['Chinedu Okeke', 'CBT/2026/102', 'SS3 Commercial', 'MTH; ECO; COM', '', '', ''],
    ],
  },
  staff: {
    headers: ['name', 'username', 'email', 'phone', 'classes', 'subjects', 'password'],
    rows: [['Mrs. Ngozi Eze', 'STF010', 'ngozi.eze@example.com', '08021234567', 'SS3 Science A; SS3 Science B', 'Biology; Chemistry', '']],
  },
};

exports.importTemplate = asyncHandler(async (req, res) => {
  const role = req.query.role === 'staff' ? 'staff' : 'student';
  const t = TEMPLATES[role];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${role}-import-template.csv"`);
  res.send(toCsv(t.headers, t.rows));
});

const splitList = (s) =>
  String(s || '')
    .split(/[;|]/)
    .map((x) => x.trim())
    .filter(Boolean);

/**
 * Bulk import of students or staff from CSV/Excel.
 * Rows are validated one by one; valid rows are created, invalid rows are reported back with the reason.
 */
exports.importUsers = asyncHandler(async (req, res) => {
  const { role, defaultPassword, classId } = req.body;
  const rows = await parseSpreadsheet(req.file);

  const [classes, subjects, compulsory] = await Promise.all([
    Class.find().select('name').lean(),
    Subject.find({ active: true }).select('name code').lean(),
    Subject.findOne({ isCompulsory: true }).select('_id').lean(),
  ]);
  const classByName = new Map(classes.map((c) => [c.name.toLowerCase(), c._id]));
  const subjectByKey = new Map();
  subjects.forEach((s) => {
    subjectByKey.set(s.name.toLowerCase(), s._id);
    subjectByKey.set(s.code.toLowerCase(), s._id);
  });
  if (classId) await assertClassExists(classId);

  const existing = new Set(
    (await User.find({ regNumber: { $in: rows.map((r) => String(r.reg_number || r.username || r.regnumber || '').toUpperCase()) } }).select('regNumber').lean()).map(
      (u) => u.regNumber
    )
  );
  const seen = new Set();
  const hashCache = new Map();
  const hash = async (pw) => {
    if (!hashCache.has(pw)) hashCache.set(pw, await User.hashPassword(pw));
    return hashCache.get(pw);
  };

  const failed = [];
  const toCreate = [];

  for (const row of rows) {
    const regNumber = String(row.reg_number || row.username || row.regnumber || '').trim().toUpperCase();
    const name = String(row.name || row.full_name || '').trim();
    const fail = (message) => failed.push({ row: row._row, regNumber, name, message });

    if (!name || name.length < 2) { fail('Name is missing.'); continue; }
    if (!regNumber) { fail(role === 'student' ? 'Registration number is missing.' : 'Username is missing.'); continue; }
    if (!/^[A-Z0-9/._-]+$/.test(regNumber)) { fail('Registration number has characters that are not allowed.'); continue; }
    if (existing.has(regNumber) || seen.has(regNumber)) { fail('An account with this registration number already exists.'); continue; }
    const email = row.email ? String(row.email).trim().toLowerCase() : undefined;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { fail('Email address is not valid.'); continue; }
    const password = row.password ? String(row.password) : defaultPassword;
    if (password.length < 8) { fail('Password must be at least 8 characters.'); continue; }

    const doc = {
      _id: new mongoose.Types.ObjectId(),
      role,
      name,
      regNumber,
      email,
      phone: row.phone ? String(row.phone).trim() : undefined,
      mustChangePassword: true,
    };

    let combo = null;
    if (role === 'student') {
      const cls = row.class ? classByName.get(String(row.class).trim().toLowerCase()) : classId;
      if (!cls) { fail(row.class ? `Class "${row.class}" does not exist. Create it first.` : 'Class is missing.'); continue; }
      doc.class = cls;
      const subjectNames = splitList(row.subjects);
      if (subjectNames.length) {
        const ids = subjectNames.map((s) => subjectByKey.get(s.toLowerCase()));
        const missing = subjectNames.filter((s, i) => !ids[i]);
        if (missing.length) { fail(`Unknown subject: ${missing.join(', ')}.`); continue; }
        const set = new Set(ids.map(String));
        if (compulsory) set.add(String(compulsory._id));
        if (set.size !== 4) { fail('Give exactly 3 subjects in addition to Use of English.'); continue; }
        combo = [...set];
      }
    } else {
      const classNames = splitList(row.classes);
      const subjectNames = splitList(row.subjects);
      const cIds = classNames.map((c) => classByName.get(c.toLowerCase()));
      const sIds = subjectNames.map((s) => subjectByKey.get(s.toLowerCase()));
      if (cIds.some((c) => !c)) { fail(`Unknown class in: ${classNames.join(', ')}.`); continue; }
      if (sIds.some((s) => !s)) { fail(`Unknown subject in: ${subjectNames.join(', ')}.`); continue; }
      doc.staffClasses = cIds;
      doc.staffSubjects = sIds;
    }

    doc.passwordHash = await hash(password);
    seen.add(regNumber);
    toCreate.push({ doc, combo });
  }

  if (toCreate.length) {
    await User.insertMany(toCreate.map((t) => t.doc), { ordered: false });
    const combos = toCreate.filter((t) => t.combo).map((t) => ({ student: t.doc._id, subjects: t.combo, updatedBy: req.user._id }));
    if (combos.length) await StudentSubjectCombination.insertMany(combos, { ordered: false });
  }

  await audit(req, {
    action: 'user.import',
    entity: 'User',
    summary: `Imported ${toCreate.length} ${role} account(s) from ${req.file.originalname}; ${failed.length} row(s) skipped`,
    meta: { created: toCreate.length, failed: failed.length },
  });

  res.status(201).json({ total: rows.length, created: toCreate.length, failed });
});
