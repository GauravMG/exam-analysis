import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDateTime, fmtNum, titleCase } from '@/lib/format';
import { Alert, Badge, Button, Card, ConfirmDialog, DataTable, ErrorState, Field, Input, KeyValue, Modal, PageHeader, Pagination, Spinner, StatusBadge, Tabs, Textarea } from '@/components/ui';
import { FilterBar, FilterSelect, SearchBox, useAction, useList } from './common';
import { GroupTable, ReviewList, type ResultData, type ReviewQuestion } from '@/pages/user/Result';

interface Row {
  id: string;
  user: { id: string; firstName: string; lastName: string | null; email: string };
  exam: { id: string; name: string; code: string };
  attemptNumber: number;
  version: number;
  status: string;
  submitType: string | null;
  startedAt: string;
  deadlineAt: string;
  submittedAt: string | null;
  tabSwitchCount: number;
  ip: string | null;
  score: { obtainedMarks: number; maxMarks: number; percentage: number } | null;
  resultStatus: string | null;
}

export function AttemptsPage() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const list = useList<Row>('admin-attempts', '/admin/attempts', { examId: params.get('examId') ?? '' });
  const exams = useQuery({ queryKey: ['exam-options'], queryFn: async () => (await api.get<{ id: string; name: string }[]>('/admin/exams?pageSize=100')).data });
  return (
    <div>
      <PageHeader title="Attempts" subtitle="Monitor in-progress and submitted attempts, investigate activity and take corrective action." />
      <FilterBar>
        <SearchBox value={list.params.q ?? ''} onChange={(v) => list.set('q', v)} placeholder="Candidate email, name or mobile" />
        <FilterSelect label="Exam" value={list.params.examId ?? ''} onChange={(v) => list.set('examId', v)} options={(exams.data ?? []).map((e) => [e.id, e.name])} />
        <FilterSelect label="Status" value={list.params.status ?? ''} onChange={(v) => list.set('status', v)} options={[['IN_PROGRESS', 'In progress'], ['SUBMITTED', 'Submitted'], ['AUTO_SUBMITTED', 'Auto-submitted'], ['INVALIDATED', 'Invalidated']]} />
        <FilterSelect label="Flags" value={list.params.suspicious ?? ''} onChange={(v) => list.set('suspicious', v)} options={[['true', 'Tab switches recorded']]} />
      </FilterBar>
      {list.error ? <ErrorState error={list.error} /> : (
        <>
          <DataTable
            loading={list.isLoading}
            rows={list.rows}
            onRowClick={(r) => nav(`/admin/attempts/${r.id}`)}
            columns={[
              { key: 'u', header: 'Candidate', render: (r) => <><p className="font-medium">{r.user.firstName} {r.user.lastName}</p><p className="text-xs text-slate-500">{r.user.email}</p></> },
              { key: 'e', header: 'Exam', render: (r) => <><p>{r.exam.name}</p><p className="text-xs text-slate-500">#{r.attemptNumber} · v{r.version}</p></> },
              { key: 's', header: 'Status', render: (r) => <div className="flex flex-col items-start gap-1"><StatusBadge status={r.status} />{r.submitType && r.submitType !== 'MANUAL' && <span className="text-xs text-slate-500">{titleCase(r.submitType)}</span>}{r.resultStatus === 'FAILED' && <Badge tone="red">Evaluation failed</Badge>}</div> },
              { key: 't', header: 'Started / deadline', render: (r) => <span className="text-xs">{fmtDateTime(r.startedAt)}<br />{fmtDateTime(r.deadlineAt)}</span> },
              { key: 'sc', header: 'Score', render: (r) => (r.score ? `${fmtNum(r.score.obtainedMarks)}/${fmtNum(r.score.maxMarks)}` : '—') },
              { key: 'tab', header: 'Tab switches', render: (r) => (r.tabSwitchCount ? <Badge tone="amber">{r.tabSwitchCount}</Badge> : 0) },
            ]}
          />
          <Pagination meta={list.meta} onPage={(p) => list.set('page', String(p))} />
        </>
      )}
    </div>
  );
}

interface Detail extends ResultData {
  user: { id: string; firstName: string; lastName: string | null; email: string; mobile: string };
  ip: string | null;
  userAgent: string | null;
  tabSwitchCount: number;
  extendedSeconds: number;
  lastActivityAt: string;
  events: { id: string; type: string; meta: unknown; ip: string | null; createdAt: string }[];
  revisions: { id: string; revision: number; reason: string; snapshot: { obtainedMarks: number; percentage: number }; createdAt: string }[];
  questions: ReviewQuestion[];
  liveProgress: { answered: number; visited: number; marked: number; total: number } | null;
}

export function AttemptDetail() {
  const { id = '' } = useParams();
  const { can } = useAuth();
  const q = useQuery({ queryKey: ['admin-attempt', id], queryFn: async () => (await api.get<Detail>(`/admin/attempts/${id}`)).data, refetchInterval: (query) => (query.state.data?.attempt.status === 'IN_PROGRESS' ? 15000 : false) });
  const [tab, setTab] = useState<'summary' | 'responses' | 'timeline'>('summary');
  const [dialog, setDialog] = useState<null | 'force' | 'invalidate' | 'extend' | 'reeval'>(null);
  const [minutes, setMinutes] = useState('10');
  const [reason, setReason] = useState('');
  const inv = ['admin-attempt', 'admin-attempts'];
  const force = useAction((r: string) => api.post(`/admin/attempts/${id}/force-submit`, { reason: r }), { success: 'Attempt submitted', invalidate: inv, onSuccess: () => setDialog(null) });
  const invalidate = useAction((r: string) => api.post(`/admin/attempts/${id}/invalidate`, { reason: r }), { success: 'Attempt invalidated', invalidate: inv, onSuccess: () => setDialog(null) });
  const reeval = useAction((r: string) => api.post(`/admin/attempts/${id}/reevaluate`, { reason: r }), { success: 'Re-evaluated', invalidate: inv, onSuccess: () => setDialog(null) });
  const extend = useAction(() => api.post(`/admin/attempts/${id}/extend`, { minutes: Number(minutes), reason }), { success: 'Time extended', invalidate: inv, onSuccess: () => setDialog(null) });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} />;
  const d = q.data!;
  const inProgress = d.attempt.status === 'IN_PROGRESS';
  return (
    <div className="space-y-4">
      <PageHeader
        back={<Link to="/admin/attempts" className="text-sm text-brand-700 hover:underline">← Attempts</Link>}
        title={`${d.user.firstName} ${d.user.lastName ?? ''} · ${d.exam.name}`}
        subtitle={<span className="flex flex-wrap items-center gap-2">Attempt #{d.attempt.attemptNumber} · version {d.attempt.examVersion} <StatusBadge status={d.attempt.status} /></span>}
        actions={
          can('attempt.manage') && (
            <>
              {inProgress && <Button variant="secondary" onClick={() => { setReason(''); setDialog('extend'); }}>Extend time</Button>}
              {inProgress && <Button variant="danger" onClick={() => setDialog('force')}>Force submit</Button>}
              {!inProgress && can('result.modify') && d.attempt.status !== 'INVALIDATED' && <Button variant="secondary" onClick={() => setDialog('reeval')}>Re-evaluate</Button>}
              {d.attempt.status !== 'INVALIDATED' && <Button variant="ghost" className="text-red-600" onClick={() => setDialog('invalidate')}>Invalidate</Button>}
            </>
          )
        }
      />
      {d.attempt.invalidatedReason && <Alert tone="red" title="Invalidated">{d.attempt.invalidatedReason}</Alert>}
      <Tabs active={tab} onChange={setTab} tabs={[{ key: 'summary', label: 'Summary' }, { key: 'responses', label: 'Responses', hidden: inProgress }, { key: 'timeline', label: `Activity (${d.events.length})` }]} />
      {tab === 'summary' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Attempt">
            <KeyValue
              items={[
                ['Candidate', <Link to={`/admin/users/${d.user.id}`} className="text-brand-700">{d.user.email}</Link>],
                ['Mobile', d.user.mobile],
                ['Started', fmtDateTime(d.attempt.startedAt)],
                ['Deadline', fmtDateTime(d.attempt.deadlineAt)],
                ['Submitted', fmtDateTime(d.attempt.submittedAt)],
                ['Submit type', d.attempt.submitType ? titleCase(d.attempt.submitType) : '—'],
                ['Time extended', d.extendedSeconds ? `${d.extendedSeconds / 60} min` : '—'],
                ['Tab switches', d.tabSwitchCount],
                ['IP', d.ip ?? '—'],
                ['Last activity', fmtDateTime(d.lastActivityAt)],
              ]}
            />
            <p className="mt-3 break-all text-xs text-slate-400">{d.userAgent}</p>
          </Card>
          <Card title="Result">
            {d.liveProgress ? (
              <p className="text-sm">In progress: {d.liveProgress.answered} answered, {d.liveProgress.visited} visited, {d.liveProgress.marked} marked of {d.liveProgress.total}.</p>
            ) : d.result ? (
              <>
                <p className="text-3xl font-bold">{fmtNum(d.result.obtainedMarks)} <span className="text-base font-normal text-slate-500">/ {fmtNum(d.result.maxMarks)} ({fmtNum(d.result.percentage)}%)</span></p>
                <p className="mt-1 text-sm text-slate-600">Correct {d.result.correct} · Incorrect {d.result.incorrect} · Partial {d.result.partial} · Unattempted {d.result.unattempted} {d.result.passed !== null && (d.result.passed ? <Badge tone="green">Pass</Badge> : <Badge tone="red">Fail</Badge>)}</p>
                {d.certificate && <p className="mt-2 text-sm">Certificate {d.certificate.certificateNo} <StatusBadge status={d.certificate.status} /></p>}
                <div className="mt-3"><GroupTable rows={d.result.sectionStats} label="Section" /></div>
                {d.revisions.length > 0 && (
                  <div className="mt-3 text-sm">
                    <p className="font-semibold">Revisions</p>
                    {d.revisions.map((r) => <p key={r.id} className="text-slate-600">Rev {r.revision}: {fmtNum(r.snapshot.obtainedMarks)} ({fmtNum(r.snapshot.percentage)}%) – {r.reason} · {fmtDateTime(r.createdAt)}</p>)}
                  </div>
                )}
              </>
            ) : (
              <p className="text-sm text-slate-500">Result status: {d.resultStatus ?? '—'}</p>
            )}
          </Card>
        </div>
      )}
      {tab === 'responses' && <ReviewList questions={d.questions} />}
      {tab === 'timeline' && (
        <Card padded={false}>
          <DataTable rows={d.events} empty="No events." columns={[
            { key: 'at', header: 'Time', render: (e) => <span className="text-xs">{fmtDateTime(e.createdAt)}</span> },
            { key: 'type', header: 'Event', render: (e) => <Badge tone={['TAB_SWITCH', 'FULLSCREEN_EXIT', 'COPY_BLOCKED', 'MULTI_TAB_DETECTED'].includes(e.type) ? 'amber' : 'gray'}>{titleCase(e.type)}</Badge> },
            { key: 'meta', header: 'Details', render: (e) => <span className="text-xs text-slate-500">{e.meta ? JSON.stringify(e.meta) : ''}</span> },
            { key: 'ip', header: 'IP', render: (e) => <span className="text-xs">{e.ip ?? ''}</span> },
          ]} />
        </Card>
      )}
      <ConfirmDialog open={dialog === 'force'} onClose={() => setDialog(null)} onConfirm={(r) => force.mutate(r)} title="Force-submit attempt" message="The candidate's saved answers are evaluated immediately." requireReason="Reason" tone="danger" loading={force.isPending} />
      <ConfirmDialog open={dialog === 'invalidate'} onClose={() => setDialog(null)} onConfirm={(r) => invalidate.mutate(r)} title="Invalidate attempt" message="The attempt is excluded from results and reports, its certificate is revoked, and it no longer counts toward the attempt limit." requireReason="Reason (e.g. malpractice, technical issue)" tone="danger" loading={invalidate.isPending} />
      <ConfirmDialog open={dialog === 'reeval'} onClose={() => setDialog(null)} onConfirm={(r) => reeval.mutate(r)} title="Re-evaluate attempt" message="Recalculates the score using current answer-key corrections. The previous result is kept as a revision." requireReason="Reason" loading={reeval.isPending} />
      <Modal open={dialog === 'extend'} onClose={() => setDialog(null)} title="Extend time" size="sm" footer={<><Button variant="secondary" onClick={() => setDialog(null)}>Cancel</Button><Button loading={extend.isPending} disabled={reason.length < 3} onClick={() => extend.mutate()}>Extend</Button></>}>
        <div className="space-y-3">
          <Field label="Additional minutes"><Input type="number" min={1} max={240} value={minutes} onChange={(e) => setMinutes(e.target.value)} /></Field>
          <Field label="Reason" required><Textarea value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        </div>
      </Modal>
    </div>
  );
}
