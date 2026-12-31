import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { Alert, Badge, Button, Card, DataTable, Field, Input, Modal, PageHeader, Pagination, StatusBadge, Tabs, Textarea, Toggle } from '@/components/ui';
import { FilterBar, FilterSelect, SearchBox, useAction, useList } from './common';

interface Template {
  id: string;
  code: string;
  name: string;
  subject: string;
  bodyText: string;
  variables: string[];
  isActive: boolean;
  isSystem: boolean;
  updatedAt: string;
}

export default function NotificationsPage() {
  const [tab, setTab] = useState<'templates' | 'outbox'>('templates');
  return (
    <div>
      <PageHeader title="Notifications" subtitle="Email templates and the delivery outbox." />
      <Tabs active={tab} onChange={setTab} tabs={[{ key: 'templates', label: 'Email templates' }, { key: 'outbox', label: 'Outbox' }]} />
      <div className="mt-4">{tab === 'templates' ? <Templates /> : <Outbox />}</div>
    </div>
  );
}

function Templates() {
  const q = useQuery({ queryKey: ['notif-templates'], queryFn: async () => (await api.get<Template[]>('/admin/notifications/templates')).data });
  const [edit, setEdit] = useState<Template | null>(null);
  return (
    <>
      <DataTable loading={q.isLoading} rows={q.data} onRowClick={setEdit} columns={[
        { key: 'n', header: 'Template', render: (t) => <><p className="font-medium">{t.name}</p><p className="font-mono text-xs text-slate-500">{t.code}</p></> },
        { key: 's', header: 'Subject', render: (t) => t.subject },
        { key: 'st', header: 'Status', render: (t) => <div className="flex gap-1">{t.isActive ? <Badge tone="green">Enabled</Badge> : <Badge>Disabled</Badge>}{t.isSystem && <Badge tone="blue">Security</Badge>}</div> },
        { key: 'u', header: 'Updated', render: (t) => fmtDateTime(t.updatedAt) },
      ]} />
      {edit && <TemplateEditor t={edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function TemplateEditor({ t, onClose }: { t: Template; onClose: () => void }) {
  const [v, setV] = useState({ subject: t.subject, bodyText: t.bodyText, isActive: t.isActive });
  const [preview, setPreview] = useState<{ subject: string; bodyHtml: string } | null>(null);
  const [testTo, setTestTo] = useState('');
  const save = useAction(() => api.patch(`/admin/notifications/templates/${t.code}`, v), { success: 'Template saved', invalidate: ['notif-templates'], onSuccess: onClose });
  const reset = useAction(() => api.post<Template>(`/admin/notifications/templates/${t.code}/reset`), { success: 'Restored default', invalidate: ['notif-templates'], onSuccess: onClose });
  const doPreview = useAction(() => api.post<{ subject: string; bodyHtml: string }>(`/admin/notifications/templates/${t.code}/preview`, v), { onSuccess: (r) => setPreview(r.data) });
  const test = useAction(() => api.post(`/admin/notifications/templates/${t.code}/test`, testTo ? { to: testTo } : {}), { success: 'Test email queued (save first to test your changes)' });
  return (
    <Modal open onClose={onClose} title={t.name} size="xl" footer={<><Button variant="ghost" onClick={() => reset.mutate()}>Restore default</Button><Button variant="secondary" onClick={() => doPreview.mutate()}>Preview</Button><Button loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="space-y-3">
        <p className="text-xs text-slate-500">Variables: {t.variables.map((x) => <code key={x} className="mr-1 rounded bg-slate-100 px-1">{`{{${x}}}`}</code>)}</p>
        <Field label="Subject"><Input value={v.subject} onChange={(e) => setV({ ...v, subject: e.target.value })} /></Field>
        <Field label="Body (plain text – links are made clickable)"><Textarea rows={10} value={v.bodyText} onChange={(e) => setV({ ...v, bodyText: e.target.value })} /></Field>
        <Toggle label="Enabled" checked={v.isActive} disabled={t.isSystem} onChange={(x) => setV({ ...v, isActive: x })} />
        {t.isSystem && <Alert tone="blue">Security emails cannot be disabled.</Alert>}
        <div className="flex items-end gap-2"><Field label="Send test to" className="flex-1"><Input placeholder="Your email (default)" value={testTo} onChange={(e) => setTestTo(e.target.value)} /></Field><Button variant="secondary" onClick={() => test.mutate()}>Send test</Button></div>
        {preview && <Card title={`Preview: ${preview.subject}`}><iframe title="Email preview" className="h-80 w-full rounded border" sandbox="" srcDoc={preview.bodyHtml} /></Card>}
      </div>
    </Modal>
  );
}

function Outbox() {
  const list = useList<{ id: string; toAddress: string; templateCode: string | null; subject: string; status: string; attempts: number; lastError: string | null; createdAt: string; sentAt: string | null }>('outbox', '/admin/notifications');
  const retry = useAction((id: string) => api.post(`/admin/notifications/${id}/retry`), { success: 'Queued for retry', invalidate: ['outbox'] });
  return (
    <>
      <FilterBar>
        <SearchBox value={list.params.q ?? ''} onChange={(v) => list.set('q', v)} placeholder="Recipient or subject" />
        <FilterSelect label="Status" value={list.params.status ?? ''} onChange={(v) => list.set('status', v)} options={['PENDING', 'SENT', 'FAILED', 'SKIPPED'].map((s) => [s, s])} />
      </FilterBar>
      <DataTable loading={list.isLoading} rows={list.rows} columns={[
        { key: 'c', header: 'Created', render: (n) => <span className="text-xs">{fmtDateTime(n.createdAt)}</span> },
        { key: 't', header: 'To', render: (n) => n.toAddress },
        { key: 's', header: 'Subject', render: (n) => <><p>{n.subject}</p><p className="font-mono text-xs text-slate-400">{n.templateCode}</p></> },
        { key: 'st', header: 'Status', render: (n) => <><StatusBadge status={n.status} />{n.lastError && <p className="text-xs text-red-600">{n.lastError}</p>}</> },
        { key: 'a', header: 'Tries', render: (n) => n.attempts },
        { key: 'r', header: '', render: (n) => n.status === 'FAILED' && <Button size="sm" variant="secondary" onClick={() => retry.mutate(n.id)}>Retry</Button> },
      ]} />
      <Pagination meta={list.meta} onPage={(p) => list.set('page', String(p))} />
    </>
  );
}
