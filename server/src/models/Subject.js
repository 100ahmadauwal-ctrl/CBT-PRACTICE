const mongoose = require('mongoose');
const { watchModel } = require('../services/memoryCache');
const caches = require('../services/caches');

const subjectSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    code: { type: String, required: true, trim: true, uppercase: true, maxlength: 10 },
    // Use of English is compulsory for every candidate
    isCompulsory: { type: Boolean, default: false },
    active: { type: Boolean, default: true },
    description: { type: String, trim: true, maxlength: 300 },
  },
  { timestamps: true }
);

subjectSchema.index({ name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });
subjectSchema.index({ code: 1 }, { unique: true });

// Keep the in-memory caches in step with changes made through this server
watchModel(subjectSchema, () => caches.subjects.clear());

module.exports = mongoose.model('Subject', subjectSchema);
