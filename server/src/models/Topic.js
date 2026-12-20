const mongoose = require('mongoose');
const { watchModel } = require('../services/memoryCache');
const caches = require('../services/caches');

const topicSchema = new mongoose.Schema(
  {
    subject: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
  },
  { timestamps: true }
);

topicSchema.index({ subject: 1, name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });

// Keep the in-memory caches in step with changes made through this server
watchModel(topicSchema, () => {
  caches.topics.clear();
  caches.practiceStats.clear();
});

module.exports = mongoose.model('Topic', topicSchema);
