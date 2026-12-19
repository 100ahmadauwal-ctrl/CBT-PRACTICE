const mongoose = require('mongoose');

const planSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, trim: true, lowercase: true },
    name: { type: String, required: true, trim: true },
    amountKobo: { type: Number, required: true, min: 0 },
    days: { type: Number, required: true, min: 1 },
  },
  { _id: false }
);

const settingSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'global', unique: true },
    schoolName: { type: String, default: 'JAMB CBT Practice', trim: true, maxlength: 120 },
    schoolShortName: { type: String, default: 'CBT', trim: true, maxlength: 20 },
    motto: { type: String, default: 'Knowledge and Service', trim: true, maxlength: 120 },
    address: { type: String, default: '', trim: true, maxlength: 300 },
    logo: { url: String, publicId: String },
    emailNotifications: { type: Boolean, default: false },
    requireSubscription: { type: Boolean, default: false },
    plans: {
      type: [planSchema],
      default: () => [
        { code: 'term', name: 'One term (4 months)', amountKobo: 250000, days: 120 },
        { code: 'session', name: 'Full session (12 months)', amountKobo: 600000, days: 365 },
      ],
    },
    examDefaults: {
      englishQuestions: { type: Number, default: 40 },
      otherQuestions: { type: Number, default: 40 },
      durationMinutes: { type: Number, default: 120 },
      releaseDelayMinutes: { type: Number, default: 60 },
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Setting', settingSchema);
