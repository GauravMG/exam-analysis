import fs from 'node:fs';
import path from 'node:path';
import express, { Router } from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import crypto from 'node:crypto';
import { env } from './config/env.js';
import { logger } from './lib/logger.js';
import { prisma } from './lib/prisma.js';
import { errorHandler, notFoundHandler } from './lib/errors.js';
import { csrfMiddleware, sessionMiddleware } from './middleware/auth.js';
import { limits } from './middleware/rateLimit.js';
import { authRouter } from './modules/auth/routes.js';
import { catalogRouter } from './modules/catalog/routes.js';
import { attemptRouter, examAttemptRouter } from './modules/attempts/routes.js';
import { certificateRouter, meRouter, resultRouter } from './modules/me/routes.js';
import { mediaRouter, adminMediaRouter } from './modules/media/routes.js';
import { adminQuestionsRouter, adminPassagesRouter } from './modules/questions/routes.js';
import { adminImportsRouter } from './modules/imports/routes.js';
import { adminUsersRouter, adminRolesRouter } from './modules/admin/users.js';
import { adminCategoriesRouter, adminSubjectsRouter } from './modules/admin/catalog.js';
import { adminExamsRouter, adminSectionsRouter, adminExamQuestionsRouter, adminExamVersionsRouter } from './modules/admin/exams.js';
import {
  adminAttemptsRouter,
  adminAuditRouter,
  adminCertificatesRouter,
  adminCertificateTemplatesRouter,
  adminContactRouter,
  adminNotificationsRouter,
  adminSettingsRouter,
} from './modules/admin/ops.js';
import { adminDashboardRouter, adminReportsRouter } from './modules/admin/reports.js';
import { adminCommerceRouter, meCommerceRouter, mockPaymentsRouter, ordersRouter, webhookRouter } from './modules/commerce/routes.js';
import { requirePermission } from './middleware/auth.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  // TRUST_PROXY: "true" | "false" | hop count (e.g. "1") | comma-separated subnets
  const tp = env.TRUST_PROXY?.trim();
  if (tp && tp !== 'false') app.set('trust proxy', tp === 'true' ? true : /^\d+$/.test(tp) ? Number(tp) : tp);

  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const id = (req.headers['x-request-id'] as string) || crypto.randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      autoLogging: { ignore: (req) => req.url === '/api/health' },
      serializers: {
        req: (req) => ({ id: req.id, method: req.method, url: String(req.url).replace(/token=[^&]+/g, 'token=[redacted]') }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    }),
  );
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          'script-src': ["'self'"],
          'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          'font-src': ["'self'", 'https://fonts.gstatic.com', 'data:'],
          'img-src': ["'self'", 'data:', 'blob:'],
          'media-src': ["'self'", 'blob:'],
          'frame-src': ["'self'", 'https://www.youtube.com', 'https://player.vimeo.com'],
          'frame-ancestors': ["'none'"],
        },
      },
      crossOriginEmbedderPolicy: false,
      referrerPolicy: { policy: 'no-referrer' },
    }),
  );
  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  // Webhooks need the raw body for signature verification
  app.use('/api/payments/webhooks', express.raw({ type: '*/*', limit: '1mb' }));
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());
  app.use('/api', limits.general);

  app.get('/api/health', (_req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));
  app.get('/api/health/ready', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ status: 'ready' });
    } catch {
      res.status(503).json({ status: 'unavailable' });
    }
  });

  app.use(csrfMiddleware);
  app.use(sessionMiddleware);

  const api = Router();
  api.use('/auth', authRouter);
  api.use('/', catalogRouter);
  api.use('/exams', examAttemptRouter);
  api.use('/attempts', attemptRouter);
  api.use('/attempts', resultRouter);
  api.use('/me', meRouter);
  api.use('/me', meCommerceRouter);
  api.use('/certificates', certificateRouter);
  api.use('/media', mediaRouter);
  api.use('/orders', ordersRouter);
  api.use('/payments/webhooks', webhookRouter);
  api.use('/payments/mock', mockPaymentsRouter);

  const admin = Router();
  admin.use(requirePermission('admin.access'));
  admin.use('/dashboard', adminDashboardRouter);
  admin.use('/users', adminUsersRouter);
  admin.use('/roles', adminRolesRouter);
  admin.use('/categories', adminCategoriesRouter);
  admin.use('/subjects', adminSubjectsRouter);
  admin.use('/exams', adminExamsRouter);
  admin.use('/sections', adminSectionsRouter);
  admin.use('/exam-questions', adminExamQuestionsRouter);
  admin.use('/exam-versions', adminExamVersionsRouter);
  admin.use('/questions', adminQuestionsRouter);
  admin.use('/passages', adminPassagesRouter);
  admin.use('/imports', adminImportsRouter);
  admin.use('/media', adminMediaRouter);
  admin.use('/attempts', adminAttemptsRouter);
  admin.use('/certificates', adminCertificatesRouter);
  admin.use('/certificate-templates', adminCertificateTemplatesRouter);
  admin.use('/reports', adminReportsRouter);
  admin.use('/notifications', adminNotificationsRouter);
  admin.use('/audit-logs', adminAuditRouter);
  admin.use('/settings', adminSettingsRouter);
  admin.use('/contact-messages', adminContactRouter);
  admin.use('/commerce', adminCommerceRouter);
  api.use('/admin', admin);

  app.use('/api', api);
  app.use('/api', notFoundHandler);

  // Production: serve the built SPA from the same origin
  const webDist = env.SERVE_WEB_DIST ? path.resolve(env.SERVE_WEB_DIST) : null;
  if (webDist && fs.existsSync(path.join(webDist, 'index.html'))) {
    app.use(express.static(webDist, { index: false, maxAge: '1h', setHeaders: (res, p) => p.includes('/assets/') && res.setHeader('Cache-Control', 'public, max-age=31536000, immutable') }));
    app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(webDist, 'index.html')));
  }

  app.use(errorHandler);
  return app;
}
