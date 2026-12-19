const jwt = require('jsonwebtoken');
const config = require('../config/env');

const ACCESS_COOKIE = 'access_token';
const REFRESH_COOKIE = 'refresh_token';
const REFRESH_PATH = '/api/auth';

function signAccessToken(user) {
  return jwt.sign(
    { sub: String(user._id), role: user.role, tv: user.tokenVersion || 0, sid: user.activeSessionId },
    config.jwt.accessSecret,
    { expiresIn: `${config.jwt.accessTtlMinutes}m` }
  );
}

function signRefreshToken(user) {
  return jwt.sign(
    { sub: String(user._id), tv: user.tokenVersion || 0, sid: user.activeSessionId, typ: 'refresh' },
    config.jwt.refreshSecret,
    { expiresIn: `${config.jwt.refreshTtlDays}d` }
  );
}

function verifyRefreshToken(token) {
  const payload = jwt.verify(token, config.jwt.refreshSecret);
  if (payload.typ !== 'refresh') throw new Error('Wrong token type');
  return payload;
}

const baseCookie = () => ({ httpOnly: true, secure: config.cookieSecure, sameSite: 'lax' });

/** `user` must be loaded with +tokenVersion +activeSessionId */
function setAuthCookies(res, user) {
  res.cookie(ACCESS_COOKIE, signAccessToken(user), {
    ...baseCookie(),
    path: '/',
    maxAge: config.jwt.accessTtlMinutes * 60 * 1000,
  });
  res.cookie(REFRESH_COOKIE, signRefreshToken(user), {
    ...baseCookie(),
    path: REFRESH_PATH,
    maxAge: config.jwt.refreshTtlDays * 24 * 60 * 60 * 1000,
  });
}

function clearAuthCookies(res) {
  res.clearCookie(ACCESS_COOKIE, { ...baseCookie(), path: '/' });
  res.clearCookie(REFRESH_COOKIE, { ...baseCookie(), path: REFRESH_PATH });
}

module.exports = {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  setAuthCookies,
  clearAuthCookies,
};
