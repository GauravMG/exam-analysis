import type { Db } from '../../lib/prisma.js';

export async function hasActiveEntitlement(db: Db, userId: string, examId: string) {
  const e = await db.entitlement.findFirst({ where: { userId, examId, status: 'ACTIVE' } });
  if (!e) return false;
  if (e.validUntil && e.validUntil < new Date()) {
    await db.entitlement.update({ where: { id: e.id }, data: { status: 'EXPIRED' } });
    return false;
  }
  return true;
}
