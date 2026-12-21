const mongoose = require('mongoose');

const { ObjectId } = mongoose.Schema.Types;

const examSubjectSchema = new mongoose.Schema(
  {
    subject: { type: ObjectId, ref: 'Subject', required: true },
    questionCount: { type: Number, required: true, min: 1, max: 100 },
    // Where random questions are drawn from: one exam bank (none = every exam question of the subject)
    bank: { type: ObjectId, ref: 'QuestionBank' },
    // Only these topics (none = all topics). The questions are spread evenly across them.
    topics: [{ type: ObjectId, ref: 'Topic' }],
    // The fixed question set for this subject. Picked by hand, or drawn at random
    // from the bank when the exam is published. Each student sees it in their own order.
    questions: [{ type: ObjectId, ref: 'Question' }],
  },
  { _id: false }
);

const examSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 150 },
    instructions: { type: String, trim: true, maxlength: 3000, default: '' },
    subjects: { type: [examSubjectSchema], validate: (v) => v.length > 0 },
    durationMinutes: { type: Number, required: true, min: 5, max: 360, default: 120 },
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
    targets: {
      classes: [{ type: ObjectId, ref: 'Class' }],
      students: [{ type: ObjectId, ref: 'User' }],
    },
    questionSource: { type: String, enum: ['random', 'manual'], default: 'random' },
    shuffleQuestions: { type: Boolean, default: true },
    shuffleOptions: { type: Boolean, default: true },
    status: { type: String, enum: ['draft', 'published'], default: 'draft', index: true },
    releaseMode: { type: String, enum: ['auto', 'manual'], default: 'auto' },
    releaseDelayMinutes: { type: Number, default: 60, min: 0 },
    releaseAt: Date,
    released: { type: Boolean, default: false },
    releasedAt: Date,
    releasedClasses: [{ type: ObjectId, ref: 'Class' }],
    // Set once the scheduled job has released results, so an un-release is not undone by the job
    autoReleasedAt: Date,
    allowReview: { type: Boolean, default: false },
    // Malpractice rules
    // After this many warnings (leaving the screen, copying, printing...) the script is submitted. 0 = never.
    maxViolations: { type: Number, min: 0, max: 50, default: 5 },
    // The questions stay hidden unless the browser is in full screen (where the device supports it)
    requireFullscreen: { type: Boolean, default: true },
    // Camera photos at random times and at each warning; turning the camera off hides the questions
    requireCamera: { type: Boolean, default: true },
    // Listen for talking and noise; short recordings are kept as evidence
    monitorNoise: { type: Boolean, default: true },
    // Optional code read out by the invigilator at the venue; needed to start or resume the exam
    accessCode: { type: String, trim: true, uppercase: true, maxlength: 20, default: '', select: false },
    closedAt: Date,
    createdBy: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

examSchema.index({ status: 1, startAt: 1, endAt: 1 });
examSchema.index({ 'targets.classes': 1 });
examSchema.index({ 'targets.students': 1 });
examSchema.index({ releaseMode: 1, released: 1, releaseAt: 1 });

examSchema.methods.computeReleaseAt = function computeReleaseAt() {
  this.releaseAt =
    this.releaseMode === 'auto'
      ? new Date(new Date(this.endAt).getTime() + (this.releaseDelayMinutes || 0) * 60000)
      : undefined;
  return this.releaseAt;
};

module.exports = mongoose.model('Exam', examSchema);
