const mongoose = require('mongoose');

const { ObjectId } = mongoose.Schema.Types;

const activationCodeSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    plan: { type: String, required: true, trim: true },
    days: { type: Number, required: true, min: 1, max: 730 },
    batch: { type: String, trim: true, maxlength: 60 },
    createdBy: { type: ObjectId, ref: 'User' },
    usedBy: { type: ObjectId, ref: 'User' },
    usedAt: Date,
  },
  { timestamps: true }
);

activationCodeSchema.index({ usedBy: 1, createdAt: -1 });

module.exports = mongoose.model('ActivationCode', activationCodeSchema);
