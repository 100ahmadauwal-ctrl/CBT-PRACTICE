const mongoose = require('mongoose');
const { watchModel } = require('../services/memoryCache');
const caches = require('../services/caches');
const { SUBJECTS_PER_STUDENT } = require('../utils/constants');

const { ObjectId } = mongoose.Schema.Types;

const combinationSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: 'User', required: true, unique: true },
    subjects: {
      type: [{ type: ObjectId, ref: 'Subject' }],
      validate: {
        validator: (v) => Array.isArray(v) && v.length === SUBJECTS_PER_STUDENT,
        message: `A student must have exactly ${SUBJECTS_PER_STUDENT} subjects.`,
      },
    },
    updatedBy: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

combinationSchema.index({ subjects: 1 });

// The cache is keyed by student, not by this document's id, so any change clears it
watchModel(combinationSchema, () => caches.combos.clear());

module.exports = mongoose.model('StudentSubjectCombination', combinationSchema);
