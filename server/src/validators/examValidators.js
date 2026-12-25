const { z, objectId, optionalId, listQuery } = require('./common');

const examBody = z
  .object({
    title: z.string().trim().min(3, 'Enter an exam title of at least 3 characters.').max(150),
    instructions: z.string().trim().max(3000).optional().default(''),
    subjects: z
      .array(
        z.object({
          subject: objectId,
          questionCount: z.coerce.number().int().min(1, 'Each subject needs at least 1 question.').max(100, 'A subject can have at most 100 questions.'),
          questions: z.array(objectId).max(100).optional().default([]),
          bank: z.preprocess((v) => (v === '' ? null : v), objectId.nullable().optional().default(null)),
          topics: z.array(objectId).max(200).optional().default([]),
        })
      )
      .min(1, 'Choose at least one subject.')
      .max(20),
    durationMinutes: z.coerce.number().int().min(5, 'The exam must last at least 5 minutes.').max(360).default(120),
    startAt: z.coerce.date({ errorMap: () => ({ message: 'Choose a valid start date and time.' }) }),
    endAt: z.coerce.date({ errorMap: () => ({ message: 'Choose a valid end date and time.' }) }),
    targets: z.object({
      classes: z.array(objectId).max(200).default([]),
      students: z.array(objectId).max(2000).default([]),
    }),
    questionSource: z.enum(['random', 'manual']).default('random'),
    shuffleQuestions: z.boolean().default(true),
    shuffleOptions: z.boolean().default(true),
    releaseMode: z.enum(['auto', 'manual']).default('auto'),
    releaseDelayMinutes: z.coerce.number().int().min(0).max(60 * 24 * 60).default(60),
    allowReview: z.boolean().default(false),
    maxViolations: z.coerce.number().int().min(0).max(50).default(5),
    requireFullscreen: z.boolean().default(true),
    requireCamera: z.boolean().default(true),
    monitorNoise: z.boolean().default(true),
    accessCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{0,20}$/, 'The access code can only use letters and numbers (up to 20).')
      .optional()
      .default(''),
    publish: z.boolean().default(false),
  })
  .superRefine((d, ctx) => {
    if (d.endAt <= d.startAt) {
      ctx.addIssue({ code: 'custom', path: ['endAt'], message: 'The end time must be after the start time.' });
    } else if (d.endAt - d.startAt < d.durationMinutes * 60000) {
      ctx.addIssue({
        code: 'custom',
        path: ['endAt'],
        message: 'The exam window must be at least as long as the exam duration.',
      });
    }
    if (!d.targets.classes.length && !d.targets.students.length) {
      ctx.addIssue({ code: 'custom', path: ['targets'], message: 'Choose at least one class or student to write this exam.' });
    }
    const ids = d.subjects.map((s) => s.subject);
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: 'custom', path: ['subjects'], message: 'Each subject can only be added once.' });
    }
    if (d.questionSource === 'manual') {
      d.subjects.forEach((s, i) => {
        if (!s.questions.length) {
          ctx.addIssue({ code: 'custom', path: ['subjects', i, 'questions'], message: 'Pick at least one question for every subject.' });
        }
      });
    }
  });

const listExams = listQuery.extend({
  phase: z.enum(['draft', 'upcoming', 'live', 'ended']).optional(),
});

const resultsQuery = listQuery.extend({
  class: optionalId,
  format: z.enum(['xlsx', 'pdf']).optional(),
});

const releaseBody = z.object({ classId: optionalId });

const attemptParams = z.object({ id: objectId, attemptId: objectId });

/** Camera and noise recording for the whole exam: true = on. */
const supervisionBody = z
  .object({ requireCamera: z.boolean().optional(), monitorNoise: z.boolean().optional() })
  .refine((d) => d.requireCamera !== undefined || d.monitorNoise !== undefined, 'Choose the camera or the noise recording.');

/** Camera and noise recording for one student: true = on (as the exam is set), false = off for this student. */
const attemptSupervisionBody = z
  .object({ camera: z.boolean().optional(), microphone: z.boolean().optional() })
  .refine((d) => d.camera !== undefined || d.microphone !== undefined, 'Choose the camera or the noise recording.');

module.exports = { examBody, listExams, resultsQuery, releaseBody, attemptParams, supervisionBody, attemptSupervisionBody };
