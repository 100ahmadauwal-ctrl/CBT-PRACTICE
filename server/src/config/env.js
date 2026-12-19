const path = require('path');
require('dotenv').config({ path: process.env.DOTENV_PATH || path.resolve(__dirname, '../../.env') });
const { z } = require('zod');

const bool = (def) =>
  z
    .enum(['true', 'false'])
    .default(def)
    .transform((v) => v === 'true');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().default(5000),
  MONGO_URI: z.string().default('mongodb://127.0.0.1:27017/chalkline_cbt'),
  CLIENT_URL: z.string().default('http://localhost:5173'),
  JWT_ACCESS_SECRET: z.string().min(16).default('dev-access-secret-change-me-please-000000000000'),
  JWT_REFRESH_SECRET: z.string().min(16).default('dev-refresh-secret-change-me-please-00000000000'),
  ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().positive().default(15),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(7),
  COOKIE_SECURE: bool('false'),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(14).default(10),
  ENABLE_JOBS: bool('true'),
  CLOUDINARY_CLOUD_NAME: z.string().optional(),
  CLOUDINARY_API_KEY: z.string().optional(),
  CLOUDINARY_API_SECRET: z.string().optional(),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().default(587),
  SMTP_SECURE: bool('false'),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  MAIL_FROM: z.string().default('Chalkline CBT <no-reply@example.com>'),
  PAYSTACK_SECRET_KEY: z.string().optional(),
  SEED_ADMIN_USERNAME: z.string().default('ADMIN'),
  SEED_ADMIN_PASSWORD: z.string().min(8).default('Admin@12345'),
  SEED_ADMIN_NAME: z.string().default('School Administrator'),
  SEED_DEMO_DATA: bool('true'),
});

// Treat empty values in .env as "not set"
const raw = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== ''));
const parsed = schema.safeParse(raw);
if (!parsed.success) {
  // eslint-disable-next-line no-console
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}
const env = parsed.data;
const isProd = env.NODE_ENV === 'production';

if (isProd) {
  const weak = (s) => s.startsWith('dev-') || s.startsWith('replace-with') || s.length < 32;
  if (weak(env.JWT_ACCESS_SECRET) || weak(env.JWT_REFRESH_SECRET)) {
    // eslint-disable-next-line no-console
    console.error('Refusing to start: set strong JWT_ACCESS_SECRET and JWT_REFRESH_SECRET (32+ random characters).');
    process.exit(1);
  }
}

const clientUrls = env.CLIENT_URL.split(',').map((s) => s.trim()).filter(Boolean);

module.exports = {
  env: env.NODE_ENV,
  isProd,
  isTest: env.NODE_ENV === 'test',
  port: env.PORT,
  mongoUri: env.MONGO_URI,
  clientUrls,
  clientUrl: clientUrls[0],
  jwt: {
    accessSecret: env.JWT_ACCESS_SECRET,
    refreshSecret: env.JWT_REFRESH_SECRET,
    accessTtlMinutes: env.ACCESS_TOKEN_TTL_MINUTES,
    refreshTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
  },
  cookieSecure: env.COOKIE_SECURE,
  bcryptRounds: env.BCRYPT_ROUNDS,
  enableJobs: env.ENABLE_JOBS,
  cloudinary: {
    cloudName: env.CLOUDINARY_CLOUD_NAME,
    apiKey: env.CLOUDINARY_API_KEY,
    apiSecret: env.CLOUDINARY_API_SECRET,
    enabled: Boolean(env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET),
  },
  smtp: {
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    user: env.SMTP_USER,
    pass: env.SMTP_PASS,
    from: env.MAIL_FROM,
    enabled: Boolean(env.SMTP_HOST),
  },
  paystack: {
    secretKey: env.PAYSTACK_SECRET_KEY,
    enabled: Boolean(env.PAYSTACK_SECRET_KEY),
  },
  seed: {
    adminUsername: env.SEED_ADMIN_USERNAME,
    adminPassword: env.SEED_ADMIN_PASSWORD,
    adminName: env.SEED_ADMIN_NAME,
    demoData: env.SEED_DEMO_DATA,
  },
};
