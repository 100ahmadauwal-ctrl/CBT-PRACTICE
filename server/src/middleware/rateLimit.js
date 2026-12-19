const rateLimit = require('express-rate-limit');
const config = require('../config/env');

const skip = () => config.isTest;

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 1500,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip,
  message: { message: 'Too many requests. Please wait a few minutes and try again.' },
});

// Login and password reset: limited per IP and per account identifier
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `${req.ip}:${String(req.body?.identifier || '').toUpperCase()}`,
  message: { message: 'Too many failed attempts. Please wait 15 minutes before trying again.' },
});

module.exports = { apiLimiter, authLimiter };
