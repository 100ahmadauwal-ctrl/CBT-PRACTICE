const ApiError = require('../utils/ApiError');
const { getSettings } = require('../services/settingsService');
const { hasActiveSubscription } = require('../services/subscriptionService');
const { ROLES } = require('../utils/constants');

// Practice and mock exams can be put behind a subscription by the admin.
// Exams set by the school are always free for the students they target.
async function requireSubscription(req, res, next) {
  try {
    if (req.user.role !== ROLES.STUDENT) return next();
    const settings = await getSettings();
    if (!settings.requireSubscription) return next();
    if (await hasActiveSubscription(req.user._id)) return next();
    throw ApiError.paymentRequired(
      'Practice needs an active subscription. Enter an activation code or pay online on the Subscription page.',
      { code: 'SUBSCRIPTION_REQUIRED' }
    );
  } catch (err) {
    return next(err);
  }
}

module.exports = { requireSubscription };
