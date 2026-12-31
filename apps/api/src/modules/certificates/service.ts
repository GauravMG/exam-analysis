import { randomCode } from '../../lib/crypto.js';
import type { Db } from '../../lib/prisma.js';
import type { ExamSettings } from '../exams/settings.js';

export function certificateEligible(settings: ExamSettings, r: { percentage: number; passed: boolean | null }, attemptStatus: string) {
  const c = settings.certificate;
  if (!c.enabled || attemptStatus === 'INVALIDATED') return false;
  if (c.criteria === 'COMPLETION') return true;
  if (c.criteria === 'PASS') return r.passed === true;
  if (c.criteria === 'MIN_PERCENTAGE') return c.minPercentage !== null && r.percentage >= c.minPercentage;
  return false;
}

export async function newCertificateNumbers(db: Db) {
  for (;;) {
    const certificateNo = `CERT-${new Date().getUTCFullYear()}-${randomCode(8)}`;
    const verificationCode = randomCode(10);
    const clash = await db.certificate.findFirst({ where: { OR: [{ certificateNo }, { verificationCode }] } });
    if (!clash) return { certificateNo, verificationCode };
  }
}
