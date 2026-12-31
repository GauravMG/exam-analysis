import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CheckCircle2, CreditCard, Download, ShieldCheck, XCircle } from 'lucide-react';
import { api, download, errorMessage } from '@/lib/api';
import { fmtDateTime, fmtMoney } from '@/lib/format';
import { Alert, Button, Card, DataTable, EmptyState, ErrorState, Field, Input, PageHeader, Spinner, StatusBadge, Tabs } from '@/components/ui';

export interface OrderView {
  id: string;
  orderNo: string;
  status: string;
  exam: { id: string; name: string; slug: string; code: string };
  currency: string;
  subtotal: number;
  discount: number;
  total: number;
  coupon: string | null;
  createdAt: string;
  paidAt: string | null;
  expiresAt: string;
  needsReview?: boolean;
  payments: { id: string; provider: string; providerPaymentId: string | null; status: string; amount: number; method: string | null; failureReason: string | null; createdAt: string }[];
  invoice: { invoiceNo: string; issuedAt: string } | null;
  entitlement: { status: string; validUntil: string | null } | null;
}

export function Purchases() {
  const [tab, setTab] = useState<'orders' | 'payments'>('orders');
  const orders = useQuery({ queryKey: ['my-orders'], queryFn: async () => (await api.get<OrderView[]>('/me/orders')).data });
  const payments = useQuery({
    queryKey: ['my-payments'],
    queryFn: async () => (await api.get<{ id: string; orderNo: string; exam: string; transactionId: string | null; status: string; amount: number; currency: string; method: string | null; failureReason: string | null; createdAt: string; refunded: boolean }[]>('/me/payments')).data,
    enabled: tab === 'payments',
  });
  return (
    <div className="space-y-4">
      <PageHeader title="Purchases" subtitle="Your orders, payments and invoices." />
      <Tabs active={tab} onChange={setTab} tabs={[{ key: 'orders', label: 'Purchase history' }, { key: 'payments', label: 'Payment history' }]} />
      {tab === 'orders' ? (
        orders.error ? <ErrorState error={orders.error} /> : (
          <DataTable
            loading={orders.isLoading}
            rows={orders.data}
            empty={<EmptyState title="No purchases yet" action={<Button to="/exams?isFree=false">Browse premium exams</Button>} />}
            columns={[
              { key: 'orderNo', header: 'Order', render: (o) => <><p className="font-medium">{o.orderNo}</p><p className="text-xs text-slate-500">{fmtDateTime(o.createdAt)}</p></> },
              { key: 'exam', header: 'Exam', render: (o) => <Link to={`/exams/${o.exam.slug}`} className="hover:text-brand-700">{o.exam.name}</Link> },
              { key: 'total', header: 'Amount', render: (o) => <>{fmtMoney(o.total, o.currency)}{o.discount > 0 && <p className="text-xs text-emerald-700">Saved {fmtMoney(o.discount, o.currency)}</p>}</> },
              { key: 'status', header: 'Status', render: (o) => <StatusBadge status={o.status} /> },
              {
                key: 'act',
                header: '',
                render: (o) =>
                  o.invoice ? (
                    <Button size="sm" variant="secondary" icon={<Download className="h-4 w-4" />} onClick={() => download(`/orders/${o.id}/invoice.pdf`).catch((e) => toast.error(errorMessage(e)))}>Invoice</Button>
                  ) : ['PENDING', 'FAILED'].includes(o.status) && new Date(o.expiresAt) > new Date() ? (
                    <Button to={`/checkout/${o.id}`} size="sm">Pay now</Button>
                  ) : null,
              },
            ]}
          />
        )
      ) : (
        <DataTable
          loading={payments.isLoading}
          rows={payments.data}
          empty="No payments yet."
          columns={[
            { key: 'createdAt', header: 'Date', render: (p) => fmtDateTime(p.createdAt) },
            { key: 'orderNo', header: 'Order', render: (p) => p.orderNo },
            { key: 'exam', header: 'Exam', render: (p) => p.exam },
            { key: 'tx', header: 'Transaction ID', render: (p) => <span className="font-mono text-xs">{p.transactionId ?? '—'}</span> },
            { key: 'amount', header: 'Amount', render: (p) => fmtMoney(p.amount, p.currency) },
            { key: 'status', header: 'Status', render: (p) => <>{<StatusBadge status={p.refunded ? 'REFUNDED' : p.status} />}{p.failureReason && <p className="text-xs text-red-600">{p.failureReason}</p>}</> },
          ]}
        />
      )}
    </div>
  );
}

export function Checkout() {
  const { orderId = '' } = useParams();
  const qc = useQueryClient();
  const nav = useNavigate();
  const [coupon, setCoupon] = useState('');
  const [couponErr, setCouponErr] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ['order', orderId],
    queryFn: async () => (await api.get<OrderView>(`/orders/${orderId}`)).data,
    refetchInterval: (query) => (query.state.data?.payments.some((p) => p.status === 'PENDING') ? 4000 : false),
  });
  const applyCoupon = useMutation({
    mutationFn: async (code: string | null) => (await api.post<OrderView>(`/orders/${orderId}/coupon`, { couponCode: code })).data,
    onSuccess: (o) => {
      qc.setQueryData(['order', orderId], o);
      setCouponErr(null);
      toast.success(o.coupon ? `Coupon ${o.coupon} applied` : 'Coupon removed');
    },
    onError: (e) => setCouponErr(errorMessage(e)),
  });
  const pay = useMutation({
    mutationFn: async () => (await api.post<{ checkoutUrl: string | null; completed: boolean; paymentId: string }>(`/orders/${orderId}/pay`)).data,
    onSuccess: (r) => {
      if (r.completed) {
        qc.invalidateQueries();
        toast.success('Purchase complete!');
      } else if (r.checkoutUrl) {
        const u = new URL(r.checkoutUrl, window.location.origin);
        // The mock gateway is part of this app; real providers redirect to their own domain.
        if (u.origin === window.location.origin || u.pathname.startsWith('/checkout/mock/')) nav(u.pathname);
        else window.location.href = r.checkoutUrl;
      }
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const verify = useMutation({ mutationFn: async () => (await api.post<OrderView>(`/orders/${orderId}/verify`)).data, onSuccess: (o) => qc.setQueryData(['order', orderId], o) });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const o = q.data!;
  const payable = ['PENDING', 'FAILED'].includes(o.status) && new Date(o.expiresAt) > new Date();
  const lastPayment = o.payments[0];
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader title="Checkout" subtitle={`Order ${o.orderNo}`} />
      {o.status === 'PAID' ? (
        <Card>
          <div className="flex flex-col items-center text-center">
            <CheckCircle2 className="h-12 w-12 text-emerald-600" />
            <h2 className="mt-2 text-lg font-semibold">Payment successful</h2>
            <p className="text-sm text-slate-600">You now have access to <strong>{o.exam.name}</strong>.</p>
            <div className="mt-4 flex gap-2">
              <Button to={`/exams/${o.exam.slug}/instructions`}>Start exam</Button>
              {o.invoice && <Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={() => download(`/orders/${o.id}/invoice.pdf`).catch((e) => toast.error(errorMessage(e)))}>Invoice {o.invoice.invoiceNo}</Button>}
            </div>
          </div>
        </Card>
      ) : (
        <>
          {lastPayment?.status === 'FAILED' && <Alert tone="red" title="Payment failed">{lastPayment.failureReason ?? 'Your payment could not be completed.'} No money was deducted. You can try again.</Alert>}
          {lastPayment?.status === 'PENDING' && (
            <Alert tone="blue" title="Confirming your payment…">
              This can take a few minutes. <button className="underline" onClick={() => verify.mutate()}>Check status now</button>
            </Alert>
          )}
          {!payable && <Alert tone="amber">This order is {o.status.toLowerCase()}. <Link to={`/exams/${o.exam.slug}`} className="underline">Start a new purchase</Link>.</Alert>}
          <Card title="Order summary">
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between"><dt>{o.exam.name}</dt><dd>{fmtMoney(o.subtotal, o.currency)}</dd></div>
              {o.discount > 0 && <div className="flex justify-between text-emerald-700"><dt>Discount ({o.coupon})</dt><dd>−{fmtMoney(o.discount, o.currency)}</dd></div>}
              <div className="flex justify-between border-t border-slate-100 pt-2 text-base font-semibold"><dt>Total</dt><dd>{fmtMoney(o.total, o.currency)}</dd></div>
            </dl>
            {payable && (
              <form className="mt-4 flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); applyCoupon.mutate(coupon.trim() || null); }}>
                <Field label="Coupon code" error={couponErr ?? undefined} className="flex-1">
                  <Input value={coupon} onChange={(e) => setCoupon(e.target.value.toUpperCase())} placeholder="e.g. WELCOME50" />
                </Field>
                <Button type="submit" variant="secondary" loading={applyCoupon.isPending} disabled={!coupon.trim()}>Apply</Button>
                {o.coupon && <Button variant="ghost" onClick={() => applyCoupon.mutate(null)}>Remove</Button>}
              </form>
            )}
            {payable && (
              <Button size="lg" className="mt-6 w-full" loading={pay.isPending} icon={<CreditCard className="h-5 w-5" />} onClick={() => pay.mutate()}>
                {o.total === 0 ? 'Complete purchase' : `Pay ${fmtMoney(o.total, o.currency)}`}
              </Button>
            )}
            <p className="mt-3 flex items-center justify-center gap-1 text-xs text-slate-500"><ShieldCheck className="h-3.5 w-3.5" /> Order expires {fmtDateTime(o.expiresAt)}</p>
          </Card>
        </>
      )}
    </div>
  );
}

/** Simulated gateway page for the development `mock` payment provider. */
export function MockCheckout() {
  const { paymentId = '' } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['mock-payment', paymentId], queryFn: async () => (await api.get<{ id: string; status: string; amount: number; currency: string; orderId: string; orderNo: string; examName: string }>(`/payments/mock/${paymentId}`)).data });
  const complete = useMutation({
    mutationFn: async (outcome: 'success' | 'failure') => (await api.post<{ status: string }>(`/payments/mock/${paymentId}/complete`, { outcome })).data,
    onSuccess: async () => {
      // Order status changed server-side: drop cached order/exam data before returning
      await qc.invalidateQueries();
      nav(`/checkout/${q.data!.orderId}`);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  useEffect(() => {
    if (q.data && q.data.status !== 'PENDING') nav(`/checkout/${q.data.orderId}`, { replace: true });
  }, [q.data, nav]);
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} />;
  const p = q.data!;
  return (
    <div className="mx-auto max-w-md">
      <Card>
        <div className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">Demo payment gateway (mock provider) – no real money is charged.</div>
        <p className="text-sm text-slate-500">Paying for order {p.orderNo}</p>
        <p className="font-semibold">{p.examName}</p>
        <p className="mt-2 text-3xl font-bold">{fmtMoney(p.amount, p.currency)}</p>
        <div className="mt-6 grid gap-2">
          <Button variant="success" size="lg" loading={complete.isPending && complete.variables === 'success'} onClick={() => complete.mutate('success')} icon={<CheckCircle2 className="h-5 w-5" />}>Simulate successful payment</Button>
          <Button variant="danger" size="lg" loading={complete.isPending && complete.variables === 'failure'} onClick={() => complete.mutate('failure')} icon={<XCircle className="h-5 w-5" />}>Simulate failed payment</Button>
          <Button variant="ghost" onClick={() => nav(`/checkout/${p.orderId}`)}>Cancel and return</Button>
        </div>
      </Card>
    </div>
  );
}
