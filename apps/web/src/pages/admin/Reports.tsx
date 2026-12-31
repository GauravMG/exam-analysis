import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Download } from 'lucide-react';
import { api, download, errorMessage, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtNum, titleCase } from '@/lib/format';
import { Alert, Button, Card, DataTable, ErrorState, Field, Input, PageHeader, Select, Spinner } from '@/components/ui';
import { BarChartView } from './Charts';
import { useCategoryOptions, useSubjects } from './Catalog';

interface Report {
  title: string;
  columns: { key: string; label: string }[];
  rows: Record<string, unknown>[];
  summary?: Record<string, unknown>;
  chart?: { type: 'bar' | 'line'; x: string; series: { key: string; label: string }[] };
}

const LABELS: Record<string, string> = {
  'users-summary': 'Users summary',
  registrations: 'Registrations by date',
  'exams-summary': 'Exam summary',
  'exam-performance': 'Exam performance',
  'question-analysis': 'Question analysis',
  'section-performance': 'Section performance',
  'subject-performance': 'Subject performance',
  candidates: 'Candidate performance',
  orders: 'Orders',
  payments: 'Payments',
  revenue: 'Revenue',
};
const NEEDS_EXAM = new Set(['question-analysis', 'section-performance']);

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

export default function ReportsPage() {
  const { can } = useAuth();
  const available = useQuery({ queryKey: ['report-list'], queryFn: async () => (await api.get<string[]>('/admin/reports')).data });
  const exams = useQuery({ queryKey: ['exam-options'], queryFn: async () => (await api.get<{ id: string; name: string }[]>('/admin/exams?pageSize=100')).data });
  const cats = useCategoryOptions();
  const subjects = useSubjects();
  const [report, setReport] = useState('exam-performance');
  const [f, setF] = useState({ from: isoDay(new Date(Date.now() - 30 * 86400000)), to: isoDay(new Date()), examId: '', categoryId: '', subjectId: '' });
  const params = { from: `${f.from}T00:00:00.000Z`, to: `${f.to}T23:59:59.999Z`, examId: f.examId, categoryId: f.categoryId, subjectId: f.subjectId };
  const blocked = NEEDS_EXAM.has(report) && !f.examId;
  const q = useQuery({ queryKey: ['report', report, params], queryFn: async () => (await api.get<Report>(`/admin/reports/${report}${qs(params)}`)).data, enabled: !blocked });
  const d = q.data;
  return (
    <div className="space-y-4">
      <PageHeader title="Reports & analytics" actions={can('report.export') && !blocked && <Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={() => download(`/admin/reports/${report}${qs({ ...params, format: 'csv' })}`).catch((e) => toast.error(errorMessage(e)))}>Export CSV</Button>} />
      <Card>
        <div className="grid gap-3 md:grid-cols-3 lg:grid-cols-6">
          <Field label="Report" className="lg:col-span-2">
            <Select value={report} onChange={(e) => setReport(e.target.value)}>{(available.data ?? Object.keys(LABELS)).map((r) => <option key={r} value={r}>{LABELS[r] ?? r}</option>)}</Select>
          </Field>
          <Field label="From"><Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
          <Field label="To"><Input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
          <Field label={`Exam${NEEDS_EXAM.has(report) ? ' *' : ''}`}><Select value={f.examId} onChange={(e) => setF({ ...f, examId: e.target.value })}><option value="">All exams</option>{exams.data?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>
          {report === 'subject-performance' ? (
            <Field label="Subject"><Select value={f.subjectId} onChange={(e) => setF({ ...f, subjectId: e.target.value })}><option value="">All subjects</option>{subjects.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
          ) : (
            <Field label="Category"><Select value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}><option value="">All categories</option>{cats.data?.flat.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</Select></Field>
          )}
        </div>
      </Card>
      {blocked ? <Alert tone="blue">Select an exam to run this report.</Alert> : q.isLoading ? <Spinner /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : d && (
        <>
          {d.summary && (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-6">
              {Object.entries(d.summary).filter(([, v]) => typeof v !== 'object').map(([k, v]) => (
                <div key={k} className="rounded-lg border border-slate-200 bg-white p-3"><p className="text-xs text-slate-500">{titleCase(k.replace(/([A-Z])/g, '_$1'))}</p><p className="text-lg font-semibold">{typeof v === 'number' ? fmtNum(v) : String(v)}</p></div>
              ))}
              {Object.entries(d.summary).filter(([, v]) => Array.isArray(v) && (v as unknown[]).length && typeof (v as unknown[])[0] === 'string').map(([k, v]) => (
                <div key={k} className="col-span-2 rounded-lg border border-slate-200 bg-white p-3"><p className="text-xs text-slate-500">{titleCase(k.replace(/([A-Z])/g, '_$1'))}</p><p className="text-sm font-medium">{(v as string[]).join(', ')}</p></div>
              ))}
            </div>
          )}
          {d.chart && d.rows.length > 0 && (
            <Card title={d.title}>
              <BarChartView data={d.rows.slice(0, 40)} x={d.chart.x} series={d.chart.series} />
              {d.rows.length > 40 && <p className="mt-2 text-xs text-slate-500">Chart shows the first 40 rows; the table below contains all rows.</p>}
            </Card>
          )}
          <Card title={`${d.title} – data`} padded={false}>
            <DataTable rows={d.rows} rowKey={(_, i) => String(i)} empty="No data for the selected filters." columns={d.columns.map((c) => ({ key: c.key, header: c.label, render: (r: Record<string, unknown>) => { const v = r[c.key]; return v === null || v === undefined ? '—' : typeof v === 'number' ? fmtNum(v) : String(v); } }))} />
          </Card>
        </>
      )}
    </div>
  );
}
