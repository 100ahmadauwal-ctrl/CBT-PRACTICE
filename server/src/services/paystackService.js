const crypto = require('crypto');
const config = require('../config/env');
const ApiError = require('../utils/ApiError');

const BASE = 'https://api.paystack.co';

function ensureEnabled() {
  if (!config.paystack.enabled) throw ApiError.badRequest('Online payment is not set up. Please use an activation code.');
}

async function call(path, options = {}) {
  ensureEnabled();
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${config.paystack.secretKey}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.status) {
    throw ApiError.badRequest(data.message ? `Payment provider: ${data.message}` : 'The payment provider did not respond. Please try again.');
  }
  return data.data;
}

function initializeTransaction({ email, amountKobo, reference, callbackUrl, metadata }) {
  return call('/transaction/initialize', {
    method: 'POST',
    body: JSON.stringify({ email, amount: amountKobo, reference, callback_url: callbackUrl, metadata }),
  });
}

function verifyTransaction(reference) {
  return call(`/transaction/verify/${encodeURIComponent(reference)}`);
}

function isValidSignature(rawBody, signature) {
  if (!config.paystack.enabled || !signature || !rawBody) return false;
  const expected = crypto.createHmac('sha512', config.paystack.secretKey).update(rawBody).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signature));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = { initializeTransaction, verifyTransaction, isValidSignature };
