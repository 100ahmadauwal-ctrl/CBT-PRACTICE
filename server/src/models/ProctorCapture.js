const mongoose = require('mongoose');
const { CAPTURE_KINDS, CAPTURE_REASONS, CAPTURE_RETENTION_DAYS } = require('../utils/constants');

const { ObjectId } = mongoose.Schema.Types;

/**
 * A camera photo or short microphone recording taken during a set exam, kept as evidence
 * for the exam officer. Deleted automatically after CAPTURE_RETENTION_DAYS.
 */
const captureSchema = new mongoose.Schema({
  exam: { type: ObjectId, ref: 'Exam', required: true },
  attempt: { type: ObjectId, ref: 'ExamAttempt', required: true },
  student: { type: ObjectId, ref: 'User', required: true },
  kind: { type: String, enum: CAPTURE_KINDS, required: true },
  reason: { type: String, enum: CAPTURE_REASONS, required: true },
  mime: { type: String, required: true },
  size: Number,
  data: { type: Buffer, required: true, select: false },
  at: { type: Date, default: Date.now },
});

captureSchema.index({ attempt: 1, at: 1 });
captureSchema.index({ exam: 1, kind: 1, at: -1 });
captureSchema.index({ at: 1 }, { expireAfterSeconds: CAPTURE_RETENTION_DAYS * 24 * 3600 });

module.exports = mongoose.model('ProctorCapture', captureSchema);
