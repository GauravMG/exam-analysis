import { useMemo, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Award, CheckCircle2, Clock, Download, FileText, Hourglass, MinusCircle, Printer, Target, XCircle } from 'lucide-react';
import { api, ApiError, download, errorMessage } from '@/lib/api';
import { fmtDateTime, fmtMinutes, fmtNum, titleCase } from '@/lib/format';
import { Alert, Badge, Button, Card, EmptyState, ErrorState, PageHeader, Spinner, Stat, Tabs, cn } from '@/components/ui';
import { Markdown } from '@/components/Markdown';
import { QuestionView, type AnswerKey } from '@/pages/exam/QuestionView';
import type { CandidateQuestion, Response } from '@/pages/exam/types';

interface GroupStats {
  key: string;
  name: string;
  totalQuestions: number;
  attempted: number;
  correct: number;
  incorrect: number;
  partial: number;
  unattempted: number;
  maxMarks: number;
  obtainedMarks: number;
  percentage: number;
  accuracy: number;
}

export interface ResultData {
  attempt: { id: string; attemptNumber: number; status: string; submitType: string | null; startedAt: string; submittedAt: string | null; deadlineAt: string; examVersion: number; invalidatedReason: string | null };
  exam: { id: string; name: string; slug: string; code: string };
  visibility: { visible: boolean; mode: string; reason: string | null; availableAt: string | null };
  passingCriteria: { type: string; value: number | null };
  showAnswers: boolean;
  explanationsVisible: boolean;
  resultStatus: string | null;
  result: null | {
    totalQuestions: number;
    attempted: number;
    correct: number;
    incorrect: number;
    partial: number;
    unattempted: number;
    maxMarks: number;
    positiveMarks: number;
    negativeMarks: number;
    obtainedMarks: number;
    percentage: number;
    accuracy: number;
    passed: boolean | null;
    timeTakenSeconds: number;
    sectionStats: GroupStats[];
    subjectStats: GroupStats[];
    revision: number;
  };
  certificate: { id: string; certificateNo: string; verificationCode: string; status: string } | null;
}

export function GroupTable({ rows, label }: { rows: GroupStats[]; label: string }) {
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-sm">
        <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
          <tr>
            <th className="px-4 py-2">{label}</th>
            <th className="px-4 py-2 text-right">Qs</th>
            <th className="px-4 py-2 text-right">Attempted</th>
            <th className="px-4 py-2 text-right">Correct</th>
            <th className="px-4 py-2 text-right">Wrong</th>
            <th className="px-4 py-2 text-right">Score</th>
            <th className="px-4 py-2">Performance</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((g) => (
            <tr key={g.key}>
              <td className="px-4 py-2 font-medium">{g.name}</td>
              <td className="px-4 py-2 text-right">{g.totalQuestions}</td>
              <td className="px-4 py-2 text-right">{g.attempted}</td>
              <td className="px-4 py-2 text-right text-emerald-700">{g.correct}{g.partial ? ` (+${g.partial} partial)` : ''}</td>
              <td className="px-4 py-2 text-right text-red-600">{g.incorrect}</td>
              <td className="px-4 py-2 text-right font-semibold">{fmtNum(g.obtainedMarks)}/{fmtNum(g.maxMarks)}</td>
              <td className="min-w-[140px] px-4 py-2">
                <div className="flex items-center gap-2">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100" role="img" aria-label={`${fmtNum(g.percentage)} percent`}>
                    <div className="h-full rounded-full bg-[#2a78d6]" style={{ width: `${Math.max(0, Math.min(100, g.percentage))}%` }} />
                  </div>
                  <span className="w-12 text-right text-xs text-slate-600">{fmtNum(g.percentage)}%</span>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const submitTypeText: Record<string, string> = { MANUAL: 'Submitted by you', AUTO_TIMEOUT: 'Auto-submitted when time ended', AUTO_EXAM_CLOSED: 'Auto-submitted when the exam was closed', AUTO_ADMIN: 'Submitted by an administrator', AUTO_POLICY: 'Auto-submitted (tab-switch limit exceeded)' };

export function ResultPage() {
  const { attemptId = '' } = useParams();
  const loc = useLocation();
  const notice = (loc.state as { notice?: string } | null)?.notice;
  const q = useQuery({
    queryKey: ['result', attemptId],
    queryFn: async () => (await api.get<ResultData>(`/attempts/${attemptId}/result`)).data,
    refetchInterval: (query) => (query.state.data && query.state.data.visibility.visible && !query.state.data.result ? 3000 : false),
  });
  if (q.isLoading) return <Spinner label="Loading result…" />;
  if (q.error) {
    if (q.error instanceof ApiError && q.error.code === 'ATTEMPT_IN_PROGRESS') return <Alert tone="amber">This attempt is still in progress. <Link className="underline" to={`/attempt/${attemptId}`}>Resume</Link></Alert>;
    return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  }
  const d = q.data!;
  const r = d.result;
  return (
    <div className="space-y-6">
      <PageHeader
        title={d.exam.name}
        subtitle={`Attempt #${d.attempt.attemptNumber} · Submitted ${fmtDateTime(d.attempt.submittedAt)}${d.attempt.submitType ? ` · ${submitTypeText[d.attempt.submitType] ?? ''}` : ''}`}
        actions={
          r && (
            <>
              <Button to={`/results/${attemptId}/review`} icon={<FileText className="h-4 w-4" />}>Question-wise review</Button>
              <Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={() => download(`/attempts/${attemptId}/scorecard.pdf`).catch((e) => toast.error(errorMessage(e)))}>Scorecard PDF</Button>
              <Button variant="ghost" className="no-print" onClick={() => window.print()} icon={<Printer className="h-4 w-4" />} aria-label="Print" />
            </>
          )
        }
      />
      {notice && <Alert tone="blue">{notice}</Alert>}
      {d.attempt.status === 'INVALIDATED' && <Alert tone="red" title="This attempt was invalidated">{d.attempt.invalidatedReason}</Alert>}
      {!d.visibility.visible ? (
        <EmptyState
          icon={<Hourglass className="h-10 w-10" />}
          title="Your exam has been submitted"
          description={
            <>
              {d.visibility.reason}
              {d.visibility.availableAt && <> Expected: <strong>{fmtDateTime(d.visibility.availableAt)}</strong>.</>} We&apos;ll email you when it&apos;s available.
            </>
          }
          action={<Button to="/dashboard" variant="secondary">Back to dashboard</Button>}
        />
      ) : !r ? (
        d.resultStatus === 'FAILED' ? <Alert tone="amber">Your exam is submitted. Your result is being processed – please check back in a few minutes.</Alert> : <Spinner label="Evaluating your answers…" />
      ) : (
        <>
          <div className="grid gap-4 rounded-2xl bg-gradient-to-br from-brand-800 to-indigo-700 p-6 text-white md:grid-cols-3">
            <div>
              <p className="text-sm text-brand-100">Your score</p>
              <p className="text-4xl font-bold">{fmtNum(r.obtainedMarks)}<span className="text-xl text-brand-200"> / {fmtNum(r.maxMarks)}</span></p>
              <p className="mt-1 text-brand-100">{fmtNum(r.percentage)}%</p>
            </div>
            <div className="flex items-center">
              {r.passed === null ? (
                <p className="text-sm text-brand-100">No pass mark for this exam</p>
              ) : r.passed ? (
                <p className="flex items-center gap-2 text-2xl font-bold"><CheckCircle2 className="h-8 w-8 text-emerald-300" /> Passed</p>
              ) : (
                <p className="flex items-center gap-2 text-2xl font-bold"><XCircle className="h-8 w-8 text-red-300" /> Not passed</p>
              )}
            </div>
            <div className="text-sm text-brand-100">
              {d.passingCriteria.type !== 'NONE' && <p>Passing: {d.passingCriteria.type === 'PERCENTAGE' ? `${d.passingCriteria.value}%` : `${d.passingCriteria.value} marks`}</p>}
              <p>Time taken: {fmtMinutes(r.timeTakenSeconds)}</p>
              {r.revision > 1 && <p className="mt-1"><Badge tone="amber">Re-evaluated (revision {r.revision})</Badge></p>}
            </div>
          </div>
          {d.certificate && (
            <Alert tone="green" title="Certificate earned!">
              <div className="flex flex-wrap items-center gap-3">
                <span>Certificate {d.certificate.certificateNo} {d.certificate.status === 'REVOKED' && <Badge tone="red">Revoked</Badge>}</span>
                <Button size="sm" icon={<Award className="h-4 w-4" />} onClick={() => download(`/certificates/${d.certificate!.id}/pdf`).catch((e) => toast.error(errorMessage(e)))}>Download certificate</Button>
                <Link to={`/verify/${d.certificate.verificationCode}`} className="text-sm underline">Verification page</Link>
              </div>
            </Alert>
          )}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
            <Stat label="Correct" value={<span className="text-emerald-700">{r.correct}</span>} hint={r.partial ? `${r.partial} partially correct` : undefined} icon={<CheckCircle2 className="h-4 w-4" />} />
            <Stat label="Incorrect" value={<span className="text-red-600">{r.incorrect}</span>} icon={<XCircle className="h-4 w-4" />} />
            <Stat label="Unattempted" value={r.unattempted} hint={`of ${r.totalQuestions}`} icon={<MinusCircle className="h-4 w-4" />} />
            <Stat label="Accuracy" value={`${fmtNum(r.accuracy)}%`} hint="Correct ÷ attempted" icon={<Target className="h-4 w-4" />} />
            <Stat label="Marks" value={<span className="text-base">+{fmtNum(r.positiveMarks)} / −{fmtNum(r.negativeMarks)}</span>} hint="Positive / negative" icon={<Clock className="h-4 w-4" />} />
          </div>
          <Card title="Section-wise performance" padded={false}><GroupTable rows={r.sectionStats} label="Section" /></Card>
          {r.subjectStats.length > 0 && <Card title="Subject-wise performance" padded={false}><GroupTable rows={r.subjectStats} label="Subject" /></Card>}
        </>
      )}
    </div>
  );
}

export interface ReviewQuestion extends Omit<CandidateQuestion, 'state'> {
  sectionName: string;
  code?: string;
  response: Response;
  markedForReview: boolean;
  visited: boolean;
  timeSpentSeconds: number;
  outcome: 'CORRECT' | 'INCORRECT' | 'PARTIAL' | 'UNATTEMPTED' | 'DROPPED' | null;
  awardedMarks: number | null;
  answerKey: AnswerKey | null;
  correction: { action: string; reason: string } | null;
  explanation: string | null;
  solution: string | null;
  reference: string | null;
  videoExplanationUrl: string | null;
}

const outcomeTone = { CORRECT: 'green', INCORRECT: 'red', PARTIAL: 'amber', UNATTEMPTED: 'gray', DROPPED: 'gray' } as const;

export function ReviewList({ questions }: { questions: ReviewQuestion[] }) {
  const [filter, setFilter] = useState<'ALL' | 'CORRECT' | 'INCORRECT' | 'PARTIAL' | 'UNATTEMPTED' | 'MARKED'>('ALL');
  const rows = useMemo(() => questions.filter((q) => (filter === 'ALL' ? true : filter === 'MARKED' ? q.markedForReview : q.outcome === filter)), [questions, filter]);
  const count = (f: string) => questions.filter((q) => (f === 'MARKED' ? q.markedForReview : q.outcome === f)).length;
  return (
    <div className="space-y-4">
      <Tabs
        active={filter}
        onChange={setFilter}
        tabs={[
          { key: 'ALL', label: `All (${questions.length})` },
          { key: 'CORRECT', label: `Correct (${count('CORRECT')})` },
          { key: 'INCORRECT', label: `Incorrect (${count('INCORRECT')})` },
          { key: 'PARTIAL', label: `Partial (${count('PARTIAL')})`, hidden: !count('PARTIAL') },
          { key: 'UNATTEMPTED', label: `Unattempted (${count('UNATTEMPTED')})` },
          { key: 'MARKED', label: `Marked (${count('MARKED')})` },
        ]}
      />
      {rows.length === 0 ? (
        <EmptyState title="No questions in this filter." />
      ) : (
        rows.map((q) => (
          <Card key={q.id}>
            <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
              <span className="font-semibold">Q{q.number}</span>
              <span className="text-slate-500">{q.sectionName}</span>
              {q.code && <span className="text-xs text-slate-400">{q.code}</span>}
              {q.outcome && <Badge tone={outcomeTone[q.outcome]}>{titleCase(q.outcome)}</Badge>}
              {q.markedForReview && <Badge tone="purple">Marked for review</Badge>}
              <span className={cn('ml-auto font-semibold', (q.awardedMarks ?? 0) > 0 ? 'text-emerald-700' : (q.awardedMarks ?? 0) < 0 ? 'text-red-600' : 'text-slate-500')}>
                {q.awardedMarks === null ? '—' : `${q.awardedMarks > 0 ? '+' : ''}${fmtNum(q.awardedMarks)}`} <span className="text-xs font-normal text-slate-400">/ {fmtNum(q.marks)}</span>
              </span>
              <span className="text-xs text-slate-400">{q.timeSpentSeconds ? fmtMinutes(q.timeSpentSeconds) : ''}</span>
            </div>
            {q.passage && (
              <details className="mb-3 rounded-lg bg-slate-50 p-3 text-sm">
                <summary className="cursor-pointer font-medium">Passage: {q.passage.title ?? q.passage.code}</summary>
                <Markdown className="mt-2">{q.passage.body}</Markdown>
              </details>
            )}
            <QuestionView q={q} response={q.response} answerKey={q.answerKey ?? undefined} />
            {!q.response && <p className="mt-2 text-sm text-slate-500">You did not answer this question.</p>}
            {q.correction && <Alert tone="amber" className="mt-3">Answer-key correction ({titleCase(q.correction.action)}): {q.correction.reason}</Alert>}
            {(q.explanation || q.solution || q.reference || q.videoExplanationUrl) && (
              <div className="mt-4 space-y-2 rounded-lg border border-brand-100 bg-brand-50/50 p-4 text-sm">
                {q.explanation && <div><p className="font-semibold">Explanation</p><Markdown>{q.explanation}</Markdown></div>}
                {q.solution && <div><p className="font-semibold">Solution</p><Markdown>{q.solution}</Markdown></div>}
                {q.reference && <p className="text-slate-600">Reference: {q.reference}</p>}
                {q.videoExplanationUrl && <a href={q.videoExplanationUrl} target="_blank" rel="noopener noreferrer" className="text-brand-700 underline">Watch video explanation</a>}
              </div>
            )}
          </Card>
        ))
      )}
    </div>
  );
}

export function ReviewPage() {
  const { attemptId = '' } = useParams();
  const meta = useQuery({ queryKey: ['result', attemptId], queryFn: async () => (await api.get<ResultData>(`/attempts/${attemptId}/result`)).data });
  const q = useQuery({ queryKey: ['review', attemptId], queryFn: async () => (await api.get<ReviewQuestion[]>(`/attempts/${attemptId}/result/questions`)).data });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} />;
  return (
    <div>
      <PageHeader title="Question-wise review" subtitle={meta.data?.exam.name} back={<Link to={`/results/${attemptId}`} className="text-sm text-brand-700 hover:underline">← Back to result</Link>} />
      {meta.data && !meta.data.showAnswers && <Alert tone="blue" className="mb-4">Correct answers are not shown for this exam.</Alert>}
      {meta.data && !meta.data.explanationsVisible && <Alert tone="blue" className="mb-4">Explanations will be available later.</Alert>}
      <ReviewList questions={q.data ?? []} />
    </div>
  );
}
