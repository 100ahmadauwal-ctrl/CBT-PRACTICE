const mongoose = require('mongoose');
const Subject = require('../models/Subject');
const StudentSubjectCombination = require('../models/StudentSubjectCombination');
const ApiError = require('../utils/ApiError');
const { audit } = require('./auditService');
const { SUBJECTS_PER_STUDENT } = require('../utils/constants');

/** Returns the student's subject ids as strings ([] when none assigned). */
async function getStudentSubjectIds(studentId) {
  const combo = await StudentSubjectCombination.findOne({ student: studentId }).select('subjects').lean();
  return combo ? combo.subjects.map(String) : [];
}

async function getStudentSubjects(studentId) {
  const combo = await StudentSubjectCombination.findOne({ student: studentId })
    .populate('subjects', 'name code isCompulsory')
    .lean();
  if (!combo) return [];
  // Compulsory subject (English) first, then alphabetical
  return combo.subjects.sort((a, b) => Number(b.isCompulsory) - Number(a.isCompulsory) || a.name.localeCompare(b.name));
}

/**
 * Normalises a list of subject ids into a valid combination:
 * adds the compulsory subject if missing and checks there are exactly four active subjects.
 */
async function normaliseCombination(subjectIds) {
  const compulsory = await Subject.findOne({ isCompulsory: true, active: true }).select('_id name').lean();
  const ids = new Set(subjectIds.map(String));
  if (compulsory) ids.add(String(compulsory._id));

  if (ids.size !== SUBJECTS_PER_STUDENT) {
    throw ApiError.badRequest(
      compulsory
        ? `Choose exactly ${SUBJECTS_PER_STUDENT - 1} subjects in addition to ${compulsory.name}.`
        : `Choose exactly ${SUBJECTS_PER_STUDENT} subjects.`
    );
  }
  const list = [...ids];
  if (!list.every((id) => mongoose.isValidObjectId(id))) throw ApiError.badRequest('One of the subjects is not valid.');
  const found = await Subject.find({ _id: { $in: list }, active: true }).select('_id name').lean();
  if (found.length !== list.length) throw ApiError.badRequest('One of the chosen subjects does not exist or is inactive.');
  return { ids: list, subjects: found };
}

/**
 * Sets a student's combination and writes an audit entry describing the change.
 */
async function setCombination(student, subjectIds, { req, normalised } = {}) {
  const { ids, subjects } = normalised || (await normaliseCombination(subjectIds));
  const existing = await StudentSubjectCombination.findOne({ student: student._id }).populate('subjects', 'name').lean();
  const before = existing ? existing.subjects.map((s) => s.name).sort() : [];
  const after = subjects.map((s) => s.name).sort();

  await StudentSubjectCombination.findOneAndUpdate(
    { student: student._id },
    { $set: { subjects: ids, updatedBy: req?.user?._id } },
    { upsert: true, new: true, runValidators: true }
  );

  if (before.join('|') !== after.join('|')) {
    await audit(req, {
      action: 'combination.update',
      entity: 'StudentSubjectCombination',
      entityId: student._id,
      summary: before.length
        ? `Changed subjects for ${student.name} (${student.regNumber}) from ${before.join(', ')} to ${after.join(', ')}`
        : `Assigned subjects to ${student.name} (${student.regNumber}): ${after.join(', ')}`,
      meta: { before, after },
    });
  }
  return { before, after };
}

module.exports = { getStudentSubjectIds, getStudentSubjects, normaliseCombination, setCombination };
