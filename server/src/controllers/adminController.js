const crypto = require('crypto');
const Setting = require('../models/Setting');
const AuditLog = require('../models/AuditLog');
const ActivationCode = require('../models/ActivationCode');
const Subscription = require('../models/Subscription');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const config = require('../config/env');
const { getPagination, pageResult, searchRegex, escapeRegex } = require('../utils/pagination');
const { randomCode } = require('../utils/shuffle');
const { audit } = require('../services/auditService');
const { notifyUsers } = require('../services/notifyService');
const { getSettings, clearSettingsCache, publicSettings } = require('../services/settingsService');
const { uploadImage, deleteImage, liveImage } = require('../services/storageService');
const { getActiveSubscription, grantSubscription } = require('../services/subscriptionService');
const paystack = require('../services/paystackService');
const { toCsv } = require('../services/importService');

/* ----------------------------- Settings ----------------------------- */

exports.publicSettings = asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json(publicSettings(await getSettings()));
});

exports.getSettings = asyncHandler(async (req, res) => {
  const s = await getSettings();
  res.json({ ...s, logo: liveImage(s.logo), integrations: { cloudinary: config.cloudinary.enabled, email: config.smtp.enabled, paystack: config.paystack.enabled } });
});

exports.updateSettings = asyncHandler(async (req, res) => {
  const s = await Setting.findOneAndUpdate({ key: 'global' }, { $set: req.body }, { new: true, upsert: true, runValidators: true });
  clearSettingsCache();
  await audit(req, { action: 'settings.update', entity: 'Setting', summary: `Updated settings: ${Object.keys(req.body).join(', ')}` });
  res.json(s);
});

exports.uploadLogo = asyncHandler(async (req, res) => {
  if (!req.file) throw ApiError.badRequest('Please choose an image for the logo.');
  const current = await getSettings();
  const logo = await uploadImage(req.file, 'branding');
  const s = await Setting.findOneAndUpdate({ key: 'global' }, { $set: { logo } }, { new: true, upsert: true });
  if (current.logo?.publicId) await deleteImage(current.logo.publicId);
  clearSettingsCache();
  await audit(req, { action: 'settings.logo', entity: 'Setting', summary: 'Changed the school logo' });
  res.json(s);
});

/* ----------------------------- Audit log ----------------------------- */

exports.auditLogs = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.action) filter.action = new RegExp(`^${escapeRegex(req.query.action)}`);
  if (req.query.from || req.query.to) {
    filter.createdAt = {};
    if (req.query.from) filter.createdAt.$gte = req.query.from;
    if (req.query.to) filter.createdAt.$lte = new Date(new Date(req.query.to).getTime() + 24 * 60 * 60 * 1000 - 1);
  }
  const rx = searchRegex(req.query.q);
  if (rx) filter.$or = [{ summary: rx }, { actorName: rx }];
  const p = getPagination(req.query, { defaultLimit: 30 });
  const [items, total, actions] = await Promise.all([
    AuditLog.find(filter).sort({ createdAt: -1 }).skip(p.skip).limit(p.limit).lean(),
    AuditLog.countDocuments(filter),
    AuditLog.distinct('action'),
  ]);
  res.json({ ...pageResult(items, total, p), actions: actions.sort() });
});

/* ----------------------------- Profile ----------------------------- */

exports.updateProfile = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id);
  if (req.body.email !== undefined) user.email = req.body.email;
  if (req.body.phone !== undefined) user.phone = req.body.phone;
  await user.save();
  res.json(user);
});

exports.uploadAvatar = asyncHandler(async (req, res) => {
  if (!req.file) throw ApiError.badRequest('Please choose a photo.');
  const user = await User.findById(req.user._id);
  const old = user.avatar?.publicId;
  user.avatar = await uploadImage(req.file, 'avatars');
  await user.save();
  if (old) await deleteImage(old);
  res.json(user);
});

/* ----------------------------- Activation codes & subscriptions ----------------------------- */

exports.listCodes = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.status === 'used') filter.usedBy = { $exists: true };
  if (req.query.status === 'unused') filter.usedBy = { $exists: false };
  const rx = searchRegex(req.query.q);
  if (rx) filter.$or = [{ code: rx }, { batch: rx }];
  const p = getPagination(req.query, { defaultLimit: 50 });
  const [items, total] = await Promise.all([
    ActivationCode.find(filter).sort({ createdAt: -1 }).skip(p.skip).limit(p.limit).populate('usedBy', 'name regNumber').lean(),
    ActivationCode.countDocuments(filter),
  ]);
  res.json(pageResult(items, total, p));
});

exports.generateCodes = asyncHandler(async (req, res) => {
  const { count, plan, days, batch } = req.body;
  const docs = [];
  const seen = new Set();
  while (docs.length < count) {
    const code = `${randomCode(4)}-${randomCode(4)}-${randomCode(4)}`;
    if (!seen.has(code)) {
      seen.add(code);
      docs.push({ code, plan, days, batch, createdBy: req.user._id });
    }
  }
  const created = await ActivationCode.insertMany(docs, { ordered: false });
  await audit(req, { action: 'subscription.codes_generated', entity: 'ActivationCode', summary: `Generated ${created.length} activation code(s) for "${plan}" (${days} days)` });
  if (req.query.format === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="activation-codes.csv"');
    return res.send(toCsv(['code', 'plan', 'days', 'batch'], created.map((c) => [c.code, c.plan, c.days, c.batch || ''])));
  }
  return res.status(201).json({ created: created.length, codes: created.map((c) => c.code) });
});

exports.listSubscriptions = asyncHandler(async (req, res) => {
  const p = getPagination(req.query);
  const [items, total] = await Promise.all([
    Subscription.find().sort({ createdAt: -1 }).skip(p.skip).limit(p.limit).populate('user', 'name regNumber').lean(),
    Subscription.countDocuments(),
  ]);
  res.json(pageResult(items, total, p));
});

exports.mySubscription = asyncHandler(async (req, res) => {
  const settings = await getSettings();
  const [active, history] = await Promise.all([
    getActiveSubscription(req.user._id),
    Subscription.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(20).lean(),
  ]);
  res.json({
    required: settings.requireSubscription,
    active,
    history,
    plans: settings.plans,
    onlinePayment: config.paystack.enabled,
  });
});

exports.redeemCode = asyncHandler(async (req, res) => {
  const code = await ActivationCode.findOneAndUpdate(
    { code: req.body.code, usedBy: { $exists: false } },
    { $set: { usedBy: req.user._id, usedAt: new Date() } },
    { new: true }
  );
  if (!code) throw ApiError.badRequest('This activation code is not valid or has already been used. Check it and try again.');
  const sub = await grantSubscription(req.user._id, { plan: code.plan, days: code.days, source: 'code', reference: `code:${code.code}` });
  await audit(req, { action: 'subscription.redeem', entity: 'Subscription', entityId: sub._id, summary: `${req.user.name} redeemed an activation code (${code.days} days)` });
  res.json({ message: `Done. Your subscription is active until ${sub.endsAt.toDateString()}.`, subscription: sub });
});

exports.paystackInitialize = asyncHandler(async (req, res) => {
  const settings = await getSettings();
  const plan = settings.plans.find((p) => p.code === req.body.plan);
  if (!plan) throw ApiError.badRequest('This plan does not exist.');
  const reference = `CBT-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  await Subscription.create({
    user: req.user._id,
    plan: plan.name,
    source: 'paystack',
    reference,
    amountKobo: plan.amountKobo,
    endsAt: new Date(),
    status: 'pending',
  });
  const email = req.user.email || `${req.user.regNumber.toLowerCase().replace(/[^a-z0-9]/g, '')}@students.invalid`;
  const data = await paystack.initializeTransaction({
    email,
    amountKobo: plan.amountKobo,
    reference,
    callbackUrl: `${config.clientUrl}/student/subscription?reference=${reference}`,
    metadata: { userId: String(req.user._id), plan: plan.code },
  });
  res.json({ authorizationUrl: data.authorization_url, reference });
});

/** Activates a pending Paystack subscription once. Called from verify and from the webhook. */
async function activatePaystack(reference, verified) {
  const pending = await Subscription.findOne({ reference, source: 'paystack' });
  if (!pending) return null;
  if (pending.status === 'active') return pending;
  if (verified.status !== 'success' || verified.amount < pending.amountKobo) {
    pending.status = 'failed';
    await pending.save();
    return pending;
  }
  const settings = await getSettings();
  const plan = settings.plans.find((p) => p.name === pending.plan);
  const days = plan?.days || 30;
  const current = await getActiveSubscription(pending.user);
  const startsAt = current ? new Date(current.endsAt) : new Date();
  const updated = await Subscription.findOneAndUpdate(
    { _id: pending._id, status: 'pending' },
    { $set: { status: 'active', startsAt, endsAt: new Date(startsAt.getTime() + days * 86400000) } },
    { new: true }
  );
  if (updated) {
    await notifyUsers([pending.user], { type: 'subscription', title: 'Payment received', message: `Your subscription is active until ${updated.endsAt.toDateString()}.`, link: '/student/subscription' });
  }
  return updated || pending;
}

exports.paystackVerify = asyncHandler(async (req, res) => {
  const reference = String(req.query.reference || '');
  const sub = await Subscription.findOne({ reference, user: req.user._id });
  if (!sub) throw ApiError.notFound('This payment was not found.');
  const verified = await paystack.verifyTransaction(reference);
  const result = await activatePaystack(reference, verified);
  res.json({ status: result.status, subscription: result });
});

exports.paystackWebhook = async (req, res) => {
  try {
    if (!paystack.isValidSignature(req.body, req.headers['x-paystack-signature'])) return res.status(401).end();
    const event = JSON.parse(req.body.toString('utf8'));
    if (event.event === 'charge.success' && event.data?.reference) {
      await activatePaystack(event.data.reference, event.data);
    }
    return res.status(200).end();
  } catch (err) {
    return res.status(200).end();
  }
};
