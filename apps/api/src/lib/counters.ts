import type { Db } from './prisma.js';

/** Gap-free counter; call inside a transaction for strict sequences. */
export async function nextCounter(db: Db, name: string): Promise<number> {
  const rows = await db.$queryRaw<{ value: number }[]>`
    INSERT INTO counters (name, value) VALUES (${name}, 1)
    ON CONFLICT (name) DO UPDATE SET value = counters.value + 1
    RETURNING value`;
  return Number(rows[0].value);
}

export const pad = (n: number, width: number) => String(n).padStart(width, '0');
