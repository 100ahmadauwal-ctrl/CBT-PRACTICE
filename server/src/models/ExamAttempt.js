const mongoose = require('mongoose');

const { ObjectId } = mongoose.Schema.Types;

const attemptSchema = new mongoose.Schema(
  {
    exam: { type: ObjectId, ref: 'Exam', required: true, index: true },
    student: { type: ObjectId, ref: 'User', required: true, index: true },
    // Snapshot of the student's class when they sat the exam (used for positions)
    class: { type: ObjectId, ref: 'Class', index: true },
    subjects: [{ type: ObjectId, ref: 'Subject' }],
    questionOrder: [
      {
        _id: false,
        question: { type: ObjectId, ref: 'Question', required: true },
        subject: { type: ObjectId, ref: 'Subject', required: true },
        optionOrder: [String],
      },
    ],
    // questionId -> chosen option key (A-D, original key before shuffling)
    answers: { type: Map, of: String, default: {} },
    flagged: [{ type: ObjectId }],
    startedAt: { type: Date, required: true },
    // Server-side deadline: the single source of truth for the timer
    expiresAt: { type: Date, required: true },
    submittedAt: Date,
    lastSavedAt: Date,
    status: { type: String, enum: ['in_progress', 'submitted'], default: 'in_progress' },
    // manual: by the student; auto: time ran out; admin: closed or submitted by the exam officer; malpractice: too many warnings
    submitType: { type: String, enum: ['manual', 'auto', 'admin', 'malpractice'] },
    timeLeftSeconds: Number,
    score: { type: Number, default: 0 },
    subjectScores: [
      {
        _id: false,
        subject: { type: ObjectId, ref: 'Subject' },
        correct: Number,
        total: Number,
        score: Number,
      },
    ],
    // Rotated on every start/resume. Only the newest browser tab can save answers.
    sessionId: { type: String, select: false },
    events: [{ _id: false, type: { type: String }, at: Date, detail: String }],
    violationCount: { type: Number, default: 0 },
    // Noise and covered-camera flags (evidence for the officer, not warnings)
    flagCount: { type: Number, default: 0 },
    // Times the exam was resumed from a different browser/device or network (recorded, not counted as warnings)
    deviceChanges: { type: Number, default: 0 },
    // The administrator turned the camera or the noise recording off for this student only (e.g. a broken webcam)
    supervisionOff: {
      camera: { type: Boolean, default: false },
      microphone: { type: Boolean, default: false },
    },
    ip: String,
    userAgent: String,
  },
  { timestamps: true }
);

attemptSchema.index({ exam: 1, student: 1 }, { unique: true });
attemptSchema.index({ status: 1, expiresAt: 1 });
attemptSchema.index({ exam: 1, status: 1, class: 1, score: -1 });
// A student's submitted scripts, newest first (dashboard, results, analytics)
attemptSchema.index({ student: 1, status: 1, submittedAt: -1 });

attemptSchema.virtual('timeLeft').get(function timeLeft() {
  if (this.status === 'submitted') return this.timeLeftSeconds || 0;
  return Math.max(0, Math.round((this.expiresAt.getTime() - Date.now()) / 1000));
});

module.exports = mongoose.model('ExamAttempt', attemptSchema);
