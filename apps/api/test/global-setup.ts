import { execSync } from 'node:child_process';
import dotenv from 'dotenv';

/** Prepares the dedicated test database (exam_test): applies migrations and clears data. */
export default async function setup() {
  const env = dotenv.config({ path: '.env.test', quiet: true, processEnv: {} }).parsed ?? {};
  if (process.env.TEST_DATABASE_URL) env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  if (!env.DATABASE_URL?.includes('exam_test')) throw new Error('Refusing to run tests against a non-test database.');
  execSync('npx prisma migrate deploy', { env: { ...process.env, ...env }, stdio: 'ignore' });
  const { PrismaClient } = await import('@prisma/client');
  const prisma = new PrismaClient({ datasources: { db: { url: env.DATABASE_URL } } });
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  const { seedBase } = await import('../src/seed/base.js');
  await seedBase(prisma);
  await prisma.$disconnect();
}
