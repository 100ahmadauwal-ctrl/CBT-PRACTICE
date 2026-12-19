const Announcement = require('../models/Announcement');
const Notification = require('../models/Notification');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { getPagination, pageResult, searchRegex } = require('../utils/pagination');
const { audit } = require('../services/auditService');
const { notifyUsers } = require('../services/notifyService');
const { ROLES } = require('../utils/constants');

/* ----------------------------- Announcements ----------------------------- */

function visibilityFilter(user) {
  if (user.role === ROLES.ADMIN) return {};
  if (user.role === ROLES.STAFF) {
    return {
      $or: [
        { audience: { $in: ['everyone', 'staff'] } },
        { author: user._id },
        { audience: 'classes', classes: { $in: user.staffClasses || [] } },
      ],
    };
  }
  return {
    $or: [{ audience: { $in: ['everyone', 'students'] } }, { audience: 'classes', classes: user.class }],
  };
}

exports.listAnnouncements = asyncHandler(async (req, res) => {
  const filter = { ...visibilityFilter(req.user) };
  const rx = searchRegex(req.query.q);
  if (rx) filter.$and = [{ $or: [{ title: rx }, { body: rx }] }];
  const p = getPagination(req.query);
  const [items, total] = await Promise.all([
    Announcement.find(filter).sort({ pinned: -1, createdAt: -1 }).skip(p.skip).limit(p.limit)
      .populate('author', 'name role').populate('classes', 'name').lean(),
    Announcement.countDocuments(filter),
  ]);
  res.json(pageResult(items.map((a) => ({ ...a, canEdit: req.user.role === ROLES.ADMIN || String(a.author?._id) === String(req.user._id) })), total, p));
});

function staffRules(user, body) {
  if (user.role !== ROLES.STAFF) return body;
  const mine = (user.staffClasses || []).map(String);
  if (body.audience !== 'classes') throw ApiError.forbidden('Teachers can only post announcements to their own classes.');
  if (!body.classes.every((c) => mine.includes(String(c)))) throw ApiError.forbidden('You can only post to classes assigned to you.');
  return { ...body, pinned: false };
}

async function recipients(a) {
  const filter = { status: 'active', _id: { $ne: a.author } };
  if (a.audience === 'students') filter.role = ROLES.STUDENT;
  else if (a.audience === 'staff') filter.role = { $in: [ROLES.STAFF, ROLES.ADMIN] };
  else if (a.audience === 'classes') {
    filter.$or = [{ role: ROLES.STUDENT, class: { $in: a.classes } }];
  }
  return User.find(filter).distinct('_id');
}

exports.createAnnouncement = asyncHandler(async (req, res) => {
  const body = staffRules(req.user, req.body);
  if (body.audience !== 'classes') body.classes = [];
  const a = await Announcement.create({ ...body, author: req.user._id });
  await notifyUsers(await recipients(a), {
    type: 'announcement',
    title: a.title,
    message: a.body.length > 160 ? `${a.body.slice(0, 157)}...` : a.body,
    link: '/announcements',
  });
  await audit(req, { action: 'announcement.create', entity: 'Announcement', entityId: a._id, summary: `Posted announcement "${a.title}"` });
  res.status(201).json(a);
});

async function loadEditable(req) {
  const a = await Announcement.findById(req.params.id);
  if (!a) throw ApiError.notFound('This announcement was not found.');
  if (req.user.role !== ROLES.ADMIN && String(a.author) !== String(req.user._id)) {
    throw ApiError.forbidden('You can only change announcements you posted.');
  }
  return a;
}

exports.updateAnnouncement = asyncHandler(async (req, res) => {
  const a = await loadEditable(req);
  const body = staffRules(req.user, req.body);
  Object.assign(a, body, { classes: body.audience === 'classes' ? body.classes : [] });
  await a.save();
  await audit(req, { action: 'announcement.update', entity: 'Announcement', entityId: a._id, summary: `Edited announcement "${a.title}"` });
  res.json(a);
});

exports.deleteAnnouncement = asyncHandler(async (req, res) => {
  const a = await loadEditable(req);
  await a.deleteOne();
  await audit(req, { action: 'announcement.delete', entity: 'Announcement', entityId: a._id, summary: `Deleted announcement "${a.title}"` });
  res.status(204).end();
});

/* ----------------------------- Notifications ----------------------------- */

exports.listNotifications = asyncHandler(async (req, res) => {
  const filter = { user: req.user._id };
  if (req.query.unread === 'true') filter.read = false;
  const p = getPagination(req.query);
  const [items, total, unread] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip(p.skip).limit(p.limit).lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ user: req.user._id, read: false }),
  ]);
  res.json({ ...pageResult(items, total, p), unread });
});

exports.unreadCount = asyncHandler(async (req, res) => {
  res.json({ unread: await Notification.countDocuments({ user: req.user._id, read: false }) });
});

exports.markRead = asyncHandler(async (req, res) => {
  await Notification.updateOne({ _id: req.params.id, user: req.user._id }, { $set: { read: true } });
  res.json({ ok: true });
});

exports.markAllRead = asyncHandler(async (req, res) => {
  const r = await Notification.updateMany({ user: req.user._id, read: false }, { $set: { read: true } });
  res.json({ updated: r.modifiedCount });
});
