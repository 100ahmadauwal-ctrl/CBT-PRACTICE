const mongoose = require('mongoose');

const { ObjectId } = mongoose.Schema.Types;

const bookmarkSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: 'User', required: true },
    question: { type: ObjectId, ref: 'Question', required: true },
    subject: { type: ObjectId, ref: 'Subject' },
    note: { type: String, trim: true, maxlength: 500 },
  },
  { timestamps: true }
);

bookmarkSchema.index({ student: 1, question: 1 }, { unique: true });
bookmarkSchema.index({ student: 1, createdAt: -1 });

module.exports = mongoose.model('Bookmark', bookmarkSchema);
