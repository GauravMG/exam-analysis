import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Award, BookOpenCheck, Clock, Percent, PlayCircle, Trophy } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDateTime, fmtDuration, fmtMoney, fmtNum } from '@/lib/format';
import { Badge, Button, Card, EmptyState, ErrorState, PageHeader, Skeleton, Stat } from '@/components/ui';

export interface ExamSummary {
  exam: { id: string; name: string; slug: string; code: string; category: string | null; durationMinutes: number; status: string; availability: string; isFree: boolean };
  attemptsUsed: number;
  maxAttempts: number | null;
  purchased: boolean;
  inProgressAttemptId: string | null;
  resultSelectionRule: string;
  resultVisible: boolean;
  considered: { attemptId: string; attemptNumber: number; obtainedMarks: number; maxMarks: number; percentage: number; passed: boolean | null } | null;
  lastAttemptAt: string | null;
}

interface DashboardData {
  stats: { attemptsCompleted: number; examsTaken: number; certificates: number; averagePercentage: number | null };
  ongoing: { attemptId: string; exam: { id: string; name: string; slug: string }; deadlineAt: string; startedAt: string }[];
  available: { id: string; name: string; slug: string; category: string; durationMinutes: number; totalQuestions: number; isFree: boolean; price: number }[];
  recentResults: { attemptId: string; exam: { name: string; slug: string }; attemptNumber: number; submittedAt: string; resultVisible: boolean; score: { obtainedMarks: number; maxMarks: number; percentage: number; passed: boolean | null } | null }[];
  myExams: ExamSummary[];
}

function Countdown({ deadline }: { deadline: string }) {
  const [left, setLeft] = useState(() => (new Date(deadline).getTime() - Date.now()) / 1000);
  useEffect(() => {
    const t = setInterval(() => setLeft((new Date(deadline).getTime() - Date.now()) / 1000), 1000);
    return () => clearInterval(t);
  }, [deadline]);
  return <span className="font-mono tabular-nums">{fmtDuration(left)}</span>;
}

export default function Dashboard() {
  const { me } = useAuth();
  const q = useQuery({ queryKey: ['dashboard'], queryFn: async () => (await api.get<DashboardData>('/me/dashboard')).data, refetchInterval: 60_000 });
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  const isNew = d && d.stats.attemptsCompleted === 0 && d.ongoing.length === 0;
  return (
    <div className="space-y-6">
      <PageHeader title={`Hello, ${me?.user.firstName} 👋`} subtitle={isNew ? 'Welcome! Start your first mock test below.' : 'Here is your progress at a glance.'} />
      {d?.ongoing.map((o) => (
        <div key={o.attemptId} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4">
          <div>
            <p className="text-sm font-semibold text-amber-900">Exam in progress: {o.exam.name}</p>
            <p className="text-sm text-amber-800">Time remaining: <Countdown deadline={o.deadlineAt} /></p>
          </div>
          <Button to={`/attempt/${o.attemptId}`} variant="success" icon={<PlayCircle className="h-4 w-4" />}>Continue Exam</Button>
        </div>
      ))}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {d ? (
          <>
            <Stat label="Attempts completed" value={d.stats.attemptsCompleted} icon={<BookOpenCheck className="h-4 w-4" />} />
            <Stat label="Exams taken" value={d.stats.examsTaken} icon={<Trophy className="h-4 w-4" />} />
            <Stat label="Average score" value={d.stats.averagePercentage === null ? '—' : `${fmtNum(d.stats.averagePercentage)}%`} hint="Recent visible results" icon={<Percent className="h-4 w-4" />} />
            <Stat label="Certificates" value={d.stats.certificates} icon={<Award className="h-4 w-4" />} />
          </>
        ) : (
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-24" />)
        )}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Recent results" actions={<Link to="/attempts" className="text-sm text-brand-700 hover:underline">All attempts</Link>}>
          {!d ? (
            <Skeleton className="h-32" />
          ) : d.recentResults.length === 0 ? (
            <EmptyState title="No results yet" description="Your results will appear here after you submit an exam." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {d.recentResults.map((r) => (
                <li key={r.attemptId} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <Link to={`/results/${r.attemptId}`} className="block truncate font-medium hover:text-brand-700">{r.exam.name}</Link>
                    <p className="text-xs text-slate-500">Attempt #{r.attemptNumber} · {fmtDateTime(r.submittedAt)}</p>
                  </div>
                  {r.score ? (
                    <div className="text-right">
                      <p className="font-semibold">{fmtNum(r.score.obtainedMarks)}/{fmtNum(r.score.maxMarks)}</p>
                      <p className="text-xs text-slate-500">{fmtNum(r.score.percentage)}% {r.score.passed !== null && (r.score.passed ? <Badge tone="green">Pass</Badge> : <Badge tone="red">Fail</Badge>)}</p>
                    </div>
                  ) : (
                    <Badge tone="amber">Result pending</Badge>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Available exams" actions={<Link to="/exams" className="text-sm text-brand-700 hover:underline">Browse catalog</Link>}>
          {!d ? (
            <Skeleton className="h-32" />
          ) : d.available.length === 0 ? (
            <EmptyState title="No new exams are open right now" description="Check back soon or browse upcoming exams." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {d.available.map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <Link to={`/exams/${e.slug}`} className="block truncate font-medium hover:text-brand-700">{e.name}</Link>
                    <p className="flex items-center gap-2 text-xs text-slate-500"><Clock className="h-3 w-3" /> {e.durationMinutes} min · {e.totalQuestions} questions · {e.category}</p>
                  </div>
                  {e.isFree ? <Badge tone="green">Free</Badge> : <Badge tone="purple">{fmtMoney(e.price)}</Badge>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
