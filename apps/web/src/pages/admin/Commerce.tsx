import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Download, Plus } from 'lucide-react';
import { api, download, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate, fmtDateTime, fmtMoney, fromLocalInput, toLocalInput } from '@/lib/format';
import { Alert, Badge, Button, Card, Checkbox, ConfirmDialog, DataTable, ErrorState, Field, Input, KeyValue, Modal, PageHeader, Pagination, Select, Spinner, StatusBadge } from '@/components/ui';
import { FilterBar, FilterSelect, SearchBox, useAction, useList, numOrNull } from './common';
import type { OrderView } from '@/pages/user/Commerce';

type AdminOrder = OrderView & { user: { id: string; email: string; firstName: string; lastName: string | null } };

export function OrdersPage() {
  const nav = useNavigate();
  const list = useList<AdminOrder>('admin-orders', '/admin/commerce/orders');
  return (
    <div>
      <PageHeader title="Orders" />
      <FilterBar>
        <SearchBox value={list.params.q ?? ''} onChange={(v) => list.set('q', v)} placeholder="Order no. or email" />
        <FilterSelect label="Status" value={list.params.status ?? ''} onChange={(v) => list.set('status', v)} options={['PENDING', 'PAID', 'FAILED', 'EXPIRED', 'REFUNDED', 'CANCELLED'].map((s) => [s, s])} />
        <FilterSelect label="Review" value={list.params.needsReview ?? ''} onChange={(v) => list.set('needsReview', v)} options={[['true', 'Needs review (duplicate payment)']]} />
      </FilterBar>
      {list.error ? <ErrorState error={list.error} /> : (
        <>
          <DataTable
            loading={list.isLoading}
            rows={list.rows}
            onRowClick={(o) => nav(`/admin/orders/${o.id}`)}
            columns={[
              { key: 'no', header: 'Order', render: (o) => <><p className="font-medium">{o.orderNo}</p><p className="text-xs text-slate-500">{fmtDateTime(o.createdAt)}</p></> },
              { key: 'u', header: 'Customer', render: (o) => o.user.email },
              { key: 'e', header: 'Exam', render: (o) => o.exam.name },
              { key: 't', header: 'Total', render: (o) => <>{fmtMoney(o.total, o.currency)}{o.coupon && <p className="text-xs text-emerald-700">{o.coupon}</p>}</> },
              { key: 's', header: 'Status', render: (o) => <div className="flex flex-col items-start gap-1"><StatusBadge status={o.status} />{o.needsReview && <Badge tone="red">Needs review</Badge>}</div> },
              { key: 'i', header: 'Invoice', render: (o) => o.invoice?.invoiceNo ?? '—' },
            ]}
          />
          <Pagination meta={list.meta} onPage={(p) => list.set('page', String(p))} />
        </>
      )}
    </div>
  );
}

interface OrderDetailData extends AdminOrder {
  attemptsByUser: number;
  payments: (OrderView['payments'][number] & { refunds: { id: string; amount: number; status: string; reason: string; createdAt: string }[]; raw: unknown })[];
  webhooks: { id: string; eventId: string; type: string; signatureValid: boolean; processedAt: string | null; error: string | null; createdAt: string }[];
}

export function OrderDetail() {
  const { id = '' } = useParams();
  const { can } = useAuth();
  const q = useQuery({ queryKey: ['admin-order', id], queryFn: async () => (await api.get<OrderDetailData>(`/admin/commerce/orders/${id}`)).data });
  const [refund, setRefund] = useState<string | null>(null);
  const doRefund = useAction((reason: string) => api.post(`/admin/commerce/payments/${refund}/refund`, { reason }), { success: 'Refund processed', invalidate: ['admin-order', 'admin-orders'], onSuccess: () => setRefund(null) });
  const reconcile = useAction((pid: string) => api.post<{ status: string }>(`/admin/commerce/payments/${pid}/reconcile`), { success: (r) => `Provider status: ${r.data.status}`, invalidate: ['admin-order'] });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} />;
  const o = q.data!;
  return (
    <div className="space-y-4">
      <PageHeader back={<Link to="/admin/orders" className="text-sm text-brand-700 hover:underline">← Orders</Link>} title={`Order ${o.orderNo}`} subtitle={<StatusBadge status={o.status} />} actions={o.invoice && <Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={() => download(`/admin/commerce/orders/${o.id}/invoice.pdf`).catch((e) => toast.error(errorMessage(e)))}>Invoice {o.invoice.invoiceNo}</Button>} />
      {o.needsReview && <Alert tone="red" title="Duplicate payment detected">More than one successful payment exists for this order. Refund the duplicate payment below.</Alert>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Order">
          <KeyValue items={[
            ['Customer', <Link className="text-brand-700" to={`/admin/users/${o.user.id}`}>{o.user.email}</Link>],
            ['Exam', o.exam.name],
            ['Subtotal', fmtMoney(o.subtotal, o.currency)],
            ['Discount', `${fmtMoney(o.discount, o.currency)}${o.coupon ? ` (${o.coupon})` : ''}`],
            ['Total', fmtMoney(o.total, o.currency)],
            ['Created', fmtDateTime(o.createdAt)],
            ['Paid', fmtDateTime(o.paidAt)],
            ['Entitlement', o.entitlement ? o.entitlement.status : '—'],
            ['Customer attempts on exam', o.attemptsByUser],
          ]} />
          {o.attemptsByUser > 0 && o.status === 'PAID' && <Alert tone="amber" className="mt-3">The customer has already attempted this exam. Refund policy (OD-19) recommends refunds only before the first attempt.</Alert>}
        </Card>
        <Card title="Payments" padded={false}>
          <DataTable rows={o.payments} empty="No payment attempts." columns={[
            { key: 'p', header: 'Payment', render: (p) => <><p className="font-mono text-xs">{p.providerPaymentId ?? p.id.slice(0, 8)}</p><p className="text-xs text-slate-500">{p.provider} · {fmtDateTime(p.createdAt)}</p></> },
            { key: 'a', header: 'Amount', render: (p) => fmtMoney(p.amount, o.currency) },
            { key: 's', header: 'Status', render: (p) => <>{<StatusBadge status={p.refunds.some((r) => r.status === 'SUCCEEDED') ? 'REFUNDED' : p.status} />}{p.failureReason && <p className="text-xs text-red-600">{p.failureReason}</p>}</> },
            { key: 'act', header: '', render: (p) => (
              <div className="flex gap-1">
                {p.status === 'SUCCEEDED' && !p.refunds.length && can('payment.refund') && <Button size="sm" variant="danger" onClick={() => setRefund(p.id)}>Refund</Button>}
                {p.status === 'PENDING' && <Button size="sm" variant="secondary" onClick={() => reconcile.mutate(p.id)}>Check provider</Button>}
              </div>
            ) },
          ]} />
        </Card>
      </div>
      <Card title="Webhook events" padded={false}>
        <DataTable rows={o.webhooks} empty="No webhook events." columns={[
          { key: 'at', header: 'Received', render: (w) => fmtDateTime(w.createdAt) },
          { key: 'id', header: 'Event', render: (w) => <span className="font-mono text-xs">{w.eventId}</span> },
          { key: 't', header: 'Type', render: (w) => w.type },
          { key: 'sig', header: 'Signature', render: (w) => (w.signatureValid ? <Badge tone="green">Valid</Badge> : <Badge tone="red">Invalid</Badge>) },
          { key: 'p', header: 'Processed', render: (w) => (w.processedAt ? fmtDateTime(w.processedAt) : w.error ? <span className="text-xs text-red-600">{w.error}</span> : '—') },
        ]} />
      </Card>
      <ConfirmDialog open={!!refund} onClose={() => setRefund(null)} onConfirm={(r) => doRefund.mutate(r)} title="Refund payment" message="The full amount is refunded through the payment provider and the customer's access to the exam is revoked. Existing results are retained." requireReason="Reason" tone="danger" confirmLabel="Refund" loading={doRefund.isPending} />
    </div>
  );
}

export function PaymentsPage() {
  const nav = useNavigate();
  const list = useList<{ id: string; provider: string; providerPaymentId: string | null; amount: number; currency: string; status: string; method: string | null; failureReason: string | null; createdAt: string; refunded: boolean; order: { id: string; orderNo: string; user: { email: string }; exam: { name: string } } }>('admin-payments', '/admin/commerce/payments');
  return (
    <div>
      <PageHeader title="Payments" />
      <FilterBar>
        <SearchBox value={list.params.q ?? ''} onChange={(v) => list.set('q', v)} placeholder="Transaction ID or order no." />
        <FilterSelect label="Status" value={list.params.status ?? ''} onChange={(v) => list.set('status', v)} options={['CREATED', 'PENDING', 'SUCCEEDED', 'FAILED'].map((s) => [s, s])} />
      </FilterBar>
      <DataTable
        loading={list.isLoading}
        rows={list.rows}
        onRowClick={(p) => nav(`/admin/orders/${p.order.id}`)}
        columns={[
          { key: 'd', header: 'Date', render: (p) => fmtDateTime(p.createdAt) },
          { key: 'tx', header: 'Transaction', render: (p) => <><p className="font-mono text-xs">{p.providerPaymentId ?? '—'}</p><p className="text-xs text-slate-500">{p.provider}</p></> },
          { key: 'o', header: 'Order', render: (p) => <><p>{p.order.orderNo}</p><p className="text-xs text-slate-500">{p.order.user.email}</p></> },
          { key: 'e', header: 'Exam', render: (p) => p.order.exam.name },
          { key: 'a', header: 'Amount', render: (p) => fmtMoney(p.amount, p.currency) },
          { key: 's', header: 'Status', render: (p) => <>{<StatusBadge status={p.refunded ? 'REFUNDED' : p.status} />}{p.failureReason && <p className="text-xs text-red-600">{p.failureReason}</p>}</> },
        ]}
      />
      <Pagination meta={list.meta} onPage={(p) => list.set('page', String(p))} />
    </div>
  );
}

interface Coupon {
  id: string;
  code: string;
  description: string | null;
  type: 'PERCENT' | 'FLAT';
  value: number;
  maxDiscount: number | null;
  minAmount: number | null;
  validFrom: string | null;
  validTo: string | null;
  usageLimit: number | null;
  perUserLimit: number | null;
  examIds: string[];
  isActive: boolean;
  used: number;
}

export function CouponsPage() {
  const q = useQuery({ queryKey: ['coupons'], queryFn: async () => (await api.get<Coupon[]>('/admin/commerce/coupons')).data });
  const [edit, setEdit] = useState<Partial<Coupon> | null>(null);
  return (
    <div>
      <PageHeader title="Coupons" actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setEdit({ type: 'PERCENT', isActive: true, examIds: [] })}>New coupon</Button>} />
      <DataTable
        loading={q.isLoading}
        rows={q.data}
        columns={[
          { key: 'c', header: 'Code', render: (c) => <><p className="font-mono font-semibold">{c.code}</p><p className="text-xs text-slate-500">{c.description}</p></> },
          { key: 'v', header: 'Discount', render: (c) => (c.type === 'PERCENT' ? `${c.value}%${c.maxDiscount ? ` (max ${fmtMoney(c.maxDiscount)})` : ''}` : fmtMoney(c.value)) },
          { key: 'u', header: 'Used', render: (c) => `${c.used}${c.usageLimit ? ` / ${c.usageLimit}` : ''}` },
          { key: 'valid', header: 'Valid', render: (c) => `${c.validFrom ? fmtDate(c.validFrom) : 'Now'} → ${c.validTo ? fmtDate(c.validTo) : 'No end'}` },
          { key: 'scope', header: 'Exams', render: (c) => (c.examIds.length ? `${c.examIds.length} exam(s)` : 'All paid exams') },
          { key: 's', header: 'Status', render: (c) => (c.isActive ? <Badge tone="green">Active</Badge> : <Badge>Inactive</Badge>) },
          { key: 'a', header: '', render: (c) => <Button size="sm" variant="secondary" onClick={() => setEdit(c)}>Edit</Button> },
        ]}
      />
      {edit && <CouponModal value={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function CouponModal({ value, onClose }: { value: Partial<Coupon>; onClose: () => void }) {
  const exams = useQuery({ queryKey: ['exam-options-paid'], queryFn: async () => (await api.get<{ id: string; name: string }[]>('/admin/exams?pageSize=100&isFree=false')).data });
  const [v, setV] = useState({
    code: value.code ?? '', description: value.description ?? '', type: value.type ?? 'PERCENT', value: value.value !== undefined ? String(value.value) : '', maxDiscount: value.maxDiscount ? String(value.maxDiscount) : '', minAmount: value.minAmount ? String(value.minAmount) : '',
    validFrom: toLocalInput(value.validFrom), validTo: toLocalInput(value.validTo), usageLimit: value.usageLimit ? String(value.usageLimit) : '', perUserLimit: value.perUserLimit ? String(value.perUserLimit) : '', examIds: value.examIds ?? [], isActive: value.isActive ?? true,
  });
  const body = { ...v, value: Number(v.value), maxDiscount: numOrNull(v.maxDiscount), minAmount: numOrNull(v.minAmount), usageLimit: numOrNull(v.usageLimit), perUserLimit: numOrNull(v.perUserLimit), validFrom: fromLocalInput(v.validFrom), validTo: fromLocalInput(v.validTo), description: v.description || null };
  const save = useAction(() => (value.id ? api.patch(`/admin/commerce/coupons/${value.id}`, body) : api.post('/admin/commerce/coupons', body)), { success: 'Coupon saved', invalidate: ['coupons'], onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title={value.id ? 'Edit coupon' : 'New coupon'} size="lg" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Code" required><Input value={v.code} onChange={(e) => setV({ ...v, code: e.target.value.toUpperCase() })} /></Field>
        <Field label="Description"><Input value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field>
        <Field label="Type"><Select value={v.type} onChange={(e) => setV({ ...v, type: e.target.value as 'PERCENT' | 'FLAT' })}><option value="PERCENT">Percentage</option><option value="FLAT">Flat amount</option></Select></Field>
        <Field label={v.type === 'PERCENT' ? 'Percent off' : 'Amount off'} required><Input type="number" min={0} value={v.value} onChange={(e) => setV({ ...v, value: e.target.value })} /></Field>
        <Field label="Maximum discount"><Input type="number" min={0} value={v.maxDiscount} onChange={(e) => setV({ ...v, maxDiscount: e.target.value })} /></Field>
        <Field label="Minimum order amount"><Input type="number" min={0} value={v.minAmount} onChange={(e) => setV({ ...v, minAmount: e.target.value })} /></Field>
        <Field label="Valid from"><Input type="datetime-local" value={v.validFrom} onChange={(e) => setV({ ...v, validFrom: e.target.value })} /></Field>
        <Field label="Valid to"><Input type="datetime-local" value={v.validTo} onChange={(e) => setV({ ...v, validTo: e.target.value })} /></Field>
        <Field label="Total usage limit"><Input type="number" min={1} value={v.usageLimit} onChange={(e) => setV({ ...v, usageLimit: e.target.value })} /></Field>
        <Field label="Per-user limit"><Input type="number" min={1} value={v.perUserLimit} onChange={(e) => setV({ ...v, perUserLimit: e.target.value })} /></Field>
        <Field label="Applicable exams (none = all)" className="sm:col-span-2">
          <div className="max-h-32 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2">
            {exams.data?.map((e) => <Checkbox key={e.id} label={e.name} checked={v.examIds.includes(e.id)} onChange={(x) => setV({ ...v, examIds: x ? [...v.examIds, e.id] : v.examIds.filter((i) => i !== e.id) })} />)}
            {!exams.data?.length && <p className="text-xs text-slate-500">No paid exams.</p>}
          </div>
        </Field>
        <Checkbox label="Active" checked={v.isActive} onChange={(x) => setV({ ...v, isActive: x })} />
      </div>
    </Modal>
  );
}

export function EntitlementsPage() {
  const list = useList<{ id: string; status: string; source: string; validUntil: string | null; reason: string | null; createdAt: string; user: { email: string; firstName: string }; exam: { name: string; code: string }; order: { orderNo: string } | null }>('entitlements', '/admin/commerce/entitlements');
  const exams = useQuery({ queryKey: ['exam-options-paid'], queryFn: async () => (await api.get<{ id: string; name: string }[]>('/admin/exams?pageSize=100&isFree=false')).data });
  const [grant, setGrant] = useState(false);
  const [g, setG] = useState({ email: '', examId: '', reason: '' });
  const [revoke, setRevoke] = useState<string | null>(null);
  const doGrant = useAction(() => api.post('/admin/commerce/entitlements', g), { success: 'Access granted', invalidate: ['entitlements'], onSuccess: () => setGrant(false) });
  const doRevoke = useAction((reason: string) => api.post(`/admin/commerce/entitlements/${revoke}/revoke`, { reason }), { success: 'Access revoked', invalidate: ['entitlements'], onSuccess: () => setRevoke(null) });
  return (
    <div>
      <PageHeader title="Entitlements" subtitle="Who can attempt which paid exam." actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setGrant(true)}>Grant access</Button>} />
      <FilterBar>
        <SearchBox value={list.params.q ?? ''} onChange={(v) => list.set('q', v)} placeholder="Email or exam" />
        <FilterSelect label="Status" value={list.params.status ?? ''} onChange={(v) => list.set('status', v)} options={[['ACTIVE', 'Active'], ['REVOKED', 'Revoked'], ['EXPIRED', 'Expired']]} />
      </FilterBar>
      <DataTable loading={list.isLoading} rows={list.rows} columns={[
        { key: 'u', header: 'User', render: (e) => e.user.email },
        { key: 'e', header: 'Exam', render: (e) => e.exam.name },
        { key: 'src', header: 'Source', render: (e) => (e.source === 'PURCHASE' ? `Purchase ${e.order?.orderNo ?? ''}` : 'Admin grant') },
        { key: 's', header: 'Status', render: (e) => <><StatusBadge status={e.status} />{e.reason && <p className="text-xs text-slate-500">{e.reason}</p>}</> },
        { key: 'c', header: 'Since', render: (e) => fmtDate(e.createdAt) },
        { key: 'a', header: '', render: (e) => e.status === 'ACTIVE' && <Button size="sm" variant="ghost" className="text-red-600" onClick={() => setRevoke(e.id)}>Revoke</Button> },
      ]} />
      <Pagination meta={list.meta} onPage={(p) => list.set('page', String(p))} />
      <Modal open={grant} onClose={() => setGrant(false)} title="Grant exam access" footer={<><Button variant="secondary" onClick={() => setGrant(false)}>Cancel</Button><Button loading={doGrant.isPending} onClick={() => doGrant.mutate()}>Grant</Button></>}>
        <div className="space-y-3">
          <Field label="User email" required><Input value={g.email} onChange={(e) => setG({ ...g, email: e.target.value })} /></Field>
          <Field label="Exam" required><Select value={g.examId} onChange={(e) => setG({ ...g, examId: e.target.value })}><option value="">Select…</option>{exams.data?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>
          <Field label="Reason" required><Input value={g.reason} onChange={(e) => setG({ ...g, reason: e.target.value })} /></Field>
        </div>
      </Modal>
      <ConfirmDialog open={!!revoke} onClose={() => setRevoke(null)} onConfirm={(r) => doRevoke.mutate(r)} title="Revoke access" requireReason="Reason" tone="danger" loading={doRevoke.isPending} />
    </div>
  );
}
