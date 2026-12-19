const { z, objectId, listQuery } = require('./common');

const announcementBody = z
  .object({
    title: z.string().trim().min(3, 'Enter a title of at least 3 characters.').max(150),
    body: z.string().trim().min(3, 'Write the announcement.').max(5000),
    audience: z.enum(['everyone', 'students', 'staff', 'classes']).default('everyone'),
    classes: z.array(objectId).max(200).default([]),
    pinned: z.boolean().default(false),
  })
  .superRefine((d, ctx) => {
    if (d.audience === 'classes' && !d.classes.length) {
      ctx.addIssue({ code: 'custom', path: ['classes'], message: 'Choose at least one class.' });
    }
  });

const settingsBody = z
  .object({
    schoolName: z.string().trim().min(2, 'Enter the school name.').max(120),
    schoolShortName: z.string().trim().max(20),
    motto: z.string().trim().max(120),
    address: z.string().trim().max(300),
    emailNotifications: z.boolean(),
    requireSubscription: z.boolean(),
    plans: z
      .array(
        z.object({
          code: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{2,20}$/, 'Plan code: 2-20 lowercase letters, numbers or dashes.'),
          name: z.string().trim().min(2).max(60),
          amountKobo: z.coerce.number().int().min(0),
          days: z.coerce.number().int().min(1).max(730),
        })
      )
      .max(10),
    examDefaults: z.object({
      englishQuestions: z.coerce.number().int().min(1).max(100).optional(), // no longer used: exams follow the JAMB format (60 / 40)
      otherQuestions: z.coerce.number().int().min(1).max(100).optional(),
      durationMinutes: z.coerce.number().int().min(5).max(360),
      releaseDelayMinutes: z.coerce.number().int().min(0).max(60 * 24 * 60),
    }),
  })
  .partial();

const redeemCode = z.object({ code: z.string().trim().toUpperCase().min(6, 'Enter the full activation code.').max(30) });

const generateCodes = z.object({
  count: z.coerce.number().int().min(1).max(500),
  plan: z.string().trim().min(2).max(60),
  days: z.coerce.number().int().min(1).max(730),
  batch: z.string().trim().max(60).optional(),
});

const paystackInit = z.object({ plan: z.string().trim().min(2).max(20) });

const bookmarkBody = z.object({
  questionId: objectId,
  note: z.string().trim().max(500).optional(),
});

const auditQuery = listQuery.extend({
  action: z.string().trim().max(60).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

const codesQuery = listQuery.extend({ status: z.enum(['used', 'unused']).optional() });

module.exports = { announcementBody, settingsBody, redeemCode, generateCodes, paystackInit, bookmarkBody, auditQuery, codesQuery };
