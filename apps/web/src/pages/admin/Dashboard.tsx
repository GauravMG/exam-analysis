import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Activity, AlertTriangle, BookCopy, ClipboardList, IndianRupee, Percent, Upload, UserPlus, Users } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDateTime, fmtMoney, fmtNum, titleCase } from '@/lib/format';
import { Alert, Card, DataTable, ErrorState, PageHeader, Skeleton, Stat, StatusBadge } from '@/components/ui';
import { LineChartView } from './Charts';

interface Dash {
  kpis: { users: number; newUsers7d: number; activeUsers30d: number; exams: Record<string, number>; attemptsToday: number; inProgress: number; submissions7d: number; averagePercentage30d: number | null; pendingImports: number; failedResults: number; newContacts: number };
  revenue: { last30Days: number; paidOrders: number } | null;
  series: { date: string; registrations: number; attempts: number }[];
  recentAttempts: { id: string; user: string; email: string; exam: string; status: string; startedAt: string; score: string | null }[];
  recentAudit: { id: string; action: string; actorLabel: string | null; entityType: string | null; createdAt: string }[];
}

export default function AdminDashboard() {
  const { can } = useAuth();
  const q = useQuery({ queryKey: ['admin-dashboard'], queryFn: async () => (await api.get<Dash>('/admin/dashboard')).data, refetchInterval: 60_000 });
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  const k = d?.kpis;
  const totalExams = k ? Object.values(k.exams).reduce((a, b) => a + b, 0) : 0;
  return (
    <div className="space-y-6">
      <PageHeader title="Dashboard" subtitle="Platform activity at a glance." />
      {k && k.failedResults > 0 && <Alert tone="red" title={`${k.failedResults} result evaluation(s) failed`}>They are retried automatically every 5 minutes. Check Attempts for details.</Alert>}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {!k ? (
          Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-24" />)
        ) : (
          <>
            <Stat label="Total users" value={k.users} hint={`${k.activeUsers30d} active in 30 days`} icon={<Users className="h-4 w-4" />} />
            <Stat label="New users (7 days)" value={k.newUsers7d} icon={<UserPlus className="h-4 w-4" />} />
            <Stat label="Exams" value={totalExams} hint={`${k.exams.ACTIVE ?? 0} active · ${k.exams.DRAFT ?? 0} draft · ${k.exams.IN_REVIEW ?? 0} in review`} icon={<ClipboardList className="h-4 w-4" />} />
            <Stat label="In progress now" value={k.inProgress} hint={`${k.attemptsToday} started today`} icon={<Activity className="h-4 w-4" />} />
            <Stat label="Submissions (7 days)" value={k.submissions7d} icon={<BookCopy className="h-4 w-4" />} />
            <Stat label="Average score (30 days)" value={k.averagePercentage30d === null ? '—' : `${fmtNum(k.averagePercentage30d)}%`} icon={<Percent className="h-4 w-4" />} />
            <Stat label="Pending imports" value={k.pendingImports} hint={k.newContacts ? `${k.newContacts} new contact messages` : undefined} icon={<Upload className="h-4 w-4" />} />
            {d?.revenue ? (
              <Stat label="Revenue (30 days)" value={fmtMoney(d.revenue.last30Days)} hint={`${d.revenue.paidOrders} paid orders`} icon={<IndianRupee className="h-4 w-4" />} />
            ) : (
              <Stat label="Failed evaluations" value={k.failedResults} icon={<AlertTriangle className="h-4 w-4" />} />
            )}
          </>
        )}
      </div>
      {can('report.read') && (
        <Card title="Registrations & attempts – last 30 days">
          {d ? <LineChartView data={d.series} x="date" series={[{ key: 'registrations', label: 'Registrations' }, { key: 'attempts', label: 'Attempts started' }]} /> : <Skeleton className="h-64" />}
        </Card>
      )}
      <div className="grid gap-6 xl:grid-cols-2">
        {can('attempt.read') && (
          <Card title="Recent attempts" actions={<Link to="/admin/attempts" className="text-sm text-brand-700 hover:underline">All attempts</Link>} padded={false}>
            <DataTable
              loading={!d}
              rows={d?.recentAttempts}
              columns={[
                { key: 'user', header: 'Candidate', render: (r) => <Link to={`/admin/attempts/${r.id}`} className="font-medium hover:text-brand-700">{r.user}</Link> },
                { key: 'exam', header: 'Exam', render: (r) => <span className="line-clamp-1">{r.exam}</span> },
                { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                { key: 'score', header: 'Score', render: (r) => r.score ?? '—' },
              ]}
            />
          </Card>
        )}
        {can('audit.read') && (
          <Card title="Recent admin activity" actions={<Link to="/admin/audit-logs" className="text-sm text-brand-700 hover:underline">Audit logs</Link>} padded={false}>
            <DataTable
              loading={!d}
              rows={d?.recentAudit}
              columns={[
                { key: 'action', header: 'Action', render: (r) => titleCase(r.action) },
                { key: 'actor', header: 'By', render: (r) => <span className="line-clamp-1 text-xs">{r.actorLabel ?? 'System'}</span> },
                { key: 'at', header: 'When', render: (r) => <span className="text-xs">{fmtDateTime(r.createdAt)}</span> },
              ]}
            />
          </Card>
        )}
      </div>
    </div>
  );
}
