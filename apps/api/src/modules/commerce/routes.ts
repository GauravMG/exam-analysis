import { Router } from 'express';
import PDFDocument from 'pdfkit';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { errors } from '../../lib/errors.js';
import { num } from '../../lib/decimal.js';
import { pageArgs, pageMeta, paginationSchema } from '../../lib/http.js';
import { requireAuth, requirePermission } from '../../middleware/auth.js';
import { auditReq } from '../audit/service.js';
import { getSettings } from '../settings/service.js';
import { buildMockWebhook } from './provider.js';
import { applyCoupon, createOrder, handleWebhook, initiatePayment, reconcilePayment, refundPayment } from './service.js';

const orderView = (o: Prisma.OrderGetPayload<{ include: { exam: { select: { id: true; name: true; slug: true; code: true } }; payments: true; invoice: true; coupon: { select: { code: true } }; entitlement: true } }>) => ({
  id: o.id,
  orderNo: o.orderNo,
  status: o.status,
  exam: o.exam,
  currency: o.currency,
  subtotal: num(o.subtotal),
  discount: num(o.discount),
  total: num(o.total),
  coupon: o.coupon?.code ?? null,
  createdAt: o.createdAt,
  paidAt: o.paidAt,
  expiresAt: o.expiresAt,
  needsReview: o.needsReview,
  payments: o.payments.map((p) => ({ id: p.id, provider: p.provider, providerPaymentId: p.providerPaymentId, status: p.status, amount: num(p.amount), method: p.method, failureReason: p.failureReason, createdAt: p.createdAt })),
  invoice: o.invoice ? { invoiceNo: o.invoice.invoiceNo, issuedAt: o.invoice.issuedAt } : null,
  entitlement: o.entitlement ? { status: o.entitlement.status, validUntil: o.entitlement.validUntil } : null,
});
const orderInclude = { exam: { select: { id: true, name: true, slug: true, code: true } }, payments: { orderBy: { createdAt: 'desc' as const } }, invoice: true, coupon: { select: { code: true } }, entitlement: true };

async function ownedOrder(id: string, userId: string) {
  const o = await prisma.order.findUnique({ where: { id }, include: orderInclude });
  if (!o || o.userId !== userId) throw errors.notFound('Order');
  return o;
}

export const ordersRouter = Router();
ordersRouter.use(requireAuth);

ordersRouter.post('/', async (req, res) => {
  const body = z.object({ examId: z.string().uuid(), couponCode: z.string().trim().max(40).optional().or(z.literal('').transform(() => undefined)) }).parse(req.body);
  const key = typeof req.headers['idempotency-key'] === 'string' ? req.headers['idempotency-key'].slice(0, 100) : undefined;
  const o = await createOrder(req.auth!.user.id, body.examId, body.couponCode, key);
  res.status(201).json({ data: orderView(await ownedOrder(o.id, req.auth!.user.id)) });
});

ordersRouter.get('/:id', async (req, res) => {
  res.json({ data: orderView(await ownedOrder(z.string().uuid().parse(req.params.id), req.auth!.user.id)) });
});

ordersRouter.post('/:id/coupon', async (req, res) => {
  const { couponCode } = z.object({ couponCode: z.string().trim().max(40).nullable() }).parse(req.body);
  const id = z.string().uuid().parse(req.params.id);
  await applyCoupon(id, req.auth!.user.id, couponCode || null);
  res.json({ data: orderView(await ownedOrder(id, req.auth!.user.id)) });
});

ordersRouter.post('/:id/pay', async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const r = await initiatePayment(id, req.auth!.user.id);
  res.json({ data: { ...r, order: orderView(await ownedOrder(id, req.auth!.user.id)) } });
});

ordersRouter.post('/:id/verify', async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const o = await ownedOrder(id, req.auth!.user.id);
  for (const p of o.payments.filter((x) => x.status === 'PENDING')) await reconcilePayment(p.id);
  res.json({ data: orderView(await ownedOrder(id, req.auth!.user.id)) });
});

ordersRouter.get('/:id/invoice.pdf', async (req, res) => {
  const o = await ownedOrder(z.string().uuid().parse(req.params.id), req.auth!.user.id);
  await sendInvoice(o.id, res);
});

export async function sendInvoice(orderId: string, res: import('express').Response) {
  const inv = await prisma.invoice.findUnique({ where: { orderId }, include: { order: true } });
  if (!inv) throw errors.notFound('Invoice');
  const settings = await getSettings();
  const seller = inv.seller as { name: string; address: string; gstin: string; email: string };
  const buyer = inv.buyer as { name: string; email: string; mobile: string };
  const lines = inv.lines as { description: string; quantity: number; unitPrice: number; amount: number }[];
  const totals = inv.totals as { subtotal: number; discount: number; total: number; currency: string; taxNote: string };
  const fmt = (n: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: totals.currency }).format(n).replace('₹', 'Rs. ');
  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${inv.invoiceNo}.pdf"`);
  doc.pipe(res);
  doc.font('Helvetica-Bold').fontSize(20).fillColor('#1d4ed8').text(settings['site.name']);
  doc.font('Helvetica').fontSize(9).fillColor('#475569').text(`${seller.name}\n${seller.address}\nGSTIN: ${seller.gstin}\n${seller.email}`);
  doc.moveDown();
  doc.font('Helvetica-Bold').fontSize(16).fillColor('#0f172a').text('TAX INVOICE / RECEIPT');
  doc.font('Helvetica').fontSize(10).fillColor('#334155').text(`Invoice No: ${inv.invoiceNo}\nInvoice Date: ${inv.issuedAt.toDateString()}\nOrder No: ${inv.order.orderNo}`);
  doc.moveDown();
  doc.font('Helvetica-Bold').text('Billed to');
  doc.font('Helvetica').text(`${buyer.name}\n${buyer.email}\n${buyer.mobile}`);
  doc.moveDown();
  let y = doc.y;
  doc.font('Helvetica-Bold').text('Description', 50, y).text('Qty', 340, y).text('Unit price', 390, y).text('Amount', 480, y);
  y += 18;
  doc.font('Helvetica');
  for (const l of lines) {
    doc.text(l.description, 50, y, { width: 280 }).text(String(l.quantity), 340, y).text(fmt(l.unitPrice), 390, y).text(fmt(l.amount), 480, y);
    y += 30;
  }
  doc.moveTo(50, y).lineTo(545, y).strokeColor('#cbd5e1').stroke();
  y += 10;
  doc.text('Subtotal', 390, y).text(fmt(totals.subtotal), 480, y);
  y += 16;
  doc.text('Discount', 390, y).text(`- ${fmt(totals.discount)}`, 480, y);
  y += 16;
  doc.font('Helvetica-Bold').text('Total paid', 390, y).text(fmt(totals.total), 480, y);
  doc.font('Helvetica').fontSize(8).fillColor('#64748b').text(totals.taxNote, 50, y + 40);
  if (inv.order.status === 'REFUNDED') doc.font('Helvetica-Bold').fontSize(14).fillColor('#dc2626').text('REFUNDED', 50, y + 60);
  doc.end();
}

export const meCommerceRouter = Router();
meCommerceRouter.use(requireAuth);
meCommerceRouter.get('/orders', async (req, res) => {
  const orders = await prisma.order.findMany({ where: { userId: req.auth!.user.id }, orderBy: { createdAt: 'desc' }, include: orderInclude });
  res.json({ data: orders.map(orderView) });
});
meCommerceRouter.get('/payments', async (req, res) => {
  const payments = await prisma.payment.findMany({ where: { order: { userId: req.auth!.user.id } }, orderBy: { createdAt: 'desc' }, include: { order: { select: { orderNo: true, exam: { select: { name: true } } } }, refunds: true } });
  res.json({ data: payments.map((p) => ({ id: p.id, orderNo: p.order.orderNo, exam: p.order.exam.name, provider: p.provider, transactionId: p.providerPaymentId, status: p.status, amount: num(p.amount), currency: p.currency, method: p.method, failureReason: p.failureReason, createdAt: p.createdAt, refunded: p.refunds.some((r) => r.status === 'SUCCEEDED') })) });
});
meCommerceRouter.get('/entitlements', async (req, res) => {
  const ents = await prisma.entitlement.findMany({ where: { userId: req.auth!.user.id }, include: { exam: { select: { id: true, name: true, slug: true } } }, orderBy: { createdAt: 'desc' } });
  res.json({ data: ents });
});

/** Webhook endpoint – raw body, signature-verified, idempotent. */
export const webhookRouter = Router();
webhookRouter.post('/:provider', async (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body ?? {}));
  const r = await handleWebhook(String(req.params.provider), req.headers, raw);
  res.json({ received: true, duplicate: r.duplicate });
});

/**
 * Mock checkout completion (development/demo only): simulates the provider by delivering
 * a signed webhook to our own webhook handler.
 */
export const mockPaymentsRouter = Router();
mockPaymentsRouter.get('/:paymentId', requireAuth, async (req, res) => {
  const p = await prisma.payment.findUnique({ where: { id: z.string().uuid().parse(req.params.paymentId) }, include: { order: { include: { exam: { select: { name: true } } } } } });
  if (!p || p.order.userId !== req.auth!.user.id || p.provider !== 'mock') throw errors.notFound('Payment');
  res.json({ data: { id: p.id, status: p.status, amount: num(p.amount), currency: p.currency, orderId: p.orderId, orderNo: p.order.orderNo, examName: p.order.exam.name } });
});
mockPaymentsRouter.post('/:paymentId/complete', requireAuth, async (req, res) => {
  const { outcome } = z.object({ outcome: z.enum(['success', 'failure']) }).parse(req.body);
  const p = await prisma.payment.findUnique({ where: { id: z.string().uuid().parse(req.params.paymentId) }, include: { order: true } });
  if (!p || p.order.userId !== req.auth!.user.id || p.provider !== 'mock') throw errors.notFound('Payment');
  if (p.status !== 'PENDING') return res.json({ data: { status: p.status } });
  const mockPaymentId = `mock_pay_${p.id.slice(0, 12)}`;
  await prisma.payment.update({ where: { id: p.id }, data: { raw: { mockStatus: outcome === 'success' ? 'SUCCEEDED' : 'FAILED', mockPaymentId, failureReason: outcome === 'failure' ? 'Declined by bank (simulated)' : null } } });
  const hook = buildMockWebhook({ type: outcome === 'success' ? 'payment.succeeded' : 'payment.failed', reference: p.id, paymentId: mockPaymentId, amount: num(p.amount), failureReason: outcome === 'failure' ? 'Declined by bank (simulated)' : undefined });
  await handleWebhook('mock', { 'x-mock-signature': hook.signature }, Buffer.from(hook.body));
  const after = await prisma.payment.findUniqueOrThrow({ where: { id: p.id } });
  res.json({ data: { status: after.status, orderId: p.orderId } });
});

// ───────── Admin commerce ─────────
export const adminCommerceRouter = Router();

adminCommerceRouter.get('/orders', requirePermission('order.read'), async (req, res) => {
  const q = paginationSchema.extend({ status: z.enum(['PENDING', 'PAID', 'FAILED', 'CANCELLED', 'EXPIRED', 'REFUNDED']).optional(), q: z.string().max(100).optional(), needsReview: z.enum(['true']).optional() }).parse(req.query);
  const where: Prisma.OrderWhereInput = {
    ...(q.status ? { status: q.status } : {}),
    ...(q.needsReview ? { needsReview: true } : {}),
    ...(q.q ? { OR: [{ orderNo: { contains: q.q, mode: 'insensitive' } }, { user: { email: { contains: q.q, mode: 'insensitive' } } }] } : {}),
  };
  const [rows, total] = await Promise.all([prisma.order.findMany({ where, orderBy: { createdAt: 'desc' }, ...pageArgs(q), include: { ...orderInclude, user: { select: { id: true, email: true, firstName: true, lastName: true } } } }), prisma.order.count({ where })]);
  res.json({ data: rows.map((o) => ({ ...orderView(o), user: o.user })), meta: pageMeta(q, total) });
});

adminCommerceRouter.get('/orders/:id', requirePermission('order.read'), async (req, res) => {
  const o = await prisma.order.findUnique({ where: { id: z.string().uuid().parse(req.params.id) }, include: { ...orderInclude, user: { select: { id: true, email: true, firstName: true, lastName: true } }, payments: { include: { refunds: true }, orderBy: { createdAt: 'desc' } } } });
  if (!o) throw errors.notFound('Order');
  const attempts = await prisma.attempt.count({ where: { userId: o.userId, examId: o.examId } });
  const webhooks = await prisma.webhookEvent.findMany({ where: { OR: o.payments.map((p) => ({ payload: { path: ['data', 'reference'], equals: p.id } })) }, orderBy: { createdAt: 'asc' } });
  res.json({ data: { ...orderView(o), user: o.user, attemptsByUser: attempts, payments: o.payments.map((p) => ({ ...p, amount: num(p.amount), refunds: p.refunds.map((r) => ({ ...r, amount: num(r.amount) })) })), webhooks } });
});

adminCommerceRouter.get('/orders/:id/invoice.pdf', requirePermission('order.read'), async (req, res) => {
  await sendInvoice(z.string().uuid().parse(req.params.id), res);
});

adminCommerceRouter.get('/payments', requirePermission('payment.read'), async (req, res) => {
  const q = paginationSchema.extend({ status: z.enum(['CREATED', 'PENDING', 'SUCCEEDED', 'FAILED']).optional(), q: z.string().max(100).optional() }).parse(req.query);
  const where: Prisma.PaymentWhereInput = { ...(q.status ? { status: q.status } : {}), ...(q.q ? { OR: [{ providerPaymentId: { contains: q.q } }, { order: { orderNo: { contains: q.q, mode: 'insensitive' } } }] } : {}) };
  const [rows, total] = await Promise.all([
    prisma.payment.findMany({ where, orderBy: { createdAt: 'desc' }, ...pageArgs(q), include: { refunds: true, order: { select: { id: true, orderNo: true, user: { select: { email: true } }, exam: { select: { name: true } } } } } }),
    prisma.payment.count({ where }),
  ]);
  res.json({ data: rows.map((p) => ({ ...p, amount: num(p.amount), refunded: p.refunds.some((r) => r.status === 'SUCCEEDED') })), meta: pageMeta(q, total) });
});

adminCommerceRouter.post('/payments/:id/refund', requirePermission('payment.refund'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const { reason } = z.object({ reason: z.string().trim().min(3, 'Reason is required.').max(500) }).parse(req.body);
  const refund = await refundPayment(id, reason, req.auth!.user.id);
  await auditReq(req)({ action: 'PAYMENT_REFUNDED', entityType: 'payment', entityId: id, after: { reason, amount: num(refund.amount), status: refund.status } });
  res.json({ data: { ...refund, amount: num(refund.amount) } });
});

adminCommerceRouter.post('/payments/:id/reconcile', requirePermission('payment.read'), async (req, res) => {
  const status = await reconcilePayment(z.string().uuid().parse(req.params.id));
  res.json({ data: { status } });
});

const couponSchema = z.object({
  code: z
    .string()
    .trim()
    .min(3)
    .max(40)
    .transform((s) => s.toUpperCase())
    .refine((s) => /^[A-Z0-9_-]+$/.test(s), 'Code may contain only letters, numbers, - and _.'),
  description: z.string().trim().max(200).nullish(),
  type: z.enum(['PERCENT', 'FLAT']),
  value: z.number().positive(),
  maxDiscount: z.number().positive().nullish(),
  minAmount: z.number().min(0).nullish(),
  validFrom: z.string().datetime({ offset: true }).nullish(),
  validTo: z.string().datetime({ offset: true }).nullish(),
  usageLimit: z.number().int().positive().nullish(),
  perUserLimit: z.number().int().positive().nullish(),
  examIds: z.array(z.string().uuid()).default([]),
  isActive: z.boolean().default(true),
});

function couponData(b: z.infer<typeof couponSchema>) {
  if (b.type === 'PERCENT' && b.value > 100) throw errors.validation([{ path: 'value', message: 'Percentage cannot exceed 100.' }]);
  if (b.validFrom && b.validTo && new Date(b.validTo) <= new Date(b.validFrom)) throw errors.validation([{ path: 'validTo', message: 'End must be after start.' }]);
  return { ...b, validFrom: b.validFrom ? new Date(b.validFrom) : null, validTo: b.validTo ? new Date(b.validTo) : null };
}

adminCommerceRouter.get('/coupons', requirePermission('coupon.manage'), async (_req, res) => {
  const rows = await prisma.coupon.findMany({ orderBy: { createdAt: 'desc' }, include: { _count: { select: { redemptions: true } } } });
  res.json({ data: rows.map((c) => ({ ...c, value: num(c.value), maxDiscount: c.maxDiscount === null ? null : num(c.maxDiscount), minAmount: c.minAmount === null ? null : num(c.minAmount), used: c._count.redemptions })) });
});
adminCommerceRouter.post('/coupons', requirePermission('coupon.manage'), async (req, res) => {
  const body = couponSchema.parse(req.body);
  if (await prisma.coupon.findUnique({ where: { code: body.code } })) throw errors.conflict('CODE_TAKEN', 'Coupon code already exists.', [{ path: 'code', message: 'Already exists.' }]);
  const c = await prisma.coupon.create({ data: couponData(body) });
  await auditReq(req)({ action: 'COUPON_CREATED', entityType: 'coupon', entityId: c.id, after: body });
  res.status(201).json({ data: c });
});
adminCommerceRouter.patch('/coupons/:id', requirePermission('coupon.manage'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const body = couponSchema.parse(req.body);
  const before = await prisma.coupon.findUniqueOrThrow({ where: { id } });
  if (body.code !== before.code && (await prisma.coupon.findUnique({ where: { code: body.code } }))) throw errors.conflict('CODE_TAKEN', 'Coupon code already exists.');
  const c = await prisma.coupon.update({ where: { id }, data: couponData(body) });
  await auditReq(req)({ action: 'COUPON_UPDATED', entityType: 'coupon', entityId: id, before, after: body });
  res.json({ data: c });
});

adminCommerceRouter.get('/entitlements', requirePermission('entitlement.manage'), async (req, res) => {
  const q = paginationSchema.extend({ q: z.string().max(100).optional(), status: z.enum(['ACTIVE', 'REVOKED', 'EXPIRED']).optional() }).parse(req.query);
  const where: Prisma.EntitlementWhereInput = { ...(q.status ? { status: q.status } : {}), ...(q.q ? { OR: [{ user: { email: { contains: q.q, mode: 'insensitive' } } }, { exam: { name: { contains: q.q, mode: 'insensitive' } } }] } : {}) };
  const [rows, total] = await Promise.all([prisma.entitlement.findMany({ where, orderBy: { createdAt: 'desc' }, ...pageArgs(q), include: { user: { select: { email: true, firstName: true } }, exam: { select: { name: true, code: true } }, order: { select: { orderNo: true } } } }), prisma.entitlement.count({ where })]);
  res.json({ data: rows, meta: pageMeta(q, total) });
});
adminCommerceRouter.post('/entitlements', requirePermission('entitlement.manage'), async (req, res) => {
  const body = z.object({ email: z.string().email(), examId: z.string().uuid(), reason: z.string().trim().min(3).max(300), validUntil: z.string().datetime({ offset: true }).nullish() }).parse(req.body);
  const user = await prisma.user.findUnique({ where: { email: body.email.toLowerCase() } });
  if (!user) throw errors.validation([{ path: 'email', message: 'User not found.' }]);
  if (await prisma.entitlement.findFirst({ where: { userId: user.id, examId: body.examId, status: 'ACTIVE' } })) throw errors.conflict('ALREADY_ENTITLED', 'The user already has access to this exam.');
  const e = await prisma.entitlement.create({ data: { userId: user.id, examId: body.examId, source: 'ADMIN_GRANT', grantedById: req.auth!.user.id, reason: body.reason, validUntil: body.validUntil ? new Date(body.validUntil) : null } });
  await auditReq(req)({ action: 'ENTITLEMENT_GRANTED', entityType: 'entitlement', entityId: e.id, after: body });
  res.status(201).json({ data: e });
});
adminCommerceRouter.post('/entitlements/:id/revoke', requirePermission('entitlement.manage'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const { reason } = z.object({ reason: z.string().trim().min(3).max(300) }).parse(req.body);
  const e = await prisma.entitlement.update({ where: { id }, data: { status: 'REVOKED', reason } });
  await auditReq(req)({ action: 'ENTITLEMENT_REVOKED', entityType: 'entitlement', entityId: id, after: { reason } });
  res.json({ data: e });
});
