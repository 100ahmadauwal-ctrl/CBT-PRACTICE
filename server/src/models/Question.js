const mongoose = require('mongoose');
const { watchModel } = require('../services/memoryCache');
const caches = require('../services/caches');
const { OPTION_KEYS, DIFFICULTIES, QUESTION_STATUSES } = require('../utils/constants');

const { ObjectId } = mongoose.Schema.Types;
const optionText = { type: String, required: true, maxlength: 2000 };

const questionSchema = new mongoose.Schema(
  {
    subject: { type: ObjectId, ref: 'Subject', required: true },
    topic: { type: ObjectId, ref: 'Topic' },
    text: { type: String, required: true, maxlength: 10000 },
    options: {
      A: optionText,
      B: optionText,
      C: optionText,
      D: optionText,
    },
    // Never selected by default so answers cannot leak into student responses by accident
    correctAnswer: { type: String, enum: OPTION_KEYS, required: true, select: false },
    explanation: { type: String, maxlength: 5000, default: '', select: false },
    image: { url: String, publicId: String },
    year: { type: Number, min: 1978, max: 2100 },
    difficulty: { type: String, enum: DIFFICULTIES, default: 'medium' },
    // Questions kept for set exams only: never shown in practice or mock mode
    examOnly: { type: Boolean, default: false },
    // The named exam bank this question is kept in (exam questions only); none = the general exam pool
    bank: { type: ObjectId, ref: 'QuestionBank' },
    status: { type: String, enum: QUESTION_STATUSES, default: 'pending' },
    rejectionReason: { type: String, maxlength: 500 },
    createdBy: { type: ObjectId, ref: 'User' },
    approvedBy: { type: ObjectId, ref: 'User' },
    approvedAt: Date,
  },
  { timestamps: true }
);

questionSchema.index({ subject: 1, status: 1, examOnly: 1 });
questionSchema.index({ subject: 1, topic: 1, year: 1 });
questionSchema.index({ createdBy: 1, status: 1 });
questionSchema.index({ subject: 1, examOnly: 1, status: 1, bank: 1, topic: 1 });
questionSchema.index({ status: 1, createdAt: -1 });

// Keep the in-memory caches in step with changes made through this server
watchModel(questionSchema, (id) => {
  if (id) caches.questions.delete(id);
  else caches.questions.clear();
  caches.practiceStats.clear();
});

module.exports = mongoose.model('Question', questionSchema);
