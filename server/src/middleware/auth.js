const jwt = require('jsonwebtoken');
const config = require('../config/env');
const { getAuthUser } = require('../services/refData');
const ApiError = require('../utils/ApiError');
const { ROLES } = require('../utils/constants');

function readAccessToken(req) {
  if (req.cookies && req.cookies.access_token) return req.cookies.access_token;
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) return header.slice(7);
  return null;
}

/**
 * Verifies the access token and loads the user (a shared, read-only document: never modify or save req.user).
 * Students are limited to one active login: a new login elsewhere ends older sessions.
 * Users who still have the default password may only reach the password-change endpoints.
 */
function authenticate({ allowPendingPasswordChange = false } = {}) {
  return async (req, res, next) => {
    try {
      const token = readAccessToken(req);
      if (!token) throw ApiError.unauthorized();

      let payload;
      try {
        payload = jwt.verify(token, config.jwt.accessSecret);
      } catch (e) {
        throw ApiError.unauthorized('Your session has expired. Please log in again.', { code: 'TOKEN_EXPIRED' });
      }

      // Cached for a few seconds; cleared at once when the user changes (new login, password, suspension)
      const user = await getAuthUser(payload.sub);
      if (!user) throw ApiError.unauthorized('This account no longer exists.', { code: 'SESSION_ENDED' });
      if (user.tokenVersion !== payload.tv) {
        throw ApiError.unauthorized('Your session has ended. Please log in again.', { code: 'SESSION_ENDED' });
      }
      if (user.role === ROLES.STUDENT && user.activeSessionId && payload.sid !== user.activeSessionId) {
        throw ApiError.unauthorized('You logged in on another computer, so this session was closed.', {
          code: 'SESSION_REPLACED',
        });
      }
      if (user.status !== 'active') {
        throw ApiError.forbidden('Your account has been suspended. Please see the school administrator.', {
          code: 'ACCOUNT_SUSPENDED',
        });
      }
      if (user.mustChangePassword && !allowPendingPasswordChange) {
        throw ApiError.forbidden('Please change your password before you continue.', {
          code: 'PASSWORD_CHANGE_REQUIRED',
        });
      }
      req.user = user;
      next();
    } catch (err) {
      next(err);
    }
  };
}

function authorize(...roles) {
  return (req, res, next) => {
    if (!req.user) return next(ApiError.unauthorized());
    if (!roles.includes(req.user.role)) return next(ApiError.forbidden());
    return next();
  };
}

module.exports = {
  authenticate,
  requireAuth: authenticate(),
  requireAuthAllowPasswordChange: authenticate({ allowPendingPasswordChange: true }),
  authorize,
  readAccessToken,
};
