const Notification = require('../models/Notification');
const User = require('../models/User');
const { getSettings } = require('./settingsService');
const { sendMail, isMailConfigured } = require('./mailer');
const config = require('../config/env');

/**
 * Creates in-app notifications and, when enabled in settings, sends emails.
 */
async function notifyUsers(userIds, { type, title, message, link }, { email = false } = {}) {
  const ids = [...new Set((userIds || []).map(String))];
  if (!ids.length) return 0;

  await Notification.insertMany(ids.map((user) => ({ user, type, title, message, link })), { ordered: false });

  if (email) {
    const settings = await getSettings();
    if (settings.emailNotifications && isMailConfigured()) {
      const users = await User.find({ _id: { $in: ids }, email: { $type: 'string' } }).select('name email').lean();
      const url = link ? `${config.clientUrl}${link}` : config.clientUrl;
      users.forEach((u) => {
        sendMail({
          to: u.email,
          subject: `${settings.schoolName}: ${title}`,
          text: `Dear ${u.name},\n\n${message}\n\nOpen: ${url}\n\n${settings.schoolName}`,
        }).catch(() => {});
      });
    }
  }
  return ids.length;
}

module.exports = { notifyUsers };
