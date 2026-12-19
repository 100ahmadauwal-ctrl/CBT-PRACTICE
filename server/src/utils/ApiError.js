class ApiError extends Error {
  constructor(status, message, { code, errors, details } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.errors = errors;
    this.details = details;
  }

  static badRequest(message, opts) {
    return new ApiError(400, message, opts);
  }

  static unauthorized(message = 'Please log in to continue.', opts) {
    return new ApiError(401, message, opts);
  }

  static paymentRequired(message, opts) {
    return new ApiError(402, message, opts);
  }

  static forbidden(message = "You don't have permission to do that.", opts) {
    return new ApiError(403, message, opts);
  }

  static notFound(message = 'We could not find what you were looking for.', opts) {
    return new ApiError(404, message, opts);
  }

  static conflict(message, opts) {
    return new ApiError(409, message, opts);
  }

  static gone(message, opts) {
    return new ApiError(410, message, opts);
  }
}

module.exports = ApiError;
