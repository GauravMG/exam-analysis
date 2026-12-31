import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Download, Plus } from 'lucide-react';
import { api, download, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate, fmtNum } from '@/lib/format';
import { Badge, Button, Card, Checkbox, ConfirmDialog, DataTable, ErrorState, Field, Input, Modal, PageHeader, Pagination, Textarea } from '@/components/ui';
import { FilterBar, FilterSelect, SearchBox, useAction, useList } from './common';

interface Cert {
  id: string;
  certificateNo: string;
  verificationCode: string;
  recipientName: string;
  examName: string;
  obtainedMarks: number;
  maxMarks: number;
  percentage: number;
  issuedAt: string;
  status: string;
  revokedReason: string | null;
  attemptId: string;
  user: { email: string };
}

export function CertificatesPage() {
  const { can } = useAuth();
  const list = useList<Cert>('admin-certs', '/admin/certificates');
  const [revoke, setRevoke] = useState<Cert | null>(null);
  const rv = useAction((r: string) => api.post(`/admin/certificates/${revoke!.id}/revoke`, { reason: r }), { success: 'Certificate revoked', invalidate: ['admin-certs'], onSuccess: () => setRevoke(null) });
  const restore = useAction((id: string) => api.post(`/admin/certificates/${id}/restore`), { success: 'Certificate restored', invalidate: ['admin-certs'] });
  return (
    <div>
      <PageHeader title="Certificates" subtitle="Issued certificates with public verification." actions={<Button to="/admin/certificate-templates" variant="secondary">Templates</Button>} />
      <FilterBar>
        <SearchBox value={list.params.q ?? ''} onChange={(v) => list.set('q', v)} placeholder="Certificate no., code, name, exam" />
        <FilterSelect label="Status" value={list.params.status ?? ''} onChange={(v) => list.set('status', v)} options={[['ISSUED', 'Issued'], ['REVOKED', 'Revoked']]} />
      </FilterBar>
      {list.error ? <ErrorState error={list.error} /> : (
        <>
          <DataTable
            loading={list.isLoading}
            rows={list.rows}
            columns={[
              { key: 'no', header: 'Certificate', render: (c) => <><p className="font-medium">{c.certificateNo}</p><p className="font-mono text-xs text-slate-500">{c.verificationCode}</p></> },
              { key: 'r', header: 'Recipient', render: (c) => <><p>{c.recipientName}</p><p className="text-xs text-slate-500">{c.user.email}</p></> },
              { key: 'e', header: 'Exam', render: (c) => c.examName },
              { key: 's', header: 'Score', render: (c) => `${fmtNum(c.obtainedMarks)}/${fmtNum(c.maxMarks)} (${fmtNum(c.percentage)}%)` },
              { key: 'd', header: 'Issued', render: (c) => fmtDate(c.issuedAt) },
              { key: 'st', header: 'Status', render: (c) => (c.status === 'ISSUED' ? <Badge tone="green">Issued</Badge> : <Badge tone="red" className="max-w-[160px] truncate">Revoked: {c.revokedReason}</Badge>) },
              {
                key: 'act',
                header: '',
                render: (c) => (
                  <div className="flex gap-1">
                    <Button size="sm" variant="ghost" aria-label="Download" icon={<Download className="h-4 w-4" />} onClick={() => download(`/admin/certificates/${c.id}/pdf`, `${c.certificateNo}.pdf`).catch((e) => toast.error(errorMessage(e)))} />
                    {can('certificate.manage') && (c.status === 'ISSUED' ? <Button size="sm" variant="ghost" className="text-red-600" onClick={() => setRevoke(c)}>Revoke</Button> : <Button size="sm" variant="ghost" onClick={() => restore.mutate(c.id)}>Restore</Button>)}
                  </div>
                ),
              },
            ]}
          />
          <Pagination meta={list.meta} onPage={(p) => list.set('page', String(p))} />
        </>
      )}
      <ConfirmDialog open={!!revoke} onClose={() => setRevoke(null)} onConfirm={(r) => rv.mutate(r)} title={`Revoke ${revoke?.certificateNo}`} message="The verification page will show this certificate as revoked." requireReason="Reason" tone="danger" loading={rv.isPending} />
    </div>
  );
}

interface Template {
  id: string;
  name: string;
  title: string;
  body: string;
  signatoryName: string | null;
  signatoryTitle: string | null;
  accentColor: string;
  showScore: boolean;
  isDefault: boolean;
  _count: { certificates: number };
}

export function TemplatesPage() {
  const { can } = useAuth();
  const q = useQuery({ queryKey: ['cert-templates'], queryFn: async () => (await api.get<Template[]>('/admin/certificate-templates')).data });
  const [edit, setEdit] = useState<Partial<Template> | null>(null);
  return (
    <div>
      <PageHeader back={<Link to="/admin/certificates" className="text-sm text-brand-700 hover:underline">← Certificates</Link>} title="Certificate templates" actions={can('certificate.manage') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEdit({ name: '', title: 'Certificate of Achievement', body: 'for successfully completing {{exam}} with a score of {{score}} out of {{maxScore}} ({{percentage}}%) on {{date}}.', accentColor: '#1d4ed8', showScore: true })}>New template</Button>} />
      {q.error ? <ErrorState error={q.error} /> : (
        <div className="grid gap-4 md:grid-cols-2">
          {q.data?.map((t) => (
            <Card key={t.id} title={<span>{t.name} {t.isDefault && <Badge tone="green">Default</Badge>}</span>} actions={can('certificate.manage') && <Button size="sm" variant="secondary" onClick={() => setEdit(t)}>Edit</Button>}>
              <div className="rounded-lg border-4 p-4 text-center" style={{ borderColor: t.accentColor }}>
                <p className="text-lg font-bold">{t.title}</p>
                <p className="mt-1 text-sm text-slate-600">{t.body}</p>
              </div>
              <p className="mt-2 text-xs text-slate-500">{t._count.certificates} certificate(s) issued</p>
            </Card>
          ))}
        </div>
      )}
      {edit && <TemplateModal value={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function TemplateModal({ value, onClose }: { value: Partial<Template>; onClose: () => void }) {
  const [v, setV] = useState({ name: value.name ?? '', title: value.title ?? '', body: value.body ?? '', signatoryName: value.signatoryName ?? '', signatoryTitle: value.signatoryTitle ?? '', accentColor: value.accentColor ?? '#1d4ed8', showScore: value.showScore ?? true, isDefault: value.isDefault ?? false });
  const body = { ...v, signatoryName: v.signatoryName || null, signatoryTitle: v.signatoryTitle || null };
  const save = useAction(() => (value.id ? api.patch(`/admin/certificate-templates/${value.id}`, body) : api.post('/admin/certificate-templates', body)), { success: 'Template saved', invalidate: ['cert-templates'], onSuccess: onClose });
  const preview = async () => {
    try {
      const res = await fetch('/api/admin/certificate-templates/preview', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': decodeURIComponent(document.cookie.match(/csrf=([^;]+)/)?.[1] ?? '') }, body: JSON.stringify(body) });
      if (!res.ok) throw new Error((await res.json()).error.message);
      window.open(URL.createObjectURL(await res.blob()), '_blank');
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  return (
    <Modal open onClose={onClose} title={value.id ? 'Edit template' : 'New template'} size="lg" footer={<><Button variant="ghost" onClick={preview}>Preview PDF</Button><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Template name" required><Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
          <Field label="Certificate title" required><Input value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
        </div>
        <Field label="Body" hint="Placeholders: {{name}} {{exam}} {{score}} {{maxScore}} {{percentage}} {{date}} {{certificateNo}}" required><Textarea rows={3} value={v.body} onChange={(e) => setV({ ...v, body: e.target.value })} /></Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Signatory name"><Input value={v.signatoryName} onChange={(e) => setV({ ...v, signatoryName: e.target.value })} /></Field>
          <Field label="Signatory title"><Input value={v.signatoryTitle} onChange={(e) => setV({ ...v, signatoryTitle: e.target.value })} /></Field>
          <Field label="Accent colour"><Input type="color" value={v.accentColor} onChange={(e) => setV({ ...v, accentColor: e.target.value })} className="h-10 p-1" /></Field>
        </div>
        <Checkbox label="Show score on certificate and verification page" checked={v.showScore} onChange={(x) => setV({ ...v, showScore: x })} />
        <Checkbox label="Default template" checked={v.isDefault} onChange={(x) => setV({ ...v, isDefault: x })} />
      </div>
    </Modal>
  );
}
