const mongoose = require('mongoose');

const { ObjectId } = mongoose.Schema.Types;

const practiceAttemptSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: 'User', required: true },
    mode: { type: String, enum: ['practice', 'mock'], required: true },
    subjects: [{ type: ObjectId, ref: 'Subject' }],
    topic: { type: ObjectId, ref: 'Topic' },
    year: Number,
    // Past papers written: the year of each subject, and how many questions came from it.
    // A year with fewer questions in the bank than the JAMB length is completed from other years.
    papers: [
      { _id: false, subject: { type: ObjectId, ref: 'Subject' }, year: Number, fromYear: Number, fromOtherYears: Number },
    ],
    questions: [
      {
        _id: false,
        question: { type: ObjectId, ref: 'Question', required: true },
        subject: { type: ObjectId, ref: 'Subject' },
        topic: { type: ObjectId, ref: 'Topic' },
        answer: String,
        correct: Boolean,
        answeredAt: Date,
      },
    ],
    durationMinutes: Number,
    startedAt: { type: Date, default: Date.now },
    expiresAt: Date,
    submittedAt: Date,
    status: { type: String, enum: ['in_progress', 'submitted'], default: 'in_progress' },
    total: { type: Number, default: 0 },
    answeredCount: { type: Number, default: 0 },
    correctCount: { type: Number, default: 0 },
    // Mock: sum of per-subject scores out of 100 each. Practice: percentage.
    score: { type: Number, default: 0 },
    maxScore: { type: Number, default: 100 },
    subjectScores: [
      { _id: false, subject: { type: ObjectId, ref: 'Subject' }, correct: Number, total: Number, score: Number },
    ],
  },
  { timestamps: true }
);

practiceAttemptSchema.index({ student: 1, createdAt: -1 });
practiceAttemptSchema.index({ status: 1, mode: 1, expiresAt: 1 });
practiceAttemptSchema.index({ submittedAt: -1 });
// A student's finished sessions, newest first (history, analytics)
practiceAttemptSchema.index({ student: 1, status: 1, submittedAt: -1 });

module.exports = mongoose.model('PracticeAttempt', practiceAttemptSchema);
