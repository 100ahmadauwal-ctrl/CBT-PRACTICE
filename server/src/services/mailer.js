const nodemailer = require('nodemailer');
const config = require('../config/env');

let transporter = null;

function getTransporter() {
  if (!config.smtp.enabled) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.secure,
      auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
    });
  }
  return transporter;
}

const isMailConfigured = () => config.smtp.enabled;

/** Sends an email, or prints it to the server log when SMTP is not configured. */
async function sendMail({ to, subject, text, html }) {
  const t = getTransporter();
  if (!t) {
    if (!config.isTest) {
      // eslint-disable-next-line no-console
      console.log(`[mail] SMTP not configured. Would send to ${to}: ${subject}\n${text}`);
    }
    return { skipped: true };
  }
  return t.sendMail({ from: config.smtp.from, to, subject, text, html });
}

module.exports = { sendMail, isMailConfigured };
