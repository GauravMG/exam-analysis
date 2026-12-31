import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Download, FileSpreadsheet, Upload } from 'lucide-react';
import { api, ApiError, download, errorMessage } from '@/lib/api';
import { fmtDateTime, titleCase } from '@/lib/format';
import { Alert, Badge, Button, Card, Checkbox, DataTable, ErrorState, Field, PageHeader, Pagination, Select, Spinner, Stat, StatusBadge } from '@/components/ui';
import { useList } from './common';

interface ImportRow {
  id: string;
  importCode: string;
  fileName: string;
  status: string;
  mode: string | null;
  totalRows: number;
  validRows: number;
  errorRows: number;
  importedRows: number;
  createdAt: string;
  committedAt: string | null;
  uploadedBy: string | null;
  targetExam: { name: string; code: string } | null;
}

export function ImportsPage() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const list = useList<ImportRow>('imports', '/admin/imports');
  const exams = useQuery({ queryKey: ['exam-options'], queryFn: async () => (await api.get<{ id: string; name: string; code: string; status: string }[]>('/admin/exams?pageSize=100')).data });
  const [examId, setExamId] = useState(params.get('examId') ?? '');
  const [sectionId, setSectionId] = useState('');
  const [status, setStatus] = useState('ACTIVE');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const sections = useQuery({ queryKey: ['admin-exam', examId], queryFn: async () => (await api.get<{ sections: { id: string; name: string }[] }>(`/admin/exams/${examId}`)).data, enabled: !!examId });
  const submit = async () => {
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    if (examId) fd.append('targetExamId', examId);
    if (sectionId) fd.append('targetSectionId', sectionId);
    fd.append('defaultStatus', status);
    setBusy(true);
    try {
      const r = await api.post<{ id: string }>('/admin/imports', fd, { timeoutMs: 120000 });
      nav(`/admin/imports/${r.data.id}`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-6">
      <PageHeader title="CSV question import" subtitle="Upload → validate → preview row errors → import. Nothing is written until you confirm." actions={<Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={() => download('/admin/imports/template', 'question-import-template.csv')}>Download template</Button>} />
      <Card title="Upload a CSV file">
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="CSV file" hint="UTF-8 CSV, up to 5,000 rows / 5 MB. In Excel use “Save As → CSV UTF-8”." required>
            <label className="flex cursor-pointer items-center gap-3 rounded-lg border-2 border-dashed border-slate-300 p-4 hover:border-brand-400">
              <FileSpreadsheet className="h-8 w-8 text-slate-400" />
              <span className="text-sm">{file ? `${file.name} (${(file.size / 1024).toFixed(0)} KB)` : 'Choose a .csv file'}</span>
              <input type="file" accept=".csv,text/csv" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
          </Field>
          <div className="space-y-3">
            <Field label="Add imported questions to exam (optional)">
              <Select value={examId} onChange={(e) => { setExamId(e.target.value); setSectionId(''); }}>
                <option value="">Question bank only</option>
                {exams.data?.filter((x) => x.status !== 'ARCHIVED').map((x) => <option key={x.id} value={x.id}>{x.name} ({x.code})</option>)}
              </Select>
            </Field>
            {examId && (
              <Field label="Default section" hint="Used when the CSV 'Section' column is empty">
                <Select value={sectionId} onChange={(e) => setSectionId(e.target.value)}><option value="">Use the Section column</option>{sections.data?.sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
              </Field>
            )}
            <Field label="Default status for rows without Status"><Select value={status} onChange={(e) => setStatus(e.target.value)}><option value="ACTIVE">Active</option><option value="DRAFT">Draft</option></Select></Field>
          </div>
        </div>
        <Button className="mt-4" loading={busy} disabled={!file} icon={<Upload className="h-4 w-4" />} onClick={submit}>Upload & validate</Button>
      </Card>
      <Card title="Import history" padded={false}>
        <DataTable
          loading={list.isLoading}
          rows={list.rows}
          onRowClick={(r) => nav(`/admin/imports/${r.id}`)}
          empty="No imports yet."
          columns={[
            { key: 'code', header: 'Import ID', render: (r) => <><p className="font-medium">{r.importCode}</p><p className="text-xs text-slate-500">{r.fileName}</p></> },
            { key: 'by', header: 'Uploaded by', render: (r) => <><p>{r.uploadedBy}</p><p className="text-xs text-slate-500">{fmtDateTime(r.createdAt)}</p></> },
            { key: 'target', header: 'Target', render: (r) => r.targetExam?.code ?? 'Bank' },
            { key: 'rows', header: 'Rows (total / ok / failed)', render: (r) => `${r.totalRows} / ${r.validRows} / ${r.errorRows}` },
            { key: 'imported', header: 'Imported', render: (r) => r.importedRows },
            { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
          ]}
        />
        <div className="px-4"><Pagination meta={list.meta} onPage={(p) => list.set('page', String(p))} /></div>
      </Card>
    </div>
  );
}

interface ImportView {
  id: string;
  importCode: string;
  fileName: string;
  status: string;
  mode: string | null;
  fileError: string | null;
  targetExam: { id: string; name: string; code: string } | null;
  targetSection: string | null;
  totalRows: number;
  validRows: number;
  errorRows: number;
  importedRows: number;
  warningRows: number;
  newCount: number;
  updateCount: number;
  issues: { row: number; errors: string[]; warnings: string[] }[];
  preview: { row: number; action: string; code: string; type: string; text: string; options: string[]; correct: unknown; marks: number; negativeMarks: number; difficulty: string }[];
  uploadedBy: { firstName: string; lastName: string | null } | null;
  createdAt: string;
  committedAt: string | null;
  expiresAt: string;
}

export function ImportDetail() {
  const { id = '' } = useParams();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['import', id], queryFn: async () => (await api.get<ImportView>(`/admin/imports/${id}`)).data });
  const [skipInvalid, setSkipInvalid] = useState(false);
  const [busy, setBusy] = useState(false);
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} />;
  const d = q.data!;
  const commit = async () => {
    setBusy(true);
    try {
      const r = await api.post<ImportView>(`/admin/imports/${id}/commit`, { mode: skipInvalid ? 'VALID_ONLY' : 'ALL_OR_NOTHING' });
      qc.setQueryData(['import', id], r.data);
      qc.invalidateQueries({ queryKey: ['imports'] });
      qc.invalidateQueries({ queryKey: ['questions'] });
      toast.success(`${r.data.importedRows} question(s) imported`);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : errorMessage(e));
      void q.refetch();
    } finally {
      setBusy(false);
    }
  };
  const cancel = async () => {
    await api.post(`/admin/imports/${id}/cancel`).catch((e) => toast.error(errorMessage(e)));
    void q.refetch();
  };
  const errors = d.issues.filter((i) => i.errors.length);
  const warnings = d.issues.filter((i) => !i.errors.length && i.warnings.length);
  return (
    <div className="space-y-4">
      <PageHeader back={<Link to="/admin/imports" className="text-sm text-brand-700 hover:underline">← Imports</Link>} title={d.importCode} subtitle={`${d.fileName} · uploaded ${fmtDateTime(d.createdAt)}${d.uploadedBy ? ` by ${d.uploadedBy.firstName}` : ''}${d.targetExam ? ` · target: ${d.targetExam.name}${d.targetSection ? ` / ${d.targetSection}` : ''}` : ''}`} actions={<><StatusBadge status={d.status} />{(d.errorRows > 0 || warnings.length > 0 || d.fileError) && <Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={() => download(`/admin/imports/${id}/errors.csv`)}>Error report</Button>}</>} />
      {d.fileError && <Alert tone="red" title="File could not be processed">{d.fileError}</Alert>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Total rows" value={d.totalRows} />
        <Stat label="Valid" value={<span className="text-emerald-700">{d.validRows}</span>} hint={`${d.newCount} new · ${d.updateCount} updates`} />
        <Stat label="Invalid" value={<span className="text-red-600">{d.errorRows}</span>} />
        <Stat label="Warnings" value={<span className="text-amber-600">{d.warningRows}</span>} />
        <Stat label="Imported" value={d.importedRows} hint={d.committedAt ? fmtDateTime(d.committedAt) : undefined} />
      </div>
      {d.status === 'VALIDATED' && (
        <Card title="Import">
          {d.errorRows > 0 ? (
            <Alert tone="amber" title={`${d.errorRows} row(s) have errors`}>All-or-nothing import (recommended) is blocked until the file is fixed. Fix and re-upload, or explicitly import only the valid rows.</Alert>
          ) : (
            <Alert tone="green">All rows are valid. They will be imported in a single transaction.</Alert>
          )}
          {d.errorRows > 0 && d.validRows > 0 && <div className="mt-3"><Checkbox label={`Skip ${d.errorRows} invalid row(s) and import the ${d.validRows} valid row(s)`} checked={skipInvalid} onChange={setSkipInvalid} /></div>}
          <div className="mt-4 flex gap-2">
            <Button variant="success" loading={busy} disabled={d.validRows === 0 || (d.errorRows > 0 && !skipInvalid)} onClick={commit}>Import {skipInvalid ? d.validRows : d.totalRows} question(s)</Button>
            <Button variant="ghost" onClick={cancel}>Cancel import</Button>
          </div>
          <p className="mt-2 text-xs text-slate-500">This validation expires {fmtDateTime(d.expiresAt)}.</p>
        </Card>
      )}
      {['COMPLETED', 'PARTIAL'].includes(d.status) && <Alert tone="green">Imported {d.importedRows} question(s). <Link className="underline" to={`/admin/questions?importId=${d.id}`}>View imported questions</Link>{d.targetExam && <> · <Link className="underline" to={`/admin/exams/${d.targetExam.id}`}>Open exam</Link></>}</Alert>}
      {errors.length > 0 && (
        <Card title={`Row errors (${errors.length})`} padded={false}>
          <div className="max-h-80 overflow-y-auto">
            <table className="min-w-full text-sm">
              <tbody className="divide-y divide-slate-100">
                {errors.map((i) => (
                  <tr key={i.row}><td className="w-24 px-4 py-2 font-medium text-red-700">Row {i.row}</td><td className="px-4 py-2">{i.errors.join(' ')}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {warnings.length > 0 && (
        <Card title={`Warnings (${warnings.length})`} padded={false}>
          <div className="max-h-60 overflow-y-auto">
            <table className="min-w-full text-sm"><tbody className="divide-y divide-slate-100">{warnings.map((i) => <tr key={i.row}><td className="w-24 px-4 py-2 font-medium text-amber-700">Row {i.row}</td><td className="px-4 py-2">{i.warnings.join(' ')}</td></tr>)}</tbody></table>
          </div>
        </Card>
      )}
      {d.preview.length > 0 && (
        <Card title={`Preview of valid rows (first ${d.preview.length})`} padded={false}>
          <DataTable
            rows={d.preview}
            rowKey={(r) => String(r.row)}
            columns={[
              { key: 'row', header: 'Row', render: (r) => r.row },
              { key: 'action', header: 'Action', render: (r) => <Badge tone={r.action === 'update' ? 'amber' : 'green'}>{r.action === 'update' ? 'New version' : 'Create'}</Badge> },
              { key: 'code', header: 'ID', render: (r) => <span className="text-xs">{r.code}</span> },
              { key: 'type', header: 'Type', render: (r) => <span className="text-xs">{titleCase(r.type)}</span> },
              { key: 'text', header: 'Question', render: (r) => <div className="max-w-sm"><p className="line-clamp-2">{r.text}</p>{r.options.length > 0 && <p className="text-xs text-slate-500">{r.options.join(' · ')}</p>}</div> },
              { key: 'correct', header: 'Answer', render: (r) => <span className="text-xs">{typeof r.correct === 'string' ? r.correct : JSON.stringify(r.correct)}</span> },
              { key: 'marks', header: 'Marks', render: (r) => `+${r.marks}/−${r.negativeMarks}` },
            ]}
          />
        </Card>
      )}
    </div>
  );
}
