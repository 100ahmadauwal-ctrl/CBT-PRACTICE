const mongoose = require('mongoose');

const { ObjectId } = mongoose.Schema.Types;

const announcementSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 150 },
    body: { type: String, required: true, trim: true, maxlength: 5000 },
    // everyone | students | staff | classes (selected classes only)
    audience: { type: String, enum: ['everyone', 'students', 'staff', 'classes'], default: 'everyone' },
    classes: [{ type: ObjectId, ref: 'Class' }],
    pinned: { type: Boolean, default: false },
    author: { type: ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

announcementSchema.index({ audience: 1, createdAt: -1 });
announcementSchema.index({ classes: 1 });

module.exports = mongoose.model('Announcement', announcementSchema);
