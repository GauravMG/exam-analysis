import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { Prisma } from '@prisma/client';
import { MulterError } from 'multer';
import { logger } from './logger.js';

export interface ErrorDetail {
  path?: string;
  message: string;
}

export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: ErrorDetail[] | Record<string, unknown>,
  ) {
    super(message);
  }
}

export const errors = {
  badRequest: (code: string, message: string, details?: AppError['details']) => new AppError(400, code, message, details),
  unauthenticated: (message = 'Please log in to continue.') => new AppError(401, 'UNAUTHENTICATED', message),
  forbidden: (message = "You don't have permission to perform this action.", code = 'FORBIDDEN') => new AppError(403, code, message),
  notFound: (what = 'Resource') => new AppError(404, 'NOT_FOUND', `${what} not found.`),
  conflict: (code: string, message: string, details?: AppError['details']) => new AppError(409, code, message, details),
  gone: (code: string, message: string) => new AppError(410, code, message),
  validation: (details: ErrorDetail[], message = 'Please correct the highlighted fields.') => new AppError(422, 'VALIDATION_ERROR', message, details),
  locked: (code: string, message: string) => new AppError(423, code, message),
};

export function zodToDetails(err: ZodError): ErrorDetail[] {
  return err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
}

export function notFoundHandler(req: Request, _res: Response, next: NextFunction) {
  next(new AppError(404, 'NOT_FOUND', `Route ${req.method} ${req.path} not found.`));
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  let e: AppError;
  if (err instanceof AppError) e = err;
  else if (err instanceof ZodError) e = errors.validation(zodToDetails(err));
  else if (err instanceof MulterError) {
    e = err.code === 'LIMIT_FILE_SIZE' ? new AppError(413, 'FILE_TOO_LARGE', 'The file is too large.') : new AppError(400, 'UPLOAD_ERROR', err.message);
  } else if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
    e = errors.conflict('DUPLICATE', 'A record with the same unique value already exists.', { target: err.meta?.target as unknown });
  } else if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') {
    e = errors.notFound();
  } else if (err && typeof err === 'object' && 'type' in err && (err as { type: string }).type === 'entity.parse.failed') {
    e = errors.badRequest('INVALID_JSON', 'Malformed JSON body.');
  } else if (err && typeof err === 'object' && 'type' in err && (err as { type: string }).type === 'entity.too.large') {
    e = new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body too large.');
  } else {
    logger.error({ err, reqId: req.id, path: req.path }, 'Unhandled error');
    e = new AppError(500, 'INTERNAL_ERROR', 'Something went wrong. Please try again.');
  }
  if (e.status >= 500 && !(err instanceof AppError)) {
    // already logged
  } else if (e.status >= 500) {
    logger.error({ err, reqId: req.id }, e.message);
  }
  res.status(e.status).json({ error: { code: e.code, message: e.message, details: e.details } });
}
