// Fixed-point helpers for marks. 1 unit = 1/10000 mark (DECIMAL(10,4)).
export const SCALE = 10000;

export function toUnits(v: unknown): number {
  if (v === null || v === undefined || v === '') return 0;
  const n = typeof v === 'number' ? v : Number(String(v));
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * SCALE);
}

export function fromUnits(u: number): number {
  return u / SCALE;
}

/** Round units to `decimals` places using half-up (away from zero for .5). */
export function roundUnits(u: number, decimals: number): number {
  const step = SCALE / 10 ** Math.min(Math.max(decimals, 0), 4);
  const sign = u < 0 ? -1 : 1;
  return sign * Math.round(Math.abs(u) / step) * step;
}

export function round2(n: number): number {
  const sign = n < 0 ? -1 : 1;
  return (sign * Math.round(Math.abs(n) * 100 + Number.EPSILON)) / 100;
}

export const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));
export const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
