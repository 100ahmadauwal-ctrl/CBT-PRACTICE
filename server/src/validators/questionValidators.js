const { z, objectId, optionalId, listQuery } = require('./common');
const { DIFFICULTIES, QUESTION_STATUSES } = require('../utils/constants');

const required = (label, max) => z.string().trim().min(1, `Enter ${label}.`).max(max);
const year = z.preprocess(
  (v) => (v === '' || v === null ? undefined : v),
  z.coerce.number().int().min(1978, 'Enter a year from 1978.').max(2100).optional()
);

const questionBody = z.object({
  subject: objectId,
  topic: optionalId,
  text: required('the question', 10000),
  options: z.object({
    A: required('option A', 2000),
    B: required('option B', 2000),
    C: required('option C', 2000),
    D: required('option D', 2000),
  }),
  correctAnswer: z.enum(['A', 'B', 'C', 'D'], { errorMap: () => ({ message: 'Choose the correct option.' }) }),
  explanation: z.string().trim().max(5000).optional().default(''),
  year,
  difficulty: z.enum(DIFFICULTIES).default('medium'),
  // true: kept for live exams only. Questions added by staff or the admin are exam questions unless marked for practice.
  examOnly: z.boolean().optional().default(true),
  image: z.object({ url: z.string().max(500), publicId: z.string().max(300) }).nullable().optional(),
});

const listQuestions = listQuery.extend({
  subject: optionalId,
  topic: optionalId,
  status: z.enum(QUESTION_STATUSES).optional(),
  difficulty: z.enum(DIFFICULTIES).optional(),
  year: year,
  mine: z.enum(['true', 'false']).optional(),
  pool: z.enum(['exam', 'practice']).optional(),
});

const rejectQuestion = z.object({ reason: z.string().trim().max(500).optional().default('') });

const bulkIds = z.object({ ids: z.array(objectId).min(1, 'Select at least one question.').max(500) });

module.exports = { questionBody, listQuestions, rejectQuestion, bulkIds };
