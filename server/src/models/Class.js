const mongoose = require('mongoose');
const { watchModel } = require('../services/memoryCache');
const caches = require('../services/caches');

const classSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    session: { type: String, trim: true, maxlength: 20 },
    description: { type: String, trim: true, maxlength: 300 },
  },
  { timestamps: true }
);

classSchema.index({ name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });

// Keep the in-memory caches in step with changes made through this server
watchModel(classSchema, () => caches.classes.clear());

module.exports = mongoose.model('Class', classSchema);
