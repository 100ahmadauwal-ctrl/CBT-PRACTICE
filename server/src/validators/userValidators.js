const { z, objectId, optionalId, password, listQuery } = require('./common');

const name = z.string().trim().min(2, 'Enter the full name.').max(120);
const regNumber = z
  .string()
  .trim()
  .min(2, 'Enter a registration number or username.')
  .max(40)
  .regex(/^[A-Za-z0-9/._-]+$/, 'Use only letters, numbers and the characters / . _ -');
const email = z.union([z.literal(''), z.string().trim().toLowerCase().email('Enter a valid email address.').max(160)]).optional();
const phone = z.union([z.literal(''), z.string().trim().max(30)]).optional();
const permissions = z.object({ viewUnreleasedResults: z.boolean().optional() }).optional();

const createUser = z
  .object({
    role: z.enum(['student', 'staff', 'admin']),
    name,
    regNumber,
    email,
    phone,
    password,
    classId: optionalId,
    subjects: z.array(objectId).max(4).optional(),
    staffClasses: z.array(objectId).max(100).optional(),
    staffSubjects: z.array(objectId).max(50).optional(),
    permissions,
  })
  .superRefine((d, ctx) => {
    if (d.role === 'student' && !d.classId) {
      ctx.addIssue({ code: 'custom', path: ['classId'], message: 'Choose a class for this student.' });
    }
  });

const updateUser = z.object({
  name: name.optional(),
  regNumber: regNumber.optional(),
  email,
  phone,
  classId: optionalId,
  staffClasses: z.array(objectId).max(100).optional(),
  staffSubjects: z.array(objectId).max(50).optional(),
  permissions,
});

const resetUserPassword = z.object({ password });

const listUsers = listQuery.extend({
  role: z.enum(['student', 'staff', 'admin']).optional(),
  status: z.enum(['active', 'suspended']).optional(),
  class: optionalId,
});

const importUsers = z.object({
  role: z.enum(['student', 'staff']),
  defaultPassword: password,
  classId: optionalId,
});

const profileUpdate = z.object({ email, phone });

module.exports = { createUser, updateUser, resetUserPassword, listUsers, importUsers, profileUpdate };
