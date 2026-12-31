import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Award, Copy, Download } from 'lucide-react';
import { api, download, errorMessage } from '@/lib/api';
import { fmtDate, fmtDateTime, fmtNum, titleCase } from '@/lib/format';
import { Badge, Button, DataTable, EmptyState, ErrorState, PageHeader, StatusBadge, Spinner } from '@/components/ui';
import type { ExamSummary } from './Dashboard';

const ruleLabel: Record<string, string> = { BEST: 'Best attempt', LATEST: 'Latest attempt', FIRST: 'First attempt', ALL: 'All attempts' };

export function MyExams() {
  const q = useQuery({ queryKey: ['my-exams'], queryFn: async () => (await api.get<ExamSummary[]>('/me/exams')).data });
  return (
    <div>
      <PageHeader title="My exams" subtitle="Exams you have attempted or purchased." />
      {q.error ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <DataTable
          loading={q.isLoading}
          rows={q.data}
          rowKey={(r) => r.exam.id}
          empty={<EmptyState title="No exams yet" description="Start a mock test from the catalog." action={<Button to="/exams">Browse exams</Button>} />}
          columns={[
            { key: 'exam', header: 'Exam', render: (r) => <div><Link to={`/exams/${r.exam.slug}`} className="font-medium hover:text-brand-700">{r.exam.name}</Link><p className="text-xs text-slate-500">{r.exam.category}{r.purchased && <> · <Badge tone="purple">Purchased</Badge></>}</p></div> },
            { key: 'attempts', header: 'Attempts', render: (r) => `${r.attemptsUsed} / ${r.maxAttempts ?? '∞'}` },
            { key: 'score', header: 'Considered score', render: (r) => (r.considered ? <div><span className="font-semibold">{fmtNum(r.considered.obtainedMarks)}/{fmtNum(r.considered.maxMarks)}</span> <span className="text-xs text-slate-500">({fmtNum(r.considered.percentage)}%)</span><p className="text-xs text-slate-400">{ruleLabel[r.resultSelectionRule]}</p></div> : r.attemptsUsed ? (r.resultVisible ? '—' : <Badge tone="amber">Result pending</Badge>) : '—') },
            { key: 'status', header: 'Exam status', render: (r) => <StatusBadge status={r.exam.availability} /> },
            {
              key: 'action',
              header: '',
              render: (r) =>
                r.inProgressAttemptId ? (
                  <Button to={`/attempt/${r.inProgressAttemptId}`} size="sm" variant="success">Resume</Button>
                ) : r.considered ? (
                  <Button to={`/results/${r.considered.attemptId}`} size="sm" variant="secondary">View result</Button>
                ) : (
                  <Button to={`/exams/${r.exam.slug}`} size="sm" variant="secondary">Open</Button>
                ),
            },
          ]}
        />
      )}
    </div>
  );
}

interface AttemptRow {
  id: string;
  exam: { id: string; name: string; slug: string };
  attemptNumber: number;
  status: string;
  submitType: string | null;
  startedAt: string;
  submittedAt: string | null;
  resultVisible: boolean;
  resultStatus: string | null;
  score: { obtainedMarks: number; maxMarks: number; percentage: number; passed: boolean | null } | null;
}

export function MyAttempts() {
  const q = useQuery({ queryKey: ['my-attempts'], queryFn: async () => (await api.get<AttemptRow[]>('/me/attempts')).data });
  return (
    <div>
      <PageHeader title="Attempts & results" subtitle="Every attempt you have made, with scores when results are published." />
      {q.error ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <DataTable
          loading={q.isLoading}
          rows={q.data}
          empty={<EmptyState title="No attempts yet" action={<Button to="/exams">Find an exam</Button>} />}
          columns={[
            { key: 'exam', header: 'Exam', render: (r) => <Link to={`/exams/${r.exam.slug}`} className="font-medium hover:text-brand-700">{r.exam.name}</Link> },
            { key: 'n', header: '#', render: (r) => r.attemptNumber },
            { key: 'started', header: 'Started', render: (r) => fmtDateTime(r.startedAt) },
            { key: 'submitted', header: 'Submitted', render: (r) => (r.submittedAt ? <>{fmtDateTime(r.submittedAt)}{r.submitType && r.submitType !== 'MANUAL' && <p className="text-xs text-slate-400">{titleCase(r.submitType)}</p>}</> : '—') },
            { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
            { key: 'score', header: 'Score', render: (r) => (r.score ? `${fmtNum(r.score.obtainedMarks)}/${fmtNum(r.score.maxMarks)} (${fmtNum(r.score.percentage)}%)` : r.status === 'IN_PROGRESS' ? '—' : r.resultVisible ? 'Evaluating…' : <Badge tone="amber">Pending</Badge>) },
            {
              key: 'go',
              header: '',
              render: (r) =>
                r.status === 'IN_PROGRESS' ? (
                  <Button to={`/attempt/${r.id}`} size="sm" variant="success">Resume</Button>
                ) : (
                  <Button to={`/results/${r.id}`} size="sm" variant="secondary">Result</Button>
                ),
            },
          ]}
        />
      )}
    </div>
  );
}

interface Cert {
  id: string;
  certificateNo: string;
  verificationCode: string;
  verifyUrl: string;
  examName: string;
  attemptId: string;
  obtainedMarks: number;
  maxMarks: number;
  percentage: number;
  issuedAt: string;
  status: string;
}

export function Certificates() {
  const q = useQuery({ queryKey: ['my-certs'], queryFn: async () => (await api.get<Cert[]>('/me/certificates')).data });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  return (
    <div>
      <PageHeader title="Certificates" subtitle="Download, print or share verifiable certificates." />
      {!q.data?.length ? (
        <EmptyState icon={<Award className="h-10 w-10" />} title="No certificates yet" description="Earn certificates by meeting the criteria of exams that offer them (for example, scoring above a minimum percentage)." action={<Button to="/exams">Find exams</Button>} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {q.data.map((c) => (
            <div key={c.id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{c.examName}</p>
                  <p className="text-xs text-slate-500">{c.certificateNo} · Issued {fmtDate(c.issuedAt)}</p>
                </div>
                <StatusBadge status={c.status} />
              </div>
              <p className="mt-3 text-sm">Score: <strong>{fmtNum(c.obtainedMarks)}/{fmtNum(c.maxMarks)}</strong> ({fmtNum(c.percentage)}%)</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button size="sm" icon={<Download className="h-4 w-4" />} onClick={() => download(`/certificates/${c.id}/pdf`, `${c.certificateNo}.pdf`).catch((e) => toast.error(errorMessage(e)))}>Download PDF</Button>
                <Button size="sm" variant="secondary" icon={<Copy className="h-4 w-4" />} onClick={() => navigator.clipboard.writeText(c.verifyUrl).then(() => toast.success('Verification link copied'))}>Copy verify link</Button>
                <Button to={`/results/${c.attemptId}`} size="sm" variant="ghost">View result</Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
