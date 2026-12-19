const { z } = require('zod');

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'This id is not valid.');
const idParam = z.object({ id: objectId });

const optionalId = z.preprocess((v) => (v === '' || v === null ? undefined : v), objectId.optional());

const listQuery = z
  .object({
    page: z.coerce.number().int().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    q: z.string().trim().max(100).optional(),
  })
  .passthrough();

const password = z
  .string()
  .min(8, 'The password must be at least 8 characters long.')
  .max(100, 'The password is too long.')
  .regex(/[A-Za-z]/, 'The password must contain at least one letter.')
  .regex(/\d/, 'The password must contain at least one number.');

const boolish = z.preprocess((v) => (v === 'true' ? true : v === 'false' ? false : v), z.boolean());

module.exports = { z, objectId, idParam, optionalId, listQuery, password, boolish };
