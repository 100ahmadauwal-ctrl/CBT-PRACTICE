const mongoose = require('mongoose');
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

module.exports = mongoose.model('StudentSubjectCombination', combinationSchema);
