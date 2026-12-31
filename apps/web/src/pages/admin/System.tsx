import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Download } from 'lucide-react';
import { api, ApiError, download, errorMessage } from '@/lib/api';
import { fmtDateTime, titleCase } from '@/lib/format';
import { Alert, Button, Card, DataTable, Field, Input, Modal, PageHeader, Pagination, Spinner, StatusBadge, Textarea, Toggle } from '@/components/ui';
import { FilterBar, FilterSelect, SearchBox, useAction, useList } from './common';

interface AuditRow {
  id: string;
  actorLabel: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  before: unknown;
  after: unknown;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
}

export function AuditPage() {
  const list = useList<AuditRow>('audit', '/admin/audit-logs');
  const [open, setOpen] = useState<AuditRow | null>(null);
  return (
    <div>
      <PageHeader title="Audit logs" subtitle="Append-only record of administrative and security events." actions={<Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={() => download(`/admin/audit-logs?format=csv&action=${list.params.action ?? ''}&entityType=${list.params.entityType ?? ''}`)}>Export CSV</Button>} />
      <FilterBar>
        <SearchBox value={list.params.action ?? ''} onChange={(v) => list.set('action', v)} placeholder="Action (e.g. EXAM_)" />
        <SearchBox value={list.params.q ?? ''} onChange={(v) => list.set('q', v)} placeholder="Actor" />
        <FilterSelect label="Entity" value={list.params.entityType ?? ''} onChange={(v) => list.set('entityType', v)} options={['user', 'role', 'exam', 'exam_version', 'question', 'question_import', 'attempt', 'certificate', 'order', 'payment', 'coupon', 'entitlement', 'settings', 'category', 'subject'].map((e) => [e, titleCase(e)])} />
      </FilterBar>
      <DataTable loading={list.isLoading} rows={list.rows} onRowClick={setOpen} columns={[
        { key: 'at', header: 'Time', render: (r) => <span className="text-xs">{fmtDateTime(r.createdAt)}</span> },
        { key: 'a', header: 'Action', render: (r) => <span className="font-mono text-xs">{r.action}</span> },
        { key: 'by', header: 'Actor', render: (r) => <span className="text-xs">{r.actorLabel ?? 'System'}</span> },
        { key: 'e', header: 'Entity', render: (r) => <span className="text-xs">{r.entityType} {r.entityId?.slice(0, 8)}</span> },
        { key: 'ip', header: 'IP', render: (r) => <span className="text-xs">{r.ip}</span> },
      ]} />
      <Pagination meta={list.meta} onPage={(p) => list.set('page', String(p))} />
      {open && (
        <Modal open onClose={() => setOpen(null)} title={open.action} size="xl">
          <p className="mb-3 text-sm text-slate-600">{open.actorLabel ?? 'System'} · {fmtDateTime(open.createdAt)} · {open.ip} · {open.entityType} {open.entityId}</p>
          <div className="grid gap-3 md:grid-cols-2">
            <div><p className="mb-1 text-xs font-semibold uppercase text-slate-500">Before</p><pre className="max-h-96 overflow-auto rounded bg-slate-50 p-2 text-xs">{JSON.stringify(open.before, null, 2) ?? '—'}</pre></div>
            <div><p className="mb-1 text-xs font-semibold uppercase text-slate-500">After</p><pre className="max-h-96 overflow-auto rounded bg-slate-50 p-2 text-xs">{JSON.stringify(open.after, null, 2) ?? '—'}</pre></div>
          </div>
          <p className="mt-2 break-all text-xs text-slate-400">{open.userAgent}</p>
        </Modal>
      )}
    </div>
  );
}

type Settings = Record<string, unknown>;

const GROUPS: { title: string; fields: { key: string; label: string; type: 'text' | 'textarea' | 'number' | 'bool'; hint?: string }[] }[] = [
  { title: 'Site', fields: [
    { key: 'site.name', label: 'Site name', type: 'text' },
    { key: 'site.tagline', label: 'Tagline', type: 'text' },
    { key: 'site.supportEmail', label: 'Support email', type: 'text' },
    { key: 'site.banner', label: 'Announcement banner (empty = hidden)', type: 'text' },
  ] },
  { title: 'Registration & authentication', fields: [
    { key: 'auth.registrationOpen', label: 'Registration open', type: 'bool' },
    { key: 'auth.defaultCountryCode', label: 'Default country code', type: 'text' },
    { key: 'auth.maxFailedLogins', label: 'Failed logins before lock', type: 'number' },
    { key: 'auth.lockMinutes', label: 'Lock duration (minutes)', type: 'number' },
    { key: 'auth.setupTokenTtlHours', label: 'Password setup link validity (hours)', type: 'number' },
    { key: 'auth.resetTokenTtlMinutes', label: 'Password reset link validity (minutes)', type: 'number' },
    { key: 'auth.sessionIdleMinutes', label: 'Session idle timeout (minutes)', type: 'number' },
    { key: 'auth.sessionAbsoluteDays', label: 'Session absolute lifetime (days)', type: 'number' },
    { key: 'auth.maxSessions', label: 'Max concurrent sessions per user', type: 'number' },
  ] },
  { title: 'Exams & questions', fields: [
    { key: 'exam.requireReview', label: 'Require review before publishing', type: 'bool' },
    { key: 'exam.saveGraceSeconds', label: 'Answer-save grace after deadline (seconds)', type: 'number' },
    { key: 'question.minOptions', label: 'Minimum options', type: 'number' },
    { key: 'question.maxOptions', label: 'Maximum options (≤ 6)', type: 'number' },
    { key: 'media.imageMaxMb', label: 'Image size limit (MB)', type: 'number' },
    { key: 'media.audioMaxMb', label: 'Audio size limit (MB)', type: 'number' },
    { key: 'media.videoMaxMb', label: 'Video size limit (MB)', type: 'number' },
  ] },
  { title: 'Commerce', fields: [
    { key: 'commerce.enabled', label: 'Paid exams & payments enabled', type: 'bool' },
    { key: 'commerce.currency', label: 'Currency (ISO 4217)', type: 'text' },
    { key: 'commerce.orderExpiryMinutes', label: 'Unpaid order expiry (minutes)', type: 'number' },
    { key: 'commerce.provider', label: 'Payment provider', type: 'text', hint: '"mock" for development; add a provider adapter for production' },
  ] },
  { title: 'Legal pages (Markdown)', fields: [
    { key: 'legal.terms', label: 'Terms & Conditions', type: 'textarea' },
    { key: 'legal.privacy', label: 'Privacy Policy', type: 'textarea' },
  ] },
];

export function SettingsPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['settings'], queryFn: async () => (await api.get<Settings>('/admin/settings')).data });
  const [v, setV] = useState<Settings>({});
  const [seller, setSeller] = useState({ name: '', address: '', gstin: '', email: '' });
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (q.data) {
      setV(q.data);
      setSeller(q.data['commerce.seller'] as typeof seller);
    }
  }, [q.data]);
  if (q.isLoading) return <Spinner />;
  const save = async () => {
    setBusy(true);
    setErrs({});
    try {
      const r = await api.put<Settings>('/admin/settings', { ...v, 'commerce.seller': seller });
      qc.setQueryData(['settings'], r.data);
      qc.invalidateQueries({ queryKey: ['public-settings'] });
      toast.success('Settings saved');
    } catch (e) {
      if (e instanceof ApiError) setErrs(e.fieldErrors);
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4">
      <PageHeader title="System configuration" actions={<Button loading={busy} onClick={save}>Save all settings</Button>} />
      {Object.keys(errs).length > 0 && <Alert tone="red">{Object.entries(errs).map(([k, m]) => <p key={k}>{k}: {m}</p>)}</Alert>}
      {GROUPS.map((g) => (
        <Card key={g.title} title={g.title}>
          <div className="grid gap-4 md:grid-cols-2">
            {g.fields.map((f) =>
              f.type === 'bool' ? (
                <Toggle key={f.key} label={f.label} checked={!!v[f.key]} onChange={(x) => setV({ ...v, [f.key]: x })} />
              ) : (
                <Field key={f.key} label={f.label} error={errs[f.key]} hint={f.hint} className={f.type === 'textarea' ? 'md:col-span-2' : ''}>
                  {f.type === 'textarea' ? (
                    <Textarea rows={8} value={String(v[f.key] ?? '')} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} />
                  ) : (
                    <Input type={f.type === 'number' ? 'number' : 'text'} value={String(v[f.key] ?? '')} onChange={(e) => setV({ ...v, [f.key]: f.type === 'number' ? Number(e.target.value) : e.target.value })} />
                  )}
                </Field>
              ),
            )}
            {g.title === 'Commerce' && (
              <div className="grid gap-3 md:col-span-2 md:grid-cols-2">
                <Field label="Seller name (invoice)"><Input value={seller.name} onChange={(e) => setSeller({ ...seller, name: e.target.value })} /></Field>
                <Field label="Seller GSTIN"><Input value={seller.gstin} onChange={(e) => setSeller({ ...seller, gstin: e.target.value })} /></Field>
                <Field label="Seller address"><Input value={seller.address} onChange={(e) => setSeller({ ...seller, address: e.target.value })} /></Field>
                <Field label="Billing email"><Input value={seller.email} onChange={(e) => setSeller({ ...seller, email: e.target.value })} /></Field>
              </div>
            )}
          </div>
        </Card>
      ))}
      <Button loading={busy} onClick={save}>Save all settings</Button>
    </div>
  );
}

export function ContactPage() {
  const list = useList<{ id: string; name: string; email: string; subject: string; message: string; status: string; createdAt: string }>('contacts', '/admin/contact-messages');
  const [open, setOpen] = useState<{ id: string; name: string; email: string; subject: string; message: string; status: string } | null>(null);
  const mark = useAction((p: { id: string; status: string }) => api.patch(`/admin/contact-messages/${p.id}`, { status: p.status }), { success: 'Updated', invalidate: ['contacts'], onSuccess: () => setOpen(null) });
  return (
    <div>
      <PageHeader title="Contact messages" />
      <FilterBar><FilterSelect label="Status" value={list.params.status ?? ''} onChange={(v) => list.set('status', v)} options={[['NEW', 'New'], ['RESOLVED', 'Resolved']]} /></FilterBar>
      <DataTable loading={list.isLoading} rows={list.rows} onRowClick={setOpen} columns={[
        { key: 'at', header: 'Received', render: (m) => fmtDateTime(m.createdAt) },
        { key: 'f', header: 'From', render: (m) => <><p>{m.name}</p><p className="text-xs text-slate-500">{m.email}</p></> },
        { key: 's', header: 'Subject', render: (m) => m.subject },
        { key: 'st', header: 'Status', render: (m) => <StatusBadge status={m.status} /> },
      ]} />
      <Pagination meta={list.meta} onPage={(p) => list.set('page', String(p))} />
      {open && (
        <Modal open onClose={() => setOpen(null)} title={open.subject} footer={<><Button href={`mailto:${open.email}?subject=Re: ${encodeURIComponent(open.subject)}`} variant="secondary">Reply by email</Button><Button onClick={() => mark.mutate({ id: open.id, status: open.status === 'NEW' ? 'RESOLVED' : 'NEW' })}>{open.status === 'NEW' ? 'Mark resolved' : 'Reopen'}</Button></>}>
          <p className="text-sm text-slate-500">{open.name} &lt;{open.email}&gt;</p>
          <p className="mt-3 whitespace-pre-wrap text-sm">{open.message}</p>
        </Modal>
      )}
    </div>
  );
}
