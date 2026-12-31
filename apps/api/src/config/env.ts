import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

if (process.env.NODE_ENV === 'test') {
  // Tests must never touch the development database: .env.test wins over the shell/container
  // environment, and TEST_DATABASE_URL (e.g. set by docker compose) wins over both.
  dotenv.config({ path: '.env.test', quiet: true, override: true });
  if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
} else if (!process.env.SKIP_DOTENV) {
  dotenv.config({ path: '.env', quiet: true });
}

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().min(1),
  WEB_URL: z.string().url().default('http://localhost:5173'),
  API_URL: z.string().url().default('http://localhost:4000'),
  SMTP_HOST: z.string().default('localhost'),
  SMTP_PORT: z.coerce.number().default(1025),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_SECURE: z.enum(['true', 'false']).default('false'),
  SMTP_FROM: z.string().default('ExamPrep Portal <no-reply@examprep.local>'),
  UPLOAD_DIR: z.string().default('./uploads'),
  PAYMENT_WEBHOOK_SECRET: z.string().min(8).default('dev-mock-webhook-secret'),
  COOKIE_SECURE: z.enum(['true', 'false']).default('false'),
  JOBS_ENABLED: z.enum(['true', 'false']).default('true'),
  LOG_LEVEL: z.string().default('info'),
  SERVE_WEB_DIST: z.string().optional(),
  TRUST_PROXY: z.string().optional(),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // eslint-disable-next-line no-console
  console.error('Invalid environment configuration', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = {
  ...parsed.data,
  isProd: parsed.data.NODE_ENV === 'production',
  isTest: parsed.data.NODE_ENV === 'test',
  uploadDir: path.resolve(parsed.data.UPLOAD_DIR),
  cookieSecure: parsed.data.COOKIE_SECURE === 'true',
  jobsEnabled: parsed.data.JOBS_ENABLED === 'true',
};
