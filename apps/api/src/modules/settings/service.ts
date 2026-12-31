import { z } from 'zod';
import { prisma, type Db } from '../../lib/prisma.js';

/** System configuration catalogue with defaults (PRD §56.3). */
export const settingsSchema = z.object({
  'site.name': z.string().min(2).max(80).default('ExamPrep Portal'),
  'site.tagline': z.string().max(160).default('Practice smarter with realistic mock tests and detailed analysis.'),
  'site.supportEmail': z.string().email().default('support@examprep.local'),
  'site.banner': z.string().max(300).default(''),
  'legal.terms': z.string().max(50000).default(
    '## Terms & Conditions\n\nBy using this platform you agree to attempt exams honestly, not to share your account, and not to copy or redistribute exam content. Results are provided for practice and self-assessment. The platform may suspend accounts involved in malpractice.\n\n*Replace this text from Admin → System Configuration.*',
  ),
  'legal.privacy': z.string().max(50000).default(
    '## Privacy Policy\n\nWe collect your name, email address and mobile number to create your account, and record your exam attempts to produce results and analytics. We do not sell your data. You may request account deletion by contacting support.\n\n*Replace this text from Admin → System Configuration.*',
  ),
  'auth.registrationOpen': z.boolean().default(true),
  'auth.defaultCountryCode': z.string().regex(/^\+\d{1,4}$/).default('+91'),
  'auth.maxFailedLogins': z.number().int().min(3).max(20).default(5),
  'auth.lockMinutes': z.number().int().min(1).max(1440).default(15),
  'auth.setupTokenTtlHours': z.number().int().min(1).max(168).default(48),
  'auth.resetTokenTtlMinutes': z.number().int().min(5).max(1440).default(30),
  'auth.sessionIdleMinutes': z.number().int().min(15).max(1440).default(120),
  'auth.sessionAbsoluteDays': z.number().int().min(1).max(90).default(7),
  'auth.maxSessions': z.number().int().min(1).max(50).default(5),
  'exam.requireReview': z.boolean().default(true),
  'exam.saveGraceSeconds': z.number().int().min(0).max(120).default(15),
  'question.minOptions': z.number().int().min(2).max(6).default(2),
  'question.maxOptions': z.number().int().min(2).max(6).default(6),
  'media.imageMaxMb': z.number().min(0.1).max(20).default(2),
  'media.audioMaxMb': z.number().min(0.1).max(100).default(10),
  'media.videoMaxMb': z.number().min(0.1).max(500).default(50),
  'commerce.enabled': z.boolean().default(true),
  'commerce.currency': z.string().length(3).default('INR'),
  'commerce.orderExpiryMinutes': z.number().int().min(5).max(1440).default(30),
  'commerce.provider': z.string().default('mock'),
  'commerce.seller': z
    .object({ name: z.string(), address: z.string(), gstin: z.string(), email: z.string() })
    .default({ name: 'ExamPrep Portal Pvt. Ltd.', address: 'Address line, City, State, PIN', gstin: 'GSTIN-PLACEHOLDER', email: 'billing@examprep.local' }),
});

export type Settings = z.infer<typeof settingsSchema>;
export type SettingKey = keyof Settings;

export const PUBLIC_SETTING_KEYS: SettingKey[] = ['site.name', 'site.tagline', 'site.supportEmail', 'site.banner', 'legal.terms', 'legal.privacy', 'auth.registrationOpen', 'commerce.enabled', 'commerce.currency'];

let cache: { at: number; value: Settings } | null = null;
const TTL_MS = 30_000;

export async function getSettings(db: Db = prisma): Promise<Settings> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.value;
  const rows = await db.systemSetting.findMany();
  const raw: Record<string, unknown> = {};
  for (const r of rows) raw[r.key] = r.value;
  const value = settingsSchema.parse(raw);
  cache = { at: Date.now(), value };
  return value;
}

export async function getSetting<K extends SettingKey>(key: K): Promise<Settings[K]> {
  return (await getSettings())[key];
}

export function invalidateSettings() {
  cache = null;
}

export async function updateSettings(patch: Partial<Settings>, userId: string | null) {
  const current = await getSettings();
  const merged = settingsSchema.parse({ ...current, ...patch });
  if (merged['question.minOptions'] > merged['question.maxOptions']) {
    throw new Error('question.minOptions must be ≤ question.maxOptions');
  }
  const changedKeys = (Object.keys(patch) as SettingKey[]).filter((k) => k in settingsSchema.shape);
  await prisma.$transaction(
    changedKeys.map((key) =>
      prisma.systemSetting.upsert({
        where: { key },
        create: { key, value: merged[key] as never, updatedById: userId },
        update: { value: merged[key] as never, updatedById: userId },
      }),
    ),
  );
  invalidateSettings();
  return { before: Object.fromEntries(changedKeys.map((k) => [k, current[k]])), after: Object.fromEntries(changedKeys.map((k) => [k, merged[k]])) };
}
