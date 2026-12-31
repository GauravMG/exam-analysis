import rateLimit, { type Options } from 'express-rate-limit';
import { env } from '../config/env.js';

function limiter(windowMs: number, limit: number, extra: Partial<Options> = {}) {
  return rateLimit({
    windowMs,
    limit: env.isTest ? 10_000 : limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, res) => res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Too many requests. Please try again later.' } }),
    ...extra,
  });
}

export const limits = {
  login: limiter(15 * 60_000, 20),
  register: limiter(60 * 60_000, 10),
  passwordEmail: limiter(60 * 60_000, 10),
  contact: limiter(60 * 60_000, 5),
  verify: limiter(60_000, 30),
  attemptWrite: limiter(60_000, 240),
  general: limiter(60_000, 600),
};
