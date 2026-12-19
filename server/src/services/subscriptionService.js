const Subscription = require('../models/Subscription');

async function getActiveSubscription(userId) {
  return Subscription.findOne({ user: userId, status: 'active', endsAt: { $gt: new Date() } })
    .sort({ endsAt: -1 })
    .lean();
}

async function hasActiveSubscription(userId) {
  return Boolean(await getActiveSubscription(userId));
}

/** Adds days on top of any current subscription so early renewals are not wasted. */
async function grantSubscription(userId, { plan, days, source, reference, amountKobo = 0 }) {
  const current = await getActiveSubscription(userId);
  const startsAt = current ? new Date(current.endsAt) : new Date();
  const endsAt = new Date(startsAt.getTime() + days * 24 * 60 * 60 * 1000);
  return Subscription.create({ user: userId, plan, source, reference, amountKobo, startsAt, endsAt, status: 'active' });
}

module.exports = { getActiveSubscription, hasActiveSubscription, grantSubscription };
