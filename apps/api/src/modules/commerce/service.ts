import type { Coupon, Order } from '@prisma/client';
import { prisma, type Db, type Tx } from '../../lib/prisma.js';
import { errors } from '../../lib/errors.js';
import { nextCounter, pad } from '../../lib/counters.js';
import { num, round2 } from '../../lib/decimal.js';
import { logger } from '../../lib/logger.js';
import { env } from '../../config/env.js';
import { getSettings } from '../settings/service.js';
import { enqueueEmail } from '../notifications/service.js';
import { audit } from '../audit/service.js';
import { getProvider, type ProviderEvent } from './provider.js';

const money = (n: number, currency = 'INR') => new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(n);

export async function validateCoupon(db: Db, code: string, userId: string, examId: string, subtotal: number): Promise<{ coupon: Coupon; discount: number }> {
  const coupon = await db.coupon.findUnique({ where: { code: code.trim().toUpperCase() } });
  const invalid = (msg: string) => errors.validation([{ path: 'couponCode', message: msg }], msg);
  if (!coupon || !coupon.isActive) throw invalid('This coupon code is not valid.');
  const now = new Date();
  if (coupon.validFrom && coupon.validFrom > now) throw invalid('This coupon is not active yet.');
  if (coupon.validTo && coupon.validTo < now) throw invalid('This coupon has expired.');
  if (coupon.examIds.length && !coupon.examIds.includes(examId)) throw invalid('This coupon does not apply to this exam.');
  if (coupon.minAmount && subtotal < num(coupon.minAmount)) throw invalid(`This coupon requires a minimum order of ${money(num(coupon.minAmount))}.`);
  if (coupon.usageLimit !== null && (await db.couponRedemption.count({ where: { couponId: coupon.id } })) >= coupon.usageLimit) throw invalid('This coupon has reached its usage limit.');
  if (coupon.perUserLimit !== null && (await db.couponRedemption.count({ where: { couponId: coupon.id, userId } })) >= coupon.perUserLimit) throw invalid('You have already used this coupon.');
  let discount = coupon.type === 'PERCENT' ? (subtotal * num(coupon.value)) / 100 : num(coupon.value);
  if (coupon.maxDiscount !== null) discount = Math.min(discount, num(coupon.maxDiscount));
  discount = round2(Math.min(discount, subtotal));
  return { coupon, discount };
}

export async function createOrder(userId: string, examId: string, couponCode: string | undefined, idempotencyKey: string | undefined) {
  const settings = await getSettings();
  if (!settings['commerce.enabled']) throw errors.conflict('COMMERCE_DISABLED', 'Purchases are not available right now.');
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`order:${userId}:${examId}`}))`;
    if (idempotencyKey) {
      const prior = await tx.order.findFirst({ where: { userId, idempotencyKey } });
      if (prior) return prior;
    }
    const exam = await tx.exam.findUnique({ where: { id: examId } });
    if (!exam || exam.deletedAt || !['PUBLISHED', 'ACTIVE'].includes(exam.status)) throw errors.conflict('EXAM_NOT_PURCHASABLE', 'This exam is not available for purchase.');
    if (exam.isFree) throw errors.conflict('EXAM_NOT_PURCHASABLE', 'This exam is free – no purchase needed.');
    if (await tx.entitlement.findFirst({ where: { userId, examId, status: 'ACTIVE' } })) throw errors.conflict('ALREADY_ENTITLED', 'You already own this exam.');
    const subtotal = num(exam.price);
    let couponId: string | null = null;
    let discount = 0;
    if (couponCode) {
      const c = await validateCoupon(tx, couponCode, userId, examId, subtotal);
      couponId = c.coupon.id;
      discount = c.discount;
    }
    const existing = await tx.order.findFirst({ where: { userId, examId, status: { in: ['PENDING', 'FAILED'] }, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' } });
    const expiresAt = new Date(Date.now() + settings['commerce.orderExpiryMinutes'] * 60_000);
    if (existing) {
      return tx.order.update({ where: { id: existing.id }, data: { subtotal, discount, total: round2(subtotal - discount), couponId, currency: exam.currency, expiresAt, idempotencyKey: idempotencyKey ?? existing.idempotencyKey } });
    }
    const orderNo = `ORD-${new Date().getUTCFullYear()}-${pad(await nextCounter(tx, `order_${new Date().getUTCFullYear()}`), 6)}`;
    return tx.order.create({ data: { orderNo, userId, examId, currency: exam.currency, subtotal, discount, total: round2(subtotal - discount), couponId, expiresAt, idempotencyKey: idempotencyKey ?? null } });
  });
}

export async function applyCoupon(orderId: string, userId: string, code: string | null) {
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order || order.userId !== userId) throw errors.notFound('Order');
  if (!['PENDING', 'FAILED'].includes(order.status)) throw errors.conflict('ORDER_NOT_PAYABLE', 'This order can no longer be changed.');
  const subtotal = num(order.subtotal);
  if (!code) return prisma.order.update({ where: { id: orderId }, data: { couponId: null, discount: 0, total: subtotal } });
  const c = await validateCoupon(prisma, code, userId, order.examId, subtotal);
  return prisma.order.update({ where: { id: orderId }, data: { couponId: c.coupon.id, discount: c.discount, total: round2(subtotal - c.discount) } });
}

export async function initiatePayment(orderId: string, userId: string) {
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order || order.userId !== userId) throw errors.notFound('Order');
  if (order.status === 'PAID') throw errors.conflict('ORDER_NOT_PAYABLE', 'This order is already paid.');
  if (!['PENDING', 'FAILED'].includes(order.status)) throw errors.conflict('ORDER_NOT_PAYABLE', `This order is ${order.status.toLowerCase()}.`);
  if (order.expiresAt < new Date()) {
    await prisma.order.update({ where: { id: order.id }, data: { status: 'EXPIRED' } });
    throw errors.conflict('ORDER_NOT_PAYABLE', 'This order has expired. Please start the purchase again.');
  }
  if (num(order.total) === 0) {
    const payment = await prisma.payment.create({ data: { orderId: order.id, provider: 'none', amount: 0, currency: order.currency, status: 'PENDING', providerPaymentId: `free_${order.id}` } });
    await fulfilPayment(payment.id, { providerPaymentId: payment.providerPaymentId, method: 'coupon' });
    return { paymentId: payment.id, checkoutUrl: null, completed: true };
  }
  const settings = await getSettings();
  const provider = getProvider(settings['commerce.provider']);
  const payment = await prisma.payment.create({ data: { orderId: order.id, provider: provider.name, amount: order.total, currency: order.currency, status: 'CREATED' } });
  const checkout = await provider.createCheckout(order, payment);
  await prisma.payment.update({ where: { id: payment.id }, data: { providerOrderId: checkout.providerOrderId, status: 'PENDING' } });
  return { paymentId: payment.id, checkoutUrl: checkout.checkoutUrl, completed: false };
}

async function lockOrder(tx: Tx, orderId: string): Promise<Order> {
  await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
  return tx.order.findUniqueOrThrow({ where: { id: orderId } });
}

/** Marks a payment successful and grants access exactly once (idempotent). */
export async function fulfilPayment(paymentId: string, info: { providerPaymentId: string | null; method?: string | null }) {
  const result = await prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
    const order = await lockOrder(tx, payment.orderId);
    if (payment.status === 'SUCCEEDED') return { order, duplicate: false, newlyPaid: false };
    await tx.payment.update({ where: { id: payment.id }, data: { status: 'SUCCEEDED', providerPaymentId: info.providerPaymentId ?? payment.providerPaymentId, method: info.method ?? payment.method } });
    if (order.status === 'PAID' || order.status === 'REFUNDED') {
      // A second successful payment for the same order: flag for refund review (EC-32)
      await tx.order.update({ where: { id: order.id }, data: { needsReview: true } });
      return { order, duplicate: true, newlyPaid: false };
    }
    const paidAt = new Date();
    const updated = await tx.order.update({ where: { id: order.id }, data: { status: 'PAID', paidAt } });
    const existingEnt = await tx.entitlement.findFirst({ where: { userId: order.userId, examId: order.examId, status: 'ACTIVE' } });
    if (!existingEnt) await tx.entitlement.create({ data: { userId: order.userId, examId: order.examId, source: 'PURCHASE', orderId: order.id } });
    if (order.couponId) await tx.couponRedemption.create({ data: { couponId: order.couponId, userId: order.userId, orderId: order.id, discount: order.discount } });
    const settings = await getSettings(tx);
    const [user, exam] = await Promise.all([tx.user.findUniqueOrThrow({ where: { id: order.userId } }), tx.exam.findUniqueOrThrow({ where: { id: order.examId } })]);
    const year = paidAt.getUTCFullYear();
    const invoiceNo = `INV-${year}-${pad(await nextCounter(tx, `invoice_${year}`), 6)}`;
    await tx.invoice.create({
      data: {
        invoiceNo,
        orderId: order.id,
        seller: settings['commerce.seller'] as never,
        buyer: { name: `${user.firstName} ${user.lastName ?? ''}`.trim(), email: user.email, mobile: user.mobile },
        lines: [{ description: `${exam.name} (${exam.code}) – exam access`, quantity: 1, unitPrice: num(order.subtotal), amount: num(order.subtotal) }] as never,
        totals: { subtotal: num(order.subtotal), discount: num(order.discount), total: num(order.total), currency: order.currency, taxNote: 'Prices are inclusive of applicable taxes.' },
      },
    });
    await enqueueEmail(tx, {
      templateCode: 'PAYMENT_SUCCESS',
      to: user.email,
      userId: user.id,
      vars: { firstName: user.firstName, examName: exam.name, orderNo: order.orderNo, amount: money(num(order.total), order.currency), invoiceUrl: `${env.WEB_URL}/purchases` },
    });
    await audit(tx, { action: 'ORDER_PAID', entityType: 'order', entityId: order.id, after: { orderNo: order.orderNo, paymentId, invoiceNo } });
    return { order: updated, duplicate: false, newlyPaid: true };
  });
  if (result.duplicate) logger.warn({ paymentId, orderId: result.order.id }, 'duplicate successful payment – order flagged for review');
  return result;
}

export async function failPayment(paymentId: string, reason: string | null) {
  await prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
    if (payment.status === 'SUCCEEDED' || payment.status === 'FAILED') return;
    const order = await lockOrder(tx, payment.orderId);
    await tx.payment.update({ where: { id: paymentId }, data: { status: 'FAILED', failureReason: reason ?? 'Payment failed' } });
    if (order.status === 'PENDING') {
      await tx.order.update({ where: { id: order.id }, data: { status: 'FAILED' } });
      const [user, exam] = await Promise.all([tx.user.findUniqueOrThrow({ where: { id: order.userId } }), tx.exam.findUniqueOrThrow({ where: { id: order.examId } })]);
      await enqueueEmail(tx, { templateCode: 'PAYMENT_FAILED', to: user.email, userId: user.id, vars: { firstName: user.firstName, examName: exam.name, orderNo: order.orderNo, retryUrl: `${env.WEB_URL}/checkout/${order.id}` } });
    }
  });
}

/** Webhook processing with event-id idempotency (PRD §34, EC-31). */
export async function handleWebhook(providerName: string, headers: Record<string, string | string[] | undefined>, rawBody: Buffer) {
  const provider = getProvider(providerName);
  const valid = provider.verifyWebhook(headers, rawBody);
  let event: ProviderEvent | null = null;
  try {
    event = provider.parseEvent(rawBody);
  } catch {
    event = null;
  }
  const eventId = event?.eventId ?? `invalid_${Date.now()}`;
  const existing = await prisma.webhookEvent.findUnique({ where: { provider_eventId: { provider: providerName, eventId } } });
  if (existing?.processedAt) return { duplicate: true };
  const record =
    existing ??
    (await prisma.webhookEvent.create({
      data: { provider: providerName, eventId, type: event?.type ?? 'unknown', payload: safeJson(rawBody) as never, signatureValid: valid },
    }));
  if (!valid) throw errors.badRequest('INVALID_SIGNATURE', 'Invalid webhook signature.');
  if (!event) throw errors.badRequest('INVALID_PAYLOAD', 'Unrecognised webhook payload.');
  try {
    const payment = await prisma.payment.findUnique({ where: { id: event.paymentId } });
    if (!payment) throw new Error(`Unknown payment reference ${event.paymentId}`);
    if (event.type === 'payment.succeeded') {
      if (Math.abs(num(payment.amount) - event.amount) > 0.001) throw new Error('Amount mismatch');
      await fulfilPayment(payment.id, { providerPaymentId: event.providerPaymentId, method: event.method });
    } else if (event.type === 'payment.failed') {
      await failPayment(payment.id, event.failureReason ?? null);
    }
    await prisma.webhookEvent.update({ where: { id: record.id }, data: { processedAt: new Date(), error: null } });
    return { duplicate: false };
  } catch (e) {
    await prisma.webhookEvent.update({ where: { id: record.id }, data: { error: (e as Error).message.slice(0, 500) } });
    throw e;
  }
}

function safeJson(raw: Buffer) {
  try {
    return JSON.parse(raw.toString('utf8'));
  } catch {
    return { raw: raw.toString('utf8').slice(0, 2000) };
  }
}

/** Reconciliation (EC-29): heal missed webhooks and expire stale orders. */
export async function reconcilePayments() {
  const stale = await prisma.payment.findMany({ where: { status: 'PENDING', provider: { not: 'none' }, createdAt: { lt: new Date(Date.now() - 10 * 60_000) } }, take: 50 });
  for (const p of stale) await reconcilePayment(p.id).catch((err) => logger.error({ err, paymentId: p.id }, 'reconcile failed'));
  const expired = await prisma.order.updateMany({ where: { status: { in: ['PENDING', 'FAILED'] }, expiresAt: { lt: new Date() } }, data: { status: 'EXPIRED' } });
  return { reconciled: stale.length, expired: expired.count };
}

export async function reconcilePayment(paymentId: string) {
  const p = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
  if (p.status !== 'PENDING') return p.status;
  const status = await getProvider(p.provider).fetchStatus(p);
  if (status.status === 'SUCCEEDED') await fulfilPayment(p.id, { providerPaymentId: status.providerPaymentId });
  else if (status.status === 'FAILED') await failPayment(p.id, status.failureReason ?? null);
  return status.status;
}

export async function refundPayment(paymentId: string, reason: string, actorId: string) {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId }, include: { refunds: true, order: true } });
  if (!payment) throw errors.notFound('Payment');
  if (payment.status !== 'SUCCEEDED') throw errors.conflict('NOT_REFUNDABLE', 'Only successful payments can be refunded.');
  if (payment.refunds.some((r) => r.status === 'SUCCEEDED' || r.status === 'PENDING')) throw errors.conflict('ALREADY_REFUNDED', 'This payment has already been refunded.');
  const amount = num(payment.amount);
  const refund = await prisma.refund.create({ data: { paymentId, amount, reason, createdById: actorId, status: 'PENDING' } });
  let providerResult: { providerRefundId: string; status: 'SUCCEEDED' | 'FAILED' };
  try {
    providerResult = payment.provider === 'none' ? { providerRefundId: 'none', status: 'SUCCEEDED' } : await getProvider(payment.provider).refund(payment, amount);
  } catch (e) {
    await prisma.refund.update({ where: { id: refund.id }, data: { status: 'FAILED' } });
    throw errors.conflict('REFUND_FAILED', `The payment provider rejected the refund: ${(e as Error).message}`);
  }
  await prisma.$transaction(async (tx) => {
    await tx.refund.update({ where: { id: refund.id }, data: { status: providerResult.status, providerRefundId: providerResult.providerRefundId } });
    if (providerResult.status !== 'SUCCEEDED') return;
    const order = await lockOrder(tx, payment.orderId);
    const otherPaid = await tx.payment.count({ where: { orderId: order.id, status: 'SUCCEEDED', id: { not: paymentId }, refunds: { none: { status: 'SUCCEEDED' } } } });
    if (otherPaid === 0) {
      await tx.order.update({ where: { id: order.id }, data: { status: 'REFUNDED', needsReview: false } });
      await tx.entitlement.updateMany({ where: { orderId: order.id, status: 'ACTIVE' }, data: { status: 'REVOKED', reason: `Refunded: ${reason}` } });
    } else {
      await tx.order.update({ where: { id: order.id }, data: { needsReview: false } });
    }
    const [user, exam] = await Promise.all([tx.user.findUniqueOrThrow({ where: { id: order.userId } }), tx.exam.findUniqueOrThrow({ where: { id: order.examId } })]);
    await enqueueEmail(tx, { templateCode: 'REFUND_PROCESSED', to: user.email, userId: user.id, vars: { firstName: user.firstName, examName: exam.name, orderNo: order.orderNo, amount: money(amount, payment.currency) } });
  });
  return prisma.refund.findUniqueOrThrow({ where: { id: refund.id } });
}
