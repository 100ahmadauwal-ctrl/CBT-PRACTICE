const mongoose = require('mongoose');

/**
 * A named collection of live-exam questions, e.g. "SS3 First Term 2026" or "Mock UTME set B".
 * A bank can hold questions of any subject. When setting an exam the admin chooses, per subject,
 * which bank (and which topics) the questions are drawn from. Practice questions are never in a bank.
 */
const questionBankSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    description: { type: String, trim: true, maxlength: 300, default: '' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

questionBankSchema.index({ name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });

module.exports = mongoose.model('QuestionBank', questionBankSchema);
