import { stringify } from 'csv-stringify/sync';
import type { Response } from 'express';

export function toCsv(rows: Record<string, unknown>[], columns?: string[]): string {
  const cols = columns ?? (rows[0] ? Object.keys(rows[0]) : []);
  const body = stringify(
    rows.map((r) => cols.map((c) => formatCell(r[c]))),
    { header: true, columns: cols },
  );
  return '﻿' + body; // BOM so Excel opens UTF-8 correctly
}

function formatCell(v: unknown) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object') return JSON.stringify(v);
  const s = String(v);
  // Defuse CSV/formula injection when opened in spreadsheet apps
  return /^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s;
}

export function sendCsv(res: Response, filename: string, csv: string) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename.replace(/[^\w.-]/g, '_')}"`);
  res.send(csv);
}
