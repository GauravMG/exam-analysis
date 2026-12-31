import type { Request } from 'express';
import { prisma, type Db } from '../../lib/prisma.js';
import { logger } from '../../lib/logger.js';

const SECRET_KEYS = /password|token|secret|hash/i;

function redact(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map(redact);
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SECRET_KEYS.test(k) ? '[redacted]' : redact(v);
    }
    return out;
  }
  if (typeof value === 'bigint') return value.toString();
  return value;
}

export interface AuditInput {
  action: string;
  entityType?: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  actorId?: string | null;
  actorLabel?: string | null;
  ip?: string | null;
  userAgent?: string | null;
}

export async function audit(db: Db, input: AuditInput) {
  try {
    await db.auditLog.create({
      data: {
        action: input.action,
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
        before: input.before === undefined ? undefined : (JSON.parse(JSON.stringify(redact(input.before))) as never),
        after: input.after === undefined ? undefined : (JSON.parse(JSON.stringify(redact(input.after))) as never),
        actorId: input.actorId ?? null,
        actorLabel: input.actorLabel ?? null,
        ip: input.ip ?? null,
        userAgent: input.userAgent ?? null,
      },
    });
  } catch (err) {
    logger.error({ err, action: input.action }, 'audit write failed');
    throw err;
  }
}

/** Audit helper bound to the current request's actor. */
export function auditReq(req: Request, db: Db = prisma) {
  return (input: Omit<AuditInput, 'actorId' | 'actorLabel' | 'ip' | 'userAgent'>) =>
    audit(db, {
      ...input,
      actorId: req.auth?.user.id ?? null,
      actorLabel: req.auth ? `${req.auth.user.firstName} <${req.auth.user.email}>` : null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent']?.slice(0, 500) ?? null,
    });
}

/** Shallow diff: only keys whose JSON value changed. */
export function diff(before: Record<string, unknown>, after: Record<string, unknown>) {
  const b: Record<string, unknown> = {};
  const a: Record<string, unknown> = {};
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) {
      b[k] = before[k];
      a[k] = after[k];
    }
  }
  return { before: b, after: a, changed: Object.keys(a).length > 0 };
}
