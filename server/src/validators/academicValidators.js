const { z, objectId, optionalId, listQuery } = require('./common');

const optionalText = (max) => z.union([z.literal(''), z.string().trim().max(max)]).optional();

const classBody = z.object({
  name: z.string().trim().min(1, 'Enter a class name.').max(60),
  session: optionalText(20),
  description: optionalText(300),
});

const subjectBody = z.object({
  name: z.string().trim().min(2, 'Enter the subject name.').max(80),
  code: z.string().trim().regex(/^[A-Za-z]{2,10}$/, 'The code should be 2 to 10 letters, e.g. MTH.'),
  isCompulsory: z.boolean().optional(),
  active: z.boolean().optional(),
  description: optionalText(300),
});

const topicBody = z.object({
  subject: objectId,
  name: z.string().trim().min(2, 'Enter the topic name.').max(120),
});

const topicUpdate = z.object({ name: z.string().trim().min(2, 'Enter the topic name.').max(120) });

const topicQuery = z.object({ subject: optionalId });

const setCombination = z.object({
  subjects: z.array(objectId).min(3, 'Choose three subjects in addition to Use of English.').max(4),
});

const bulkCombination = z.object({
  classId: objectId,
  subjects: z.array(objectId).min(3, 'Choose three subjects in addition to Use of English.').max(4),
  onlyMissing: z.boolean().default(false),
});

const combinationQuery = listQuery.extend({
  class: optionalId,
  missing: z.enum(['true', 'false']).optional(),
});

module.exports = { classBody, subjectBody, topicBody, topicUpdate, topicQuery, setCombination, bulkCombination, combinationQuery };
