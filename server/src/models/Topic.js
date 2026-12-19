const mongoose = require('mongoose');

const topicSchema = new mongoose.Schema(
  {
    subject: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
  },
  { timestamps: true }
);

topicSchema.index({ subject: 1, name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });

module.exports = mongoose.model('Topic', topicSchema);
