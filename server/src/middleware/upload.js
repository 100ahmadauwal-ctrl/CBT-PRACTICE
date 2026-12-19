const multer = require('multer');
const ApiError = require('../utils/ApiError');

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

module.exports = { imageUpload, sheetUpload };
