import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Award, CalendarClock, Clock, FileQuestion, Languages, ListChecks, MinusCircle, Repeat, Target } from 'lucide-react';
import { api, ApiError, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDateTime, fmtMoney, titleCase } from '@/lib/format';
import { Alert, Badge, Button, Card, ErrorState, Spinner } from '@/components/ui';
import { Markdown } from '@/components/Markdown';
import { availabilityLabel, availabilityTone, PriceBadge, type ExamCardData } from './shared';

export interface ExamDetailData extends ExamCardData {
  instructions: string | null;
  status: string;
  sections: { name: string; description: string | null; subject: string | null; questions: number; marks: number }[];
  marking: { negativeMarkingEnabled: boolean; schemes: string[]; unattemptedMarks: number; partialMarking: boolean } | null;
  passing: { criteria: string; value: number | null };
  resultVisibility: string;
  resultPublishAt: string | null;
  certificateCriteria: { criteria: string; minPercentage: number | null } | null;
  security: { fullScreen: string; detectTabSwitch: boolean; maxTabSwitches: number | null; blockCopyPaste: boolean };
  endBehavior: string;
  timerWarnings: number[];
  viewer: null | {
    attemptsUsed: number;
    inProgressAttemptId: string | null;
    canStart: boolean;
    reasonCode: string | null;
    reason: string | null;
    entitled: boolean;
    pendingOrderId: string | null;
    lastSubmittedAttemptId: string | null;
  };
}

export const useExamDetail = (slug: string) => useQuery({ queryKey: ['exam', slug], queryFn: async () => (await api.get<ExamDetailData>(`/exams/${slug}`)).data });

const visibilityText: Record<string, string> = {
  IMMEDIATE: 'Immediately after submission',
  AFTER_EXAM_CLOSE: 'After the exam closes',
  SCHEDULED: 'On the scheduled date',
  MANUAL: 'When published by the exam team',
};

export function passingText(p: { criteria: string; value: number | null }) {
  if (p.criteria === 'MARKS') return `${p.value} marks`;
  if (p.criteria === 'PERCENTAGE') return `${p.value}%`;
  return 'Not applicable';
}

export default function ExamDetail() {
  const { slug = '' } = useParams();
  const { me } = useAuth();
  const nav = useNavigate();
  const q = useExamDetail(slug);
  const buy = useMutation({
    mutationFn: async (examId: string) => (await api.post<{ id: string }>('/orders', { examId }, { headers: { 'Idempotency-Key': `${examId}-${Date.now()}` } })).data,
    onSuccess: (o) => nav(`/checkout/${o.id}`),
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (q.isLoading) return <Spinner />;
  if (q.error) {
    if (q.error instanceof ApiError && q.error.status === 404)
      return (
        <div className="mx-auto max-w-lg px-4 py-16 text-center">
          <h1 className="text-xl font-semibold">Exam not found</h1>
          <Link to="/exams" className="mt-3 inline-block text-brand-700 hover:underline">Browse exams</Link>
        </div>
      );
    return <div className="mx-auto max-w-3xl px-4 py-10"><ErrorState error={q.error} onRetry={() => q.refetch()} /></div>;
  }
  const e = q.data!;
  const v = e.viewer;

  const cta = (() => {
    if (!me) {
      return (
        <>
          <Button size="lg" className="w-full" onClick={() => nav(`/login?returnUrl=${encodeURIComponent(`/exams/${e.slug}/instructions`)}`)}>
            {e.isFree ? 'Start Exam' : `Buy for ${fmtMoney(e.price, e.currency)}`}
          </Button>
          <p className="text-center text-sm text-slate-500">Please log in or register to {e.isFree ? 'start this exam' : 'purchase'}.</p>
        </>
      );
    }
    if (v?.inProgressAttemptId)
      return <Button size="lg" variant="success" className="w-full" onClick={() => nav(`/attempt/${v.inProgressAttemptId}`)}>Resume Exam</Button>;
    if (!e.isFree && !v?.entitled && e.availability !== 'CLOSED')
      return (
        <>
          <Button size="lg" className="w-full" loading={buy.isPending} onClick={() => (v?.pendingOrderId ? nav(`/checkout/${v.pendingOrderId}`) : buy.mutate(e.id))}>
            {v?.pendingOrderId ? 'Complete purchase' : `Buy Now – ${fmtMoney(e.price, e.currency)}`}
          </Button>
          <p className="text-center text-xs text-slate-500">One-time purchase · secure payment</p>
        </>
      );
    if (v?.canStart)
      return <Button size="lg" className="w-full" onClick={() => nav(`/exams/${e.slug}/instructions`)}>Start Exam</Button>;
    return (
      <>
        <Button size="lg" className="w-full" disabled>
          {v?.reasonCode === 'MAX_ATTEMPTS_REACHED' ? 'Attempt limit reached' : 'Not available'}
        </Button>
        {v?.reason && <p className="text-center text-sm text-slate-500">{v.reasonCode === 'EXAM_NOT_OPEN' && e.startAt && e.availability === 'UPCOMING' ? `Opens on ${fmtDateTime(e.startAt)}` : v.reason}</p>}
      </>
    );
  })();

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <nav className="mb-3 text-sm text-slate-500" aria-label="Breadcrumb">
        <Link to="/exams" className="hover:text-slate-900">Exams</Link> ›{' '}
        {e.category.parent && <><Link to={`/exams?category=${e.category.parent.slug}`} className="hover:text-slate-900">{e.category.parent.name}</Link> ›{' '}</>}
        <Link to={`/exams?category=${e.category.slug}`} className="hover:text-slate-900">{e.category.name}</Link>
      </nav>
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <div>
            <div className="mb-2 flex flex-wrap gap-2">
              <Badge tone={availabilityTone[e.availability]}>{availabilityLabel[e.availability]}</Badge>
              <PriceBadge isFree={e.isFree} price={e.price} currency={e.currency} />
              <Badge>{titleCase(e.examType)}</Badge>
              <Badge>{titleCase(e.difficulty)}</Badge>
              {v?.entitled && !e.isFree && <Badge tone="green">Purchased</Badge>}
            </div>
            <h1 className="text-2xl font-bold md:text-3xl">{e.name}</h1>
            <p className="mt-1 text-sm text-slate-500">Exam code: {e.code}</p>
            {e.description && <Markdown className="mt-3">{e.description}</Markdown>}
          </div>
          <Card title="Exam pattern" padded={false}>
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-5 py-2">Section</th>
                    <th className="px-5 py-2">Subject</th>
                    <th className="px-5 py-2 text-right">Questions</th>
                    <th className="px-5 py-2 text-right">Marks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {e.sections.map((s) => (
                    <tr key={s.name}>
                      <td className="px-5 py-2 font-medium">{s.name}</td>
                      <td className="px-5 py-2 text-slate-600">{s.subject ?? '—'}</td>
                      <td className="px-5 py-2 text-right">{s.questions}</td>
                      <td className="px-5 py-2 text-right">{s.marks}</td>
                    </tr>
                  ))}
                  <tr className="bg-slate-50 font-semibold">
                    <td className="px-5 py-2" colSpan={2}>Total</td>
                    <td className="px-5 py-2 text-right">{e.totalQuestions}</td>
                    <td className="px-5 py-2 text-right">{e.maxMarks}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Card>
          {e.instructions && (
            <Card title="Instructions">
              <Markdown>{e.instructions}</Markdown>
            </Card>
          )}
        </div>
        <aside className="space-y-4">
          <Card>
            <ul className="space-y-3 text-sm">
              <Row icon={FileQuestion} label="Questions" value={e.totalQuestions} />
              <Row icon={Clock} label="Duration" value={`${e.durationMinutes} minutes`} />
              <Row icon={Target} label="Maximum marks" value={e.maxMarks} />
              <Row icon={MinusCircle} label="Negative marking" value={e.negativeMarking ? `Yes (${e.marking?.schemes.join(', ')})` : 'No'} />
              <Row icon={ListChecks} label="Passing" value={passingText(e.passing)} />
              <Row icon={Repeat} label="Attempts allowed" value={e.maxAttempts === null ? 'Unlimited' : `${v ? `${v.attemptsUsed} of ` : ''}${e.maxAttempts}`} />
              <Row icon={Languages} label="Language" value={e.language.toUpperCase()} />
              {(e.startAt || e.endAt) && <Row icon={CalendarClock} label="Window" value={`${e.startAt ? fmtDateTime(e.startAt) : 'Now'} – ${e.endAt ? fmtDateTime(e.endAt) : 'No end date'}`} />}
              <Row icon={Award} label="Certificate" value={e.certificateCriteria ? (e.certificateCriteria.criteria === 'MIN_PERCENTAGE' ? `Score ≥ ${e.certificateCriteria.minPercentage}%` : e.certificateCriteria.criteria === 'PASS' ? 'On passing' : 'On completion') : 'Not offered'} />
            </ul>
            <p className="mt-4 text-xs text-slate-500">Results: {visibilityText[e.resultVisibility] ?? e.resultVisibility}.</p>
            <div className="mt-4 space-y-2">{cta}</div>
            {v?.lastSubmittedAttemptId && (
              <Link to={`/results/${v.lastSubmittedAttemptId}`} className="mt-3 block text-center text-sm font-medium text-brand-700 hover:underline">
                View my latest result
              </Link>
            )}
          </Card>
          {e.availability === 'UPCOMING' && <Alert tone="blue">This exam opens on {fmtDateTime(e.startAt)}.</Alert>}
        </aside>
      </div>
    </div>
  );
}

function Row({ icon: Icon, label, value }: { icon: typeof Clock; label: string; value: React.ReactNode }) {
  return (
    <li className="flex items-start justify-between gap-3">
      <span className="flex items-center gap-2 text-slate-500"><Icon className="h-4 w-4" aria-hidden /> {label}</span>
      <span className="text-right font-medium">{value}</span>
    </li>
  );
}
