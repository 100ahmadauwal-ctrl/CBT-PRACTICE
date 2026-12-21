const crypto = require('crypto');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const config = require('../config/env');
const { setAuthCookies, clearAuthCookies, verifyRefreshToken, REFRESH_COOKIE } = require('../services/tokenService');
const { getStudentSubjects } = require('../services/combinationService');
const { classMap, subjectMap } = require('../services/refData');
const { liveImage } = require('../services/storageService');
const { audit } = require('../services/auditService');
const { sendMail } = require('../services/mailer');
const { getSettings } = require('../services/settingsService');
const { ROLES } = require('../utils/constants');

const SESSION_FIELDS = '+tokenVersion +activeSessionId';

/** The signed-in user, with class and subject combination for students. */
async function buildMe(user) {
  // Callers pass the full user document they already loaded; class and subject names come
  // from the in-memory tables, so this usually needs no database read at all
  const [doc, subjects] = await Promise.all([
    typeof user.toObject === 'function' ? user.toObject() : User.findById(user._id).lean(),
    user.role === ROLES.STUDENT ? getStudentSubjects(user._id) : null,
  ]);
  const { passwordHash, tokenVersion, activeSessionId, resetTokenHash, resetTokenExpires, __v, ...safe } = doc;
  const classIds = [doc.class, ...(doc.staffClasses || [])].filter(Boolean);
  const [classes, subjectTable] = await Promise.all([classMap(classIds), subjectMap(doc.staffSubjects || [])]);
  const cls = (id) => {
    const c = classes.get(String(id));
    return c ? { _id: c._id, name: c.name } : null;
  };
  safe.class = doc.class ? cls(doc.class) : doc.class;
  if (doc.staffClasses) safe.staffClasses = doc.staffClasses.map(cls).filter(Boolean);
  if (doc.staffSubjects) {
    safe.staffSubjects = doc.staffSubjects
      .map((id) => subjectTable.get(String(id)))
      .filter(Boolean)
      .map((s) => ({ _id: s._id, name: s.name, code: s.code }));
  }
  if (subjects) safe.subjects = subjects;
  safe.avatar = liveImage(doc.avatar) || undefined;
  return safe;
}

function findByIdentifier(identifier, select) {
  const id = String(identifier).trim();
  const filter = id.includes('@') ? { email: id.toLowerCase() } : { regNumber: id.toUpperCase() };
  return User.findOne(filter).select(select);
}

exports.login = asyncHandler(async (req, res) => {
  const { identifier, password } = req.body;
  const user = await findByIdentifier(identifier, `+passwordHash ${SESSION_FIELDS}`);
  if (!user || !(await user.comparePassword(password))) {
    throw ApiError.unauthorized('The registration number or password is not correct. Check and try again.', {
      code: 'INVALID_CREDENTIALS',
    });
  }
  if (user.status !== 'active') {
    throw ApiError.forbidden('Your account has been suspended. Please see the school administrator.', {
      code: 'ACCOUNT_SUSPENDED',
    });
  }

  // A new login replaces any other session for students (one computer at a time)
  user.activeSessionId = crypto.randomUUID();
  user.lastLoginAt = new Date();
  await user.save();

  setAuthCookies(res, user);
  const [me] = await Promise.all([
    buildMe(user),
    audit(req, { action: 'auth.login', entity: 'User', entityId: user._id, summary: `${user.name} logged in`, actor: user }),
  ]);
  res.json({ user: me });
});

exports.refresh = asyncHandler(async (req, res) => {
  const token = req.cookies?.[REFRESH_COOKIE];
  if (!token) throw ApiError.unauthorized('Please log in to continue.', { code: 'NO_REFRESH' });

  let payload;
  try {
    payload = verifyRefreshToken(token);
  } catch (e) {
    clearAuthCookies(res);
    throw ApiError.unauthorized('Your session has expired. Please log in again.', { code: 'REFRESH_EXPIRED' });
  }

  const user = await User.findById(payload.sub).select(SESSION_FIELDS);
  const replaced = user && user.role === ROLES.STUDENT && user.activeSessionId && payload.sid !== user.activeSessionId;
  if (!user || user.tokenVersion !== payload.tv || replaced || user.status !== 'active') {
    clearAuthCookies(res);
    throw ApiError.unauthorized(
      replaced ? 'You logged in on another computer, so this session was closed.' : 'Your session has ended. Please log in again.',
      { code: replaced ? 'SESSION_REPLACED' : 'SESSION_ENDED' }
    );
  }

  setAuthCookies(res, user);
  res.json({ user: await buildMe(user) });
});

exports.logout = asyncHandler(async (req, res) => {
  clearAuthCookies(res);
  res.status(204).end();
});

exports.me = asyncHandler(async (req, res) => {
  res.json({ user: await buildMe(req.user) });
});

exports.changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  const user = await User.findById(req.user._id).select(`+passwordHash ${SESSION_FIELDS}`);
  if (!(await user.comparePassword(currentPassword))) {
    throw ApiError.badRequest('Your current password is not correct.', {
      errors: [{ path: 'currentPassword', message: 'This is not your current password.' }],
    });
  }
  await user.setPassword(newPassword);
  user.mustChangePassword = false;
  user.tokenVersion += 1; // ends sessions on other devices
  await user.save();

  setAuthCookies(res, user);
  await audit(req, { action: 'auth.password_change', entity: 'User', entityId: user._id, summary: `${user.name} changed their password` });
  res.json({ user: await buildMe(user), message: 'Your password has been changed.' });
});

const GENERIC_RESET_MESSAGE =
  'If your account has an email address on file, we have sent a reset link to it. If not, please ask the school administrator to reset your password.';

exports.forgotPassword = asyncHandler(async (req, res) => {
  const user = await findByIdentifier(req.body.identifier, '+resetTokenHash +resetTokenExpires');
  if (user && user.email && user.status === 'active') {
    const token = crypto.randomBytes(32).toString('hex');
    user.resetTokenHash = crypto.createHash('sha256').update(token).digest('hex');
    user.resetTokenExpires = new Date(Date.now() + 30 * 60 * 1000);
    await user.save();
    const settings = await getSettings();
    const link = `${config.clientUrl}/reset-password/${token}`;
    await sendMail({
      to: user.email,
      subject: `${settings.schoolName}: reset your password`,
      text: `Dear ${user.name},\n\nUse this link within 30 minutes to choose a new password:\n${link}\n\nIf you did not ask for this, you can ignore this email.\n\n${settings.schoolName}`,
    }).catch(() => {});
    await audit(req, { action: 'auth.reset_requested', entity: 'User', entityId: user._id, summary: `Password reset link sent to ${user.name}`, actor: user });
  }
  res.json({ message: GENERIC_RESET_MESSAGE });
});

exports.resetPassword = asyncHandler(async (req, res) => {
  const hash = crypto.createHash('sha256').update(req.body.token).digest('hex');
  const user = await User.findOne({ resetTokenHash: hash, resetTokenExpires: { $gt: new Date() } }).select(
    `+resetTokenHash +resetTokenExpires ${SESSION_FIELDS}`
  );
  if (!user) throw ApiError.badRequest('This reset link has expired or was already used. Please request a new one.');

  await user.setPassword(req.body.password);
  user.mustChangePassword = false;
  user.tokenVersion += 1;
  user.resetTokenHash = undefined;
  user.resetTokenExpires = undefined;
  await user.save();
  await audit(req, { action: 'auth.password_reset', entity: 'User', entityId: user._id, summary: `${user.name} reset their password by email`, actor: user });
  res.json({ message: 'Your password has been changed. You can now log in.' });
});

exports.buildMe = buildMe;
