const { ZodError } = require('zod');
const multer = require('multer');
const ApiError = require('../utils/ApiError');
const config = require('../config/env');

const FIELD_LABELS = {
  regNumber: 'registration number / username',
  email: 'email address',
  name: 'name',
  code: 'code',
  reference: 'reference',
};

function notFound(req, res) {
  res.status(404).json({ message: 'This address does not exist on the server.' });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (err instanceof ZodError) {
    const errors = err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    return res.status(400).json({
      message: errors.length === 1 ? errors[0].message : 'Please correct the highlighted fields.',
      errors,
    });
  }
  if (err instanceof ApiError) {
    return res.status(err.status).json({ message: err.message, code: err.code, errors: err.errors, details: err.details });
  }
  if (err instanceof multer.MulterError) {
    const message =
      err.code === 'LIMIT_FILE_SIZE' ? 'That file is too large. Please choose a smaller file.' : 'The file could not be uploaded.';
    return res.status(400).json({ message });
  }
  if (err.name === 'CastError') {
    return res.status(400).json({ message: 'The record you asked for has an invalid id.' });
  }
  if (err.code === 11000) {
    const field = Object.keys(err.keyValue || err.keyPattern || {})[0];
    const label = FIELD_LABELS[field] || field || 'value';
    return res.status(409).json({ message: `Another record already uses this ${label}.`, errors: [{ path: field, message: 'Already in use' }] });
  }
  if (err.name === 'ValidationError') {
    const errors = Object.values(err.errors).map((e) => ({ path: e.path, message: e.message }));
    return res.status(400).json({ message: errors[0]?.message || 'Some details are not valid.', errors });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'The request could not be read.' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ message: 'The request is too large.' });
  }

  if (!config.isTest) {
    // eslint-disable-next-line no-console
    console.error(err);
  }
  return res.status(500).json({ message: 'Something went wrong on our side. Please try again in a moment.' });
}

module.exports = { notFound, errorHandler };
