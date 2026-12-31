import nodemailer from 'nodemailer';
import { prisma, type Db } from '../../lib/prisma.js';
import { env } from '../../config/env.js';
import { logger } from '../../lib/logger.js';
import { getSettings } from '../settings/service.js';
import { DEFAULT_TEMPLATES } from './templates.js';

const VAR_RE = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

export function renderTemplate(tpl: string, vars: Record<string, unknown>, escapeHtml = false) {
  return tpl.replace(VAR_RE, (_m, name: string) => {
    const v = vars[name];
    const s = v === undefined || v === null ? '' : String(v);
    return escapeHtml ? escape(s) : s;
  });
}

export function templateVariables(tpl: string) {
  return [...new Set([...tpl.matchAll(VAR_RE)].map((m) => m[1]))];
}

function escape(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function textToHtml(text: string, siteName: string) {
  const linked = escape(text).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:#1d4ed8">$1</a>');
  return `<!doctype html><html><body style="margin:0;background:#f4f6fb;font-family:Segoe UI,Arial,sans-serif;color:#111827">
<div style="max-width:560px;margin:24px auto;background:#fff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb">
<div style="background:#1d4ed8;color:#fff;padding:16px 24px;font-weight:600;font-size:18px">${escape(siteName)}</div>
<div style="padding:24px;line-height:1.6;font-size:15px">${linked.replace(/\n/g, '<br>')}</div></div></body></html>`;
}

export interface EnqueueInput {
  templateCode: string;
  to: string;
  userId?: string | null;
  vars: Record<string, unknown>;
  scheduledAt?: Date;
}

/** Writes an email into the outbox. Call with the transaction client so it commits atomically (PRD §40). */
export async function enqueueEmail(db: Db, input: EnqueueInput) {
  const settings = await getSettings();
  const tpl =
    (await db.notificationTemplate.findUnique({ where: { code: input.templateCode } })) ??
    DEFAULT_TEMPLATES.find((t) => t.code === input.templateCode);
  if (!tpl) throw new Error(`Unknown notification template ${input.templateCode}`);
  const vars = { siteName: settings['site.name'], supportEmail: settings['site.supportEmail'], ...input.vars };
  const active = 'isActive' in tpl ? tpl.isActive || tpl.isSystem : true;
  const subject = renderTemplate(tpl.subject, vars);
  const bodyText = renderTemplate(tpl.bodyText, vars);
  return db.notification.create({
    data: {
      userId: input.userId ?? null,
      toAddress: input.to,
      templateCode: input.templateCode,
      subject,
      bodyText,
      bodyHtml: textToHtml(bodyText, settings['site.name']),
      status: active ? 'PENDING' : 'SKIPPED',
      scheduledAt: input.scheduledAt ?? new Date(),
    },
  });
}

let transporter: nodemailer.Transporter | null = null;
function getTransporter() {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE === 'true',
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    });
  }
  return transporter;
}

const MAX_ATTEMPTS = 5;

/** Outbox worker: sends due emails with exponential backoff. */
export async function processOutbox(batchSize = 20) {
  const due = await prisma.notification.findMany({
    where: { status: 'PENDING', scheduledAt: { lte: new Date() } },
    orderBy: { scheduledAt: 'asc' },
    take: batchSize,
  });
  let sent = 0;
  for (const n of due) {
    try {
      await getTransporter().sendMail({ from: env.SMTP_FROM, to: n.toAddress, subject: n.subject, text: n.bodyText, html: n.bodyHtml ?? undefined });
      await prisma.notification.update({ where: { id: n.id }, data: { status: 'SENT', sentAt: new Date(), attempts: { increment: 1 }, lastError: null } });
      sent++;
    } catch (err) {
      const attempts = n.attempts + 1;
      const backoffSec = Math.min(3600, 30 * 2 ** (attempts - 1));
      await prisma.notification.update({
        where: { id: n.id },
        data: {
          attempts,
          lastError: (err as Error).message.slice(0, 500),
          status: attempts >= MAX_ATTEMPTS ? 'FAILED' : 'PENDING',
          scheduledAt: new Date(Date.now() + backoffSec * 1000),
        },
      });
      logger.warn({ err: (err as Error).message, notificationId: n.id }, 'email send failed');
    }
  }
  return sent;
}
