import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileTypeFromBuffer } from 'file-type';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { AppError, errors } from '../../lib/errors.js';
import { sha256 } from '../../lib/crypto.js';
import { paginationSchema, pageArgs, pageMeta } from '../../lib/http.js';
import { requireAuth, requirePermission } from '../../middleware/auth.js';
import { getSettings } from '../settings/service.js';
import { auditReq } from '../audit/service.js';
import { storage } from './storage.js';

const ALLOWED: Record<string, { kind: 'IMAGE' | 'AUDIO' | 'VIDEO'; exts: string[] }> = {
  'image/jpeg': { kind: 'IMAGE', exts: ['jpg', 'jpeg'] },
  'image/png': { kind: 'IMAGE', exts: ['png'] },
  'image/webp': { kind: 'IMAGE', exts: ['webp'] },
  'image/gif': { kind: 'IMAGE', exts: ['gif'] },
  'audio/mpeg': { kind: 'AUDIO', exts: ['mp3'] },
  'audio/x-m4a': { kind: 'AUDIO', exts: ['m4a', 'aac', 'mp4'] },
  'audio/mp4': { kind: 'AUDIO', exts: ['m4a', 'mp4'] },
  'audio/aac': { kind: 'AUDIO', exts: ['aac'] },
  'audio/ogg': { kind: 'AUDIO', exts: ['ogg', 'oga'] },
  'audio/wav': { kind: 'AUDIO', exts: ['wav'] },
  'audio/x-wav': { kind: 'AUDIO', exts: ['wav'] },
  'audio/vnd.wave': { kind: 'AUDIO', exts: ['wav'] },
  'video/mp4': { kind: 'VIDEO', exts: ['mp4', 'm4v'] },
  'video/webm': { kind: 'VIDEO', exts: ['webm'] },
};

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 500 * 1024 * 1024, files: 10 } });

export async function storeMedia(file: { buffer: Buffer; originalname: string }, userId: string | null) {
  const settings = await getSettings();
  const detected = await fileTypeFromBuffer(file.buffer);
  const ext = path.extname(file.originalname).slice(1).toLowerCase();
  const rule = detected ? ALLOWED[detected.mime] : undefined;
  if (!detected || !rule) throw new AppError(415, 'UNSUPPORTED_MEDIA', `"${file.originalname}": unsupported file type. Allowed: JPG, PNG, WEBP, GIF, MP3, M4A, OGG, WAV, MP4, WEBM.`);
  if (!rule.exts.includes(ext)) throw new AppError(415, 'UNSUPPORTED_MEDIA', `"${file.originalname}": file extension does not match its content (${detected.ext}).`);
  const limitMb = rule.kind === 'IMAGE' ? settings['media.imageMaxMb'] : rule.kind === 'AUDIO' ? settings['media.audioMaxMb'] : settings['media.videoMaxMb'];
  if (file.buffer.length > limitMb * 1024 * 1024) throw new AppError(413, 'FILE_TOO_LARGE', `"${file.originalname}" exceeds the ${limitMb} MB limit for ${rule.kind.toLowerCase()} files.`);
  const key = `${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.${detected.ext}`;
  await storage.put(key, file.buffer);
  const safeName = file.originalname.replace(/[^\w.\- ]+/g, '_').slice(0, 200);
  return prisma.mediaAsset.create({
    data: { kind: rule.kind, mimeType: detected.mime, sizeBytes: file.buffer.length, storageKey: key, originalName: safeName, checksumSha256: sha256(file.buffer), uploadedById: userId },
  });
}

export const adminMediaRouter = Router();

adminMediaRouter.post('/', requirePermission('media.upload'), upload.array('files', 10), async (req, res) => {
  const files = (req.files as Express.Multer.File[]) ?? [];
  if (!files.length) throw errors.badRequest('NO_FILE', 'Choose at least one file to upload.');
  const created = [];
  const failed: { name: string; error: string }[] = [];
  for (const f of files) {
    try {
      created.push(await storeMedia(f, req.auth!.user.id));
    } catch (e) {
      failed.push({ name: f.originalname, error: e instanceof AppError ? e.message : 'Upload failed.' });
    }
  }
  if (created.length) await auditReq(req)({ action: 'MEDIA_UPLOADED', entityType: 'media', after: created.map((c) => ({ id: c.id, name: c.originalName })) });
  if (!created.length) throw new AppError(failed.length === 1 ? 415 : 422, 'UPLOAD_FAILED', failed.map((f) => f.error).join(' '), failed.map((f) => ({ path: f.name, message: f.error })));
  res.status(201).json({ data: { created, failed } });
});

adminMediaRouter.get('/', requirePermission('media.upload'), async (req, res) => {
  const q = paginationSchema.extend({ q: z.string().max(100).optional(), kind: z.enum(['IMAGE', 'AUDIO', 'VIDEO']).optional() }).parse(req.query);
  const where = { ...(q.kind ? { kind: q.kind } : {}), ...(q.q ? { originalName: { contains: q.q, mode: 'insensitive' as const } } : {}) };
  const [rows, total] = await Promise.all([
    prisma.mediaAsset.findMany({ where, orderBy: { createdAt: 'desc' }, ...pageArgs(q), include: { _count: { select: { usages: true } } } }),
    prisma.mediaAsset.count({ where }),
  ]);
  res.json({ data: rows, meta: pageMeta(q, total) });
});

adminMediaRouter.delete('/:id', requirePermission('media.upload'), async (req, res) => {
  const m = await prisma.mediaAsset.findUnique({ where: { id: String(req.params.id) }, include: { _count: { select: { usages: true } } } });
  if (!m) throw errors.notFound('Media');
  if (m._count.usages > 0) throw errors.conflict('IN_USE', 'This media file is used by questions and cannot be deleted.');
  await prisma.mediaAsset.delete({ where: { id: m.id } });
  await storage.remove(m.storageKey);
  await auditReq(req)({ action: 'MEDIA_DELETED', entityType: 'media', entityId: m.id, before: { name: m.originalName } });
  res.status(204).end();
});

/** Authenticated media delivery with HTTP range support (audio/video seeking). */
export const mediaRouter = Router();
mediaRouter.get('/:id', requireAuth, async (req, res) => {
  const parsed = z.string().uuid().safeParse(req.params.id);
  if (!parsed.success) throw errors.notFound('Media');
  const m = await prisma.mediaAsset.findUnique({ where: { id: parsed.data } });
  if (!m) throw errors.notFound('Media');
  const p = storage.localPath(m.storageKey);
  if (!p) throw errors.notFound('Media');
  res.setHeader('Cache-Control', 'private, max-age=86400, immutable');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', 'inline');
  res.type(m.mimeType);
  res.sendFile(p, (err) => {
    if (err && !res.headersSent) res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Media file unavailable.' } });
  });
});
