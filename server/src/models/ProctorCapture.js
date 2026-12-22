const mongoose = require('mongoose');
const { CAPTURE_KINDS, CAPTURE_REASONS, CAPTURE_RETENTION_DAYS } = require('../utils/constants');

const { ObjectId } = mongoose.Schema.Types;

/**
 * A camera photo or short microphone recording taken during a set exam, kept as evidence
 * for the exam officer. Deleted automatically by MongoDB CAPTURE_RETENTION_DAYS (14) after it was taken.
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
const RETENTION_SECONDS = CAPTURE_RETENTION_DAYS * 24 * 3600;
captureSchema.index({ at: 1 }, { expireAfterSeconds: RETENTION_SECONDS });

/**
 * MongoDB keeps the deletion time an index was first made with, so a changed CAPTURE_RETENTION_DAYS
 * is applied here, once, at server start. Returns 'ok', 'updated' or 'none' (no captures stored yet).
 */
captureSchema.statics.syncRetention = async function syncRetention() {
  const coll = this.collection;
  let indexes;
  try {
    indexes = await coll.indexes();
  } catch (err) {
    return 'none'; // the collection does not exist yet; it will get the index when created
  }
  const ttl = indexes.find((i) => i.key && Object.keys(i.key).length === 1 && i.key.at === 1);
  if (!ttl) {
    await coll.createIndex({ at: 1 }, { expireAfterSeconds: RETENTION_SECONDS });
    return 'updated';
  }
  if (ttl.expireAfterSeconds === RETENTION_SECONDS) return 'ok';
  try {
    await this.db.db.command({ collMod: coll.collectionName, index: { keyPattern: { at: 1 }, expireAfterSeconds: RETENTION_SECONDS } });
  } catch (err) {
    // A database user without the right to change indexes in place can still drop and recreate one
    await coll.dropIndex(ttl.name);
    await coll.createIndex({ at: 1 }, { expireAfterSeconds: RETENTION_SECONDS });
  }
  return 'updated';
};

module.exports = mongoose.model('ProctorCapture', captureSchema);
