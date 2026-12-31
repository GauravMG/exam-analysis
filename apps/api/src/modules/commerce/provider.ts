/**
 * Payment provider adapter (PRD §34). The platform does not assume a gateway; a provider
 * implements this interface. A `mock` provider ships for development, demos and tests.
 */
import type { Order, Payment } from '@prisma/client';
import { env } from '../../config/env.js';
import { hmacSha256, randomToken, safeEqual } from '../../lib/crypto.js';

export interface ProviderEvent {
  eventId: string;
  type: 'payment.succeeded' | 'payment.failed' | 'refund.succeeded';
  paymentId: string; // our internal payment id (provider echoes it back as reference)
  providerPaymentId: string | null;
  amount: number;
  method?: string | null;
  failureReason?: string | null;
}

export interface PaymentProvider {
  name: string;
  createCheckout(order: Order, payment: Payment): Promise<{ providerOrderId: string; checkoutUrl: string }>;
  verifyWebhook(headers: Record<string, string | string[] | undefined>, rawBody: Buffer): boolean;
  parseEvent(rawBody: Buffer): ProviderEvent;
  refund(payment: Payment, amount: number): Promise<{ providerRefundId: string; status: 'SUCCEEDED' | 'FAILED' }>;
  fetchStatus(payment: Payment): Promise<{ status: 'PENDING' | 'SUCCEEDED' | 'FAILED'; providerPaymentId: string | null; failureReason?: string | null }>;
}

export const MOCK_SIGNATURE_HEADER = 'x-mock-signature';

export const mockProvider: PaymentProvider = {
  name: 'mock',
  async createCheckout(_order, payment) {
    return { providerOrderId: `mock_order_${payment.id.slice(0, 8)}`, checkoutUrl: `${env.WEB_URL}/checkout/mock/${payment.id}` };
  },
  verifyWebhook(headers, rawBody) {
    const sig = headers[MOCK_SIGNATURE_HEADER];
    if (typeof sig !== 'string') return false;
    return safeEqual(sig, hmacSha256(env.PAYMENT_WEBHOOK_SECRET, rawBody));
  },
  parseEvent(rawBody) {
    const body = JSON.parse(rawBody.toString('utf8'));
    return {
      eventId: String(body.id),
      type: body.type,
      paymentId: String(body.data.reference),
      providerPaymentId: body.data.payment_id ?? null,
      amount: Number(body.data.amount),
      method: body.data.method ?? null,
      failureReason: body.data.failure_reason ?? null,
    };
  },
  async refund() {
    return { providerRefundId: `mock_rfnd_${randomToken(8)}`, status: 'SUCCEEDED' };
  },
  async fetchStatus(payment) {
    const raw = (payment.raw ?? {}) as { mockStatus?: 'SUCCEEDED' | 'FAILED'; mockPaymentId?: string; failureReason?: string };
    if (raw.mockStatus) return { status: raw.mockStatus, providerPaymentId: raw.mockPaymentId ?? null, failureReason: raw.failureReason ?? null };
    return { status: 'PENDING', providerPaymentId: null };
  },
};

/** Builds a signed mock webhook payload (used by the mock checkout page and tests). */
export function buildMockWebhook(event: { type: ProviderEvent['type']; reference: string; paymentId: string; amount: number; failureReason?: string; eventId?: string }) {
  const body = JSON.stringify({
    id: event.eventId ?? `evt_${randomToken(10)}`,
    type: event.type,
    created: Math.floor(Date.now() / 1000),
    data: { reference: event.reference, payment_id: event.paymentId, amount: event.amount, method: 'mock_upi', failure_reason: event.failureReason ?? null },
  });
  return { body, signature: hmacSha256(env.PAYMENT_WEBHOOK_SECRET, body) };
}

const providers: Record<string, PaymentProvider> = { mock: mockProvider };

export function getProvider(name: string): PaymentProvider {
  const p = providers[name];
  if (!p) throw new Error(`Payment provider "${name}" is not configured.`);
  return p;
}

export function registerProvider(p: PaymentProvider) {
  providers[p.name] = p;
}
