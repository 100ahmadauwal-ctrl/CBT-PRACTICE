const multer = require('multer');
const ApiError = require('../utils/ApiError');
const { CAPTURE_TYPES, CAPTURE_MAX_BYTES } = require('../utils/constants');

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const SHEET_EXT = /\.(csv|xlsx)$/i;

const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (IMAGE_TYPES.includes(file.mimetype)) return cb(null, true);
    return cb(ApiError.badRequest('Please upload a JPG, PNG, WEBP or GIF image.'));
  },
});

const sheetUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (SHEET_EXT.test(file.originalname)) return cb(null, true);
    return cb(ApiError.badRequest('Please upload a .csv or .xlsx file.'));
  },
});

// Exam camera photos and noise recordings. Browsers add codec details (audio/webm;codecs=opus).
const captureUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: CAPTURE_MAX_BYTES, files: 1, fields: 5 },
  fileFilter: (req, file, cb) => {
    file.mimetype = String(file.mimetype).split(';')[0].trim().toLowerCase();
    if (CAPTURE_TYPES.includes(file.mimetype)) return cb(null, true);
    return cb(ApiError.badRequest('Unsupported photo or recording type.'));
  },
});

module.exports = { imageUpload, sheetUpload, captureUpload };
