const { z, objectId, optionalId } = require('./common');
const { VIOLATION_TYPES, PROCTOR_FLAG_TYPES, CAPTURE_REASONS } = require('../utils/constants');

const answersRecord = z
  .record(z.string().regex(/^[a-f\d]{24}$/i), z.union([z.enum(['A', 'B', 'C', 'D']), z.null()]))
  .default({});

const saveAnswers = z.object({
  sessionId: z.string().min(10).max(100),
  answers: answersRecord,
  flagged: z.array(objectId).max(500).optional(),
});

const examEvent = z.object({
  sessionId: z.string().min(10).max(100),
  type: z.enum([...VIOLATION_TYPES, ...PROCTOR_FLAG_TYPES]),
  detail: z.string().trim().max(200).optional(),
});

const examCapture = z.object({
  sessionId: z.string().min(10).max(100),
  reason: z.enum(CAPTURE_REASONS),
});

const examStart = z.object({ accessCode: z.string().trim().max(40).optional() });

const optionalInt = (min, max) =>
  z.preprocess((v) => (v === '' || v === null ? undefined : v), z.coerce.number().int().min(min).max(max).optional());

const practiceStart = z
  .object({
    mode: z.enum(['practice', 'mock']),
    subjectId: optionalId,
    subjectIds: z.array(objectId).max(4).optional(),
    topicId: optionalId,
    year: optionalInt(1978, 2100),
    // Past paper: the year to draw from, for each subject (subjects not listed mix all years)
    years: z
      .array(z.object({ subject: objectId, year: z.coerce.number().int().min(1978).max(2100) }))
      .max(4)
      .optional(),
    count: z.coerce.number().int().min(5, 'Choose at least 5 questions.').max(60, 'Choose at most 60 questions.').default(20),
    // JAMB length: 60 Use of English questions, 40 for each other subject (overrides count)
    jamb: z.boolean().optional().default(false),
    // Practice against the clock at JAMB pace (40 seconds a question)
    timed: z.boolean().optional().default(false),
    durationMinutes: optionalInt(5, 180),
  })
  .superRefine((d, ctx) => {
    if (d.mode === 'practice' && !d.subjectId && !(d.subjectIds && d.subjectIds.length)) {
      ctx.addIssue({ code: 'custom', path: ['subjectIds'], message: 'Choose at least one subject to practise.' });
    }
    if (d.mode === 'mock' && !(d.subjectIds && d.subjectIds.length)) {
      ctx.addIssue({ code: 'custom', path: ['subjectIds'], message: 'Choose at least one subject for the mock exam.' });
    }
  });

const practiceAnswer = z.object({
  questionId: objectId,
  answer: z.enum(['A', 'B', 'C', 'D'], { errorMap: () => ({ message: 'Choose one of the options.' }) }),
});

const mockSave = z.object({ answers: answersRecord });

const historyQuery = z
  .object({
    mode: z.enum(['practice', 'mock']).optional(),
    page: z.coerce.number().int().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  })
  .passthrough();

module.exports = { saveAnswers, examEvent, examCapture, examStart, practiceStart, practiceAnswer, mockSave, historyQuery };
