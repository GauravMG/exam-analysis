import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowDown, ArrowUp, CheckCircle2, Download, Eye, Plus, Trash2, Upload, XCircle } from 'lucide-react';
import { api, ApiError, download, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDateTime, fmtNum, fromLocalInput, titleCase, toLocalInput } from '@/lib/format';
import {
  Alert, Badge, Button, Card, Checkbox, ConfirmDialog, DataTable, ErrorState, Field, Input, Modal, PageHeader, Pagination, Select, Spinner, StatusBadge, Tabs, Textarea, Toggle,
} from '@/components/ui';
import { useAction, useList, numOrNull } from './common';
import { useCategoryOptions, useSubjects } from './Catalog';

export interface ExamSettings {
  negativeMarkingEnabled: boolean;
  defaultMarks: number;
  defaultNegativeMarks: number;
  unattemptedMarks: number;
  partialMarkingEnabled: boolean;
  scoreDecimals: number;
  minScore: 'ALLOW_NEGATIVE' | 'FLOOR_AT_ZERO';
  randomizeQuestions: boolean;
  randomizeOptions: boolean;
  navigationMode: 'FREE';
  endBehavior: 'CUT_OFF_AT_END' | 'ALLOW_FULL_DURATION';
  timerWarnings: number[];
  autosaveIntervalSeconds: number;
  passingCriteria: 'NONE' | 'MARKS' | 'PERCENTAGE';
  passingValue: number | null;
  resultVisibility: 'IMMEDIATE' | 'AFTER_EXAM_CLOSE' | 'SCHEDULED' | 'MANUAL';
  resultPublishAt: string | null;
  showAnswers: boolean;
  explanationVisibility: 'WITH_RESULT' | 'AFTER_EXAM_CLOSE' | 'AFTER_RESULT_PUBLISH' | 'NEVER';
  resultSelectionRule: 'LATEST' | 'BEST' | 'FIRST' | 'ALL';
  expectedTotalQuestions: number | null;
  security: { fullScreen: 'OFF' | 'PROMPT'; detectTabSwitch: boolean; maxTabSwitches: number | null; blockCopyPaste: boolean };
  certificate: { enabled: boolean; criteria: 'PASS' | 'MIN_PERCENTAGE' | 'COMPLETION'; minPercentage: number | null; templateId: string | null };
}

interface SectionQ {
  id: string;
  questionId: string;
  code: string;
  type: string;
  typeLabel: string;
  status: string;
  difficulty: string;
  text: string;
  version: number | null;
  newerThanPublished: boolean;
  sortOrder: number;
  marks: number | null;
  negativeMarks: number | null;
  effectiveMarks: number | null;
  effectiveNegativeMarks: number | null;
}
interface Section {
  id: string;
  name: string;
  description: string | null;
  instructions: string | null;
  subjectId: string | null;
  subjectName: string | null;
  sortOrder: number;
  defaultMarks: number | null;
  defaultNegativeMarks: number | null;
  randomizeQuestions: boolean | null;
  randomizeOptions: boolean | null;
  questions: SectionQ[];
}
export interface ExamDetail {
  id: string;
  name: string;
  code: string;
  slug: string;
  description: string | null;
  categoryId: string;
  category: { id: string; name: string };
  examType: string;
  language: string;
  difficulty: string;
  isFree: boolean;
  price: number;
  currency: string;
  durationMinutes: number;
  maxAttempts: number | null;
  startAt: string | null;
  endAt: string | null;
  instructions: string | null;
  status: string;
  settings: ExamSettings;
  isFeatured: boolean;
  isListed: boolean;
  tags: string[];
  currentVersionId: string | null;
  hasUnpublishedChanges: boolean;
  resultsPublishedAt: string | null;
  reviewComment: string | null;
  totals: { questions: number; maxMarks: number };
  validation: string[];
  attemptStats: Record<string, number>;
  versions: { id: string; versionNumber: number; totalQuestions: number; maxMarks: number; publishedAt: string; attemptCount: number }[];
  sections: Section[];
}

type Tab = 'overview' | 'basic' | 'rules' | 'results-config' | 'structure' | 'results' | 'announce';

export default function ExamEditor() {
  const { id = '' } = useParams();
  const { can } = useAuth();
  const [tab, setTab] = useState<Tab>('overview');
  const q = useQuery({ queryKey: ['admin-exam', id], queryFn: async () => (await api.get<ExamDetail>(`/admin/exams/${id}`)).data });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const e = q.data!;
  const editable = can('exam.update') && e.status !== 'ARCHIVED';
  return (
    <div className="space-y-4">
      <PageHeader
        back={<Link to="/admin/exams" className="text-sm text-brand-700 hover:underline">← Exams</Link>}
        title={e.name}
        subtitle={<span className="flex flex-wrap items-center gap-2">{e.code} · {e.category.name} <StatusBadge status={e.status} />{e.currentVersionId && <Badge>v{e.versions[0]?.versionNumber}</Badge>}{e.hasUnpublishedChanges && <Badge tone="amber">Unpublished changes</Badge>}</span>}
        actions={
          <>
            <Button to={`/admin/exams/${id}/preview`} variant="secondary" icon={<Eye className="h-4 w-4" />}>Preview</Button>
            {e.currentVersionId && <Button href={`/exams/${e.slug}`} variant="ghost" target="_blank" rel="noreferrer">Public page ↗</Button>}
          </>
        }
      />
      <Tabs
        active={tab}
        onChange={setTab}
        tabs={[
          { key: 'overview', label: 'Overview & publishing' },
          { key: 'basic', label: 'Basic info' },
          { key: 'rules', label: 'Rules & security' },
          { key: 'results-config', label: 'Results & certificate' },
          { key: 'structure', label: `Sections & questions (${e.totals.questions})` },
          { key: 'results', label: 'Results', hidden: !can('result.read') || !e.currentVersionId },
          { key: 'announce', label: 'Announce', hidden: !can('notification.manage') || !e.currentVersionId },
        ]}
      />
      {tab === 'overview' && <Overview e={e} />}
      {tab === 'basic' && <BasicForm e={e} editable={editable} />}
      {tab === 'rules' && <SettingsForm e={e} editable={editable} part="rules" />}
      {tab === 'results-config' && <SettingsForm e={e} editable={editable} part="results" />}
      {tab === 'structure' && <Structure e={e} editable={editable} />}
      {tab === 'results' && <ResultsTab e={e} />}
      {tab === 'announce' && <Announce e={e} />}
    </div>
  );
}

function Overview({ e }: { e: ExamDetail }) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const nav = useNavigate();
  const [dialog, setDialog] = useState<null | 'reject' | 'close' | 'reopen' | 'delete' | 'unpublish'>(null);
  const [forceSubmit, setForceSubmit] = useState(false);
  const [reopenEnd, setReopenEnd] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const run = async (path: string, body?: unknown, msg?: string) => {
    try {
      setErrors([]);
      const r = await api.post<ExamDetail & { forcedAttempts?: number }>(`/admin/exams/${e.id}/${path}`, body);
      qc.setQueryData(['admin-exam', e.id], r.data);
      qc.invalidateQueries({ queryKey: ['admin-exams'] });
      toast.success(msg ?? 'Done');
      setDialog(null);
    } catch (err) {
      if (err instanceof ApiError && err.detailMessages.length) setErrors(err.detailMessages);
      toast.error(errorMessage(err));
    }
  };
  const st = e.status;
  const attempts = Object.values(e.attemptStats).reduce((a, b) => a + b, 0);
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        {e.reviewComment && <Alert tone="amber" title="Reviewer comment">{e.reviewComment}</Alert>}
        {errors.length > 0 && (
          <Alert tone="red" title="Cannot continue">
            <ul className="list-disc pl-5">{errors.map((m) => <li key={m}>{m}</li>)}</ul>
          </Alert>
        )}
        <Card title="Publish checklist">
          {e.validation.length === 0 ? (
            <p className="flex items-center gap-2 text-sm text-emerald-700"><CheckCircle2 className="h-5 w-5" /> All publish validations pass ({e.totals.questions} questions, {fmtNum(e.totals.maxMarks)} marks).</p>
          ) : (
            <ul className="space-y-1 text-sm">{e.validation.map((m) => <li key={m} className="flex items-start gap-2 text-red-700"><XCircle className="mt-0.5 h-4 w-4 shrink-0" /> {m}</li>)}</ul>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            {st === 'DRAFT' && can('exam.submit_review') && <Button onClick={() => run('submit-review', undefined, 'Submitted for review')}>Submit for review</Button>}
            {['DRAFT', 'IN_REVIEW'].includes(st) && can('exam.publish') && <Button variant="success" onClick={() => run('publish', undefined, 'Exam published')}>{st === 'IN_REVIEW' ? 'Approve & publish' : 'Publish'}</Button>}
            {st === 'IN_REVIEW' && can('exam.publish') && <Button variant="secondary" onClick={() => setDialog('reject')}>Reject</Button>}
            {['PUBLISHED', 'ACTIVE', 'CLOSED'].includes(st) && can('exam.publish') && (
              <Button variant={e.hasUnpublishedChanges ? 'success' : 'secondary'} onClick={() => run('publish', undefined, 'New version published')}>Re-publish (new version)</Button>
            )}
            {['PUBLISHED', 'ACTIVE'].includes(st) && can('exam.publish') && attempts === 0 && <Button variant="secondary" onClick={() => setDialog('unpublish')}>Unpublish</Button>}
            {['PUBLISHED', 'ACTIVE'].includes(st) && can('exam.close') && <Button variant="danger" onClick={() => setDialog('close')}>Close exam</Button>}
            {st === 'CLOSED' && can('exam.publish') && <Button onClick={() => setDialog('reopen')}>Reopen</Button>}
            {st === 'CLOSED' && can('exam.archive') && <Button variant="secondary" onClick={() => run('archive', undefined, 'Exam archived')}>Archive</Button>}
            {st === 'ARCHIVED' && can('exam.archive') && <Button variant="secondary" onClick={() => run('unarchive', undefined, 'Exam unarchived')}>Unarchive</Button>}
            {st === 'DRAFT' && !e.currentVersionId && can('exam.delete') && <Button variant="ghost" className="text-red-600" onClick={() => setDialog('delete')}>Delete draft</Button>}
          </div>
          <p className="mt-3 text-xs text-slate-500">
            Lifecycle: Draft → Review → Published (upcoming) → Active (open) → Closed → Archived. Re-publishing creates a new immutable version for new attempts; existing attempts keep their version.
          </p>
        </Card>
        <Card title="Versions" padded={false}>
          <DataTable
            rows={e.versions}
            empty="Not published yet."
            columns={[
              { key: 'v', header: 'Version', render: (v) => <span className="font-medium">v{v.versionNumber}{v.id === e.currentVersionId && <Badge tone="green" className="ml-2">Current</Badge>}</span> },
              { key: 'q', header: 'Questions', render: (v) => v.totalQuestions },
              { key: 'm', header: 'Max marks', render: (v) => fmtNum(v.maxMarks) },
              { key: 'a', header: 'Attempts', render: (v) => v.attemptCount },
              { key: 'p', header: 'Published', render: (v) => fmtDateTime(v.publishedAt) },
            ]}
          />
        </Card>
      </div>
      <Card title="Summary">
        <dl className="space-y-2 text-sm">
          {[
            ['Status', <StatusBadge status={e.status} />],
            ['Questions / marks', `${e.totals.questions} / ${fmtNum(e.totals.maxMarks)}`],
            ['Duration', `${e.durationMinutes} min`],
            ['Window', `${e.startAt ? fmtDateTime(e.startAt) : 'Immediately'} → ${e.endAt ? fmtDateTime(e.endAt) : 'No end'}`],
            ['Attempts', Object.entries(e.attemptStats).map(([k, v]) => `${titleCase(k)}: ${v}`).join(', ') || 'None'],
            ['Results', titleCase(e.settings.resultVisibility)],
          ].map(([k, v], i) => (
            <div key={i} className="flex justify-between gap-2"><dt className="text-slate-500">{k}</dt><dd className="text-right font-medium">{v}</dd></div>
          ))}
        </dl>
        {can('attempt.read') && <Link to={`/admin/attempts?examId=${e.id}`} className="mt-4 block text-sm text-brand-700 hover:underline">View attempts →</Link>}
      </Card>
      <ConfirmDialog open={dialog === 'reject'} onClose={() => setDialog(null)} onConfirm={(r) => run('reject', { comment: r }, 'Returned to draft')} title="Reject exam" requireReason="Comment for the author" confirmLabel="Reject" />
      <ConfirmDialog open={dialog === 'unpublish'} onClose={() => setDialog(null)} onConfirm={() => run('unpublish', undefined, 'Exam unpublished')} title="Unpublish exam?" message="The exam returns to draft and disappears from the catalog." />
      <ConfirmDialog open={dialog === 'delete'} onClose={() => setDialog(null)} onConfirm={async () => { try { await api.delete(`/admin/exams/${e.id}`); toast.success('Draft deleted'); nav('/admin/exams'); } catch (er) { toast.error(errorMessage(er)); } }} title="Delete this draft?" tone="danger" confirmLabel="Delete" />
      <ConfirmDialog open={dialog === 'close'} onClose={() => setDialog(null)} onConfirm={() => run('close', { forceSubmit }, 'Exam closed')} title="Close exam?" tone="danger" confirmLabel="Close exam" message="No new attempts can start. In-progress attempts continue until their own deadline unless you force-submit them.">
        <div className="mt-3"><Checkbox label={`Force-submit all in-progress attempts now (${e.attemptStats.IN_PROGRESS ?? 0})`} checked={forceSubmit} onChange={setForceSubmit} /></div>
      </ConfirmDialog>
      <ConfirmDialog open={dialog === 'reopen'} onClose={() => setDialog(null)} onConfirm={() => run('reopen', { endAt: reopenEnd ? fromLocalInput(reopenEnd) : null }, 'Exam reopened')} title="Reopen exam" message="Set a new end date or leave empty for no end date.">
        <Field label="New end date" className="mt-3"><Input type="datetime-local" value={reopenEnd} onChange={(ev) => setReopenEnd(ev.target.value)} /></Field>
      </ConfirmDialog>
    </div>
  );
}

function useSaveExam(id: string) {
  const qc = useQueryClient();
  return async (body: Record<string, unknown>) => {
    const r = await api.patch<ExamDetail>(`/admin/exams/${id}`, body);
    qc.setQueryData(['admin-exam', id], r.data);
    qc.invalidateQueries({ queryKey: ['admin-exams'] });
    toast.success(r.data.hasUnpublishedChanges ? 'Saved. Re-publish to apply changes to new attempts.' : 'Saved');
  };
}

function BasicForm({ e, editable }: { e: ExamDetail; editable: boolean }) {
  const cats = useCategoryOptions();
  const save = useSaveExam(e.id);
  const [v, setV] = useState({
    name: e.name, code: e.code, description: e.description ?? '', categoryId: e.categoryId, examType: e.examType, language: e.language, difficulty: e.difficulty,
    isFree: e.isFree, price: String(e.price), durationMinutes: String(e.durationMinutes), maxAttempts: e.maxAttempts === null ? '' : String(e.maxAttempts),
    startAt: toLocalInput(e.startAt), endAt: toLocalInput(e.endAt), instructions: e.instructions ?? '', isFeatured: e.isFeatured, isListed: e.isListed, tags: e.tags.join(', '),
  });
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v, val: unknown) => setV((s) => ({ ...s, [k]: val }));
  const submit = async () => {
    setBusy(true);
    setErrs({});
    try {
      await save({
        ...v,
        price: Number(v.price) || 0,
        durationMinutes: Number(v.durationMinutes),
        maxAttempts: v.maxAttempts === '' ? null : Number(v.maxAttempts),
        startAt: fromLocalInput(v.startAt),
        endAt: fromLocalInput(v.endAt),
        tags: v.tags.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean),
      });
    } catch (err) {
      if (err instanceof ApiError) setErrs(err.fieldErrors);
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <fieldset disabled={!editable} className="grid gap-4 md:grid-cols-2">
        <Field label="Exam name" error={errs.name} required><Input value={v.name} onChange={(x) => set('name', x.target.value)} /></Field>
        <Field label="Exam code" error={errs.code} hint={e.currentVersionId ? 'Locked after first publish' : undefined} required><Input value={v.code} disabled={!!e.currentVersionId} onChange={(x) => set('code', x.target.value.toUpperCase())} /></Field>
        <Field label="Category" error={errs.categoryId} required>
          <Select value={v.categoryId} onChange={(x) => set('categoryId', x.target.value)}>{cats.data?.flat.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</Select>
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Type"><Select value={v.examType} onChange={(x) => set('examType', x.target.value)}>{['MOCK_TEST', 'PRACTICE_TEST', 'PREVIOUS_YEAR', 'SECTIONAL_TEST', 'QUIZ'].map((t) => <option key={t} value={t}>{titleCase(t)}</option>)}</Select></Field>
          <Field label="Difficulty"><Select value={v.difficulty} onChange={(x) => set('difficulty', x.target.value)}>{['EASY', 'MEDIUM', 'HARD', 'MIXED'].map((t) => <option key={t} value={t}>{titleCase(t)}</option>)}</Select></Field>
          <Field label="Language"><Input value={v.language} onChange={(x) => set('language', x.target.value)} maxLength={10} /></Field>
        </div>
        <Field label="Description (Markdown)" error={errs.description} className="md:col-span-2"><Textarea rows={3} value={v.description} onChange={(x) => set('description', x.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Duration (minutes)" error={errs.durationMinutes} required><Input type="number" min={1} max={600} value={v.durationMinutes} onChange={(x) => set('durationMinutes', x.target.value)} /></Field>
          <Field label="Maximum attempts" hint="Empty = unlimited" error={errs.maxAttempts}><Input type="number" min={1} max={100} value={v.maxAttempts} onChange={(x) => set('maxAttempts', x.target.value)} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Start date/time" hint="Empty = opens on publish" error={errs.startAt}><Input type="datetime-local" value={v.startAt} onChange={(x) => set('startAt', x.target.value)} /></Field>
          <Field label="End date/time" hint="Empty = no end" error={errs.endAt}><Input type="datetime-local" value={v.endAt} onChange={(x) => set('endAt', x.target.value)} /></Field>
        </div>
        <div className="space-y-3 rounded-lg border border-slate-200 p-3">
          <Toggle label="Free exam" checked={v.isFree} onChange={(x) => set('isFree', x)} />
          {!v.isFree && <Field label={`Price (${e.currency})`} error={errs.price} hint="Paid exams require the commerce module."><Input type="number" min={0} step="0.01" value={v.price} onChange={(x) => set('price', x.target.value)} /></Field>}
        </div>
        <div className="space-y-3 rounded-lg border border-slate-200 p-3">
          <Toggle label="Featured on home page" checked={v.isFeatured} onChange={(x) => set('isFeatured', x)} />
          <Toggle label="Listed in public catalog" checked={v.isListed} onChange={(x) => set('isListed', x)} />
          <Field label="Tags (comma separated)"><Input value={v.tags} onChange={(x) => set('tags', x.target.value)} /></Field>
        </div>
        <Field label="Exam instructions (Markdown)" error={errs.instructions} className="md:col-span-2"><Textarea rows={8} value={v.instructions} onChange={(x) => set('instructions', x.target.value)} /></Field>
      </fieldset>
      {editable && <Button className="mt-4" loading={busy} onClick={submit}>Save basic info</Button>}
    </Card>
  );
}

function SettingsForm({ e, editable, part }: { e: ExamDetail; editable: boolean; part: 'rules' | 'results' }) {
  const save = useSaveExam(e.id);
  const [s, setS] = useState<ExamSettings>(e.settings);
  const [warnings, setWarnings] = useState(e.settings.timerWarnings.join(', '));
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const templates = useQuery({ queryKey: ['cert-templates'], queryFn: async () => (await api.get<{ id: string; name: string; isDefault: boolean }[]>('/admin/certificate-templates')).data, enabled: part === 'results' });
  useEffect(() => setS(e.settings), [e.settings]);
  const set = <K extends keyof ExamSettings>(k: K, v: ExamSettings[K]) => setS((x) => ({ ...x, [k]: v }));
  const submit = async () => {
    setBusy(true);
    setErrs({});
    try {
      await save({ settings: { ...s, timerWarnings: warnings.split(',').map((w) => Number(w.trim())).filter((n) => n > 0) } });
    } catch (err) {
      if (err instanceof ApiError) setErrs(Object.fromEntries(Object.entries(err.fieldErrors).map(([k, v]) => [k.replace(/^settings\./, ''), v])));
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4">
      {part === 'rules' && e.currentVersionId && <Alert tone="blue">Marking, timer, randomization and security changes apply to new attempts after you re-publish.</Alert>}
      {part === 'results' && <Alert tone="blue">Result visibility, explanations and result-selection rule are publication policies and apply immediately. Passing and certificate criteria apply after re-publishing.</Alert>}
      <fieldset disabled={!editable} className="grid gap-4 lg:grid-cols-2">
        {part === 'rules' ? (
          <>
            <Card title="Marking">
              <div className="space-y-3">
                <Toggle label="Negative marking enabled (master switch)" checked={s.negativeMarkingEnabled} onChange={(v) => set('negativeMarkingEnabled', v)} />
                <div className="grid grid-cols-3 gap-3">
                  <Field label="Default marks" error={errs.defaultMarks}><Input type="number" step="0.25" min={0} value={s.defaultMarks} onChange={(x) => set('defaultMarks', Number(x.target.value))} /></Field>
                  <Field label="Default negative" error={errs.defaultNegativeMarks}><Input type="number" step="0.25" min={0} value={s.defaultNegativeMarks} onChange={(x) => set('defaultNegativeMarks', Number(x.target.value))} /></Field>
                  <Field label="Unattempted" error={errs.unattemptedMarks}><Input type="number" step="0.25" value={s.unattemptedMarks} onChange={(x) => set('unattemptedMarks', Number(x.target.value))} /></Field>
                </div>
                <p className="text-xs text-slate-500">Precedence: question override in this exam › section default › question bank default › these exam defaults.</p>
                <Toggle label="Allow partial marking (questions that enable it)" checked={s.partialMarkingEnabled} onChange={(v) => set('partialMarkingEnabled', v)} />
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Score decimals"><Select value={s.scoreDecimals} onChange={(x) => set('scoreDecimals', Number(x.target.value))}>{[0, 1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}</Select></Field>
                  <Field label="Minimum total"><Select value={s.minScore} onChange={(x) => set('minScore', x.target.value as ExamSettings['minScore'])}><option value="ALLOW_NEGATIVE">Allow negative</option><option value="FLOOR_AT_ZERO">Floor at zero</option></Select></Field>
                </div>
                <Field label="Expected total questions" hint="Optional – publishing is blocked if the count differs" error={errs.expectedTotalQuestions}><Input type="number" min={1} value={s.expectedTotalQuestions ?? ''} onChange={(x) => set('expectedTotalQuestions', numOrNull(x.target.value))} /></Field>
              </div>
            </Card>
            <Card title="Timer & delivery">
              <div className="space-y-3">
                <Field label="Timer warnings (minutes before end)" hint="Comma separated, e.g. 10, 5" error={errs.timerWarnings}><Input value={warnings} onChange={(x) => setWarnings(x.target.value)} /></Field>
                <Field label="Background auto-save interval (seconds)" error={errs.autosaveIntervalSeconds}><Input type="number" min={10} max={120} value={s.autosaveIntervalSeconds} onChange={(x) => set('autosaveIntervalSeconds', Number(x.target.value))} /></Field>
                <Field label="When the exam end time arrives">
                  <Select value={s.endBehavior} onChange={(x) => set('endBehavior', x.target.value as ExamSettings['endBehavior'])}>
                    <option value="CUT_OFF_AT_END">Cut off attempts at the end time</option>
                    <option value="ALLOW_FULL_DURATION">Let started attempts use their full duration</option>
                  </Select>
                </Field>
                <Toggle label="Randomize question order (per section)" checked={s.randomizeQuestions} onChange={(v) => set('randomizeQuestions', v)} />
                <Toggle label="Randomize option order" checked={s.randomizeOptions} onChange={(v) => set('randomizeOptions', v)} />
                <Field label="Navigation"><Select value={s.navigationMode} disabled><option value="FREE">Free navigation across sections</option></Select></Field>
              </div>
            </Card>
            <Card title="Security (deterrents)">
              <div className="space-y-3">
                <Field label="Full-screen mode"><Select value={s.security.fullScreen} onChange={(x) => set('security', { ...s.security, fullScreen: x.target.value as 'OFF' | 'PROMPT' })}><option value="OFF">Off</option><option value="PROMPT">Require full screen (prompt & log exits)</option></Select></Field>
                <Toggle label="Detect and log tab switching" checked={s.security.detectTabSwitch} onChange={(v) => set('security', { ...s.security, detectTabSwitch: v })} />
                <Field label="Auto-submit after N tab switches" hint="Empty = never" error={errs['security.maxTabSwitches']}><Input type="number" min={1} value={s.security.maxTabSwitches ?? ''} onChange={(x) => set('security', { ...s.security, maxTabSwitches: numOrNull(x.target.value) })} /></Field>
                <Toggle label="Block copy, paste and right-click" checked={s.security.blockCopyPaste} onChange={(v) => set('security', { ...s.security, blockCopyPaste: v })} />
                <p className="text-xs text-slate-500">Browser-side controls deter but cannot fully prevent cheating; the server enforces timing, single active window and answer locking.</p>
              </div>
            </Card>
          </>
        ) : (
          <>
            <Card title="Passing & result">
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Passing criteria"><Select value={s.passingCriteria} onChange={(x) => set('passingCriteria', x.target.value as ExamSettings['passingCriteria'])}><option value="NONE">No pass/fail</option><option value="MARKS">Minimum marks</option><option value="PERCENTAGE">Minimum percentage</option></Select></Field>
                  {s.passingCriteria !== 'NONE' && <Field label={s.passingCriteria === 'MARKS' ? 'Passing marks' : 'Passing %'} error={errs.passingValue}><Input type="number" min={0} value={s.passingValue ?? ''} onChange={(x) => set('passingValue', numOrNull(x.target.value))} /></Field>}
                </div>
                <Field label="Result visibility">
                  <Select value={s.resultVisibility} onChange={(x) => set('resultVisibility', x.target.value as ExamSettings['resultVisibility'])}>
                    <option value="IMMEDIATE">Immediately after submission</option>
                    <option value="AFTER_EXAM_CLOSE">After the exam closes</option>
                    <option value="SCHEDULED">At a scheduled date/time</option>
                    <option value="MANUAL">When published manually</option>
                  </Select>
                </Field>
                {s.resultVisibility === 'SCHEDULED' && <Field label="Publish results at" error={errs.resultPublishAt}><Input type="datetime-local" value={toLocalInput(s.resultPublishAt)} onChange={(x) => set('resultPublishAt', fromLocalInput(x.target.value))} /></Field>}
                <Toggle label="Show correct answers in question review" checked={s.showAnswers} onChange={(v) => set('showAnswers', v)} />
                <Field label="Explanations visible">
                  <Select value={s.explanationVisibility} onChange={(x) => set('explanationVisibility', x.target.value as ExamSettings['explanationVisibility'])}>
                    <option value="WITH_RESULT">Together with the result</option>
                    <option value="AFTER_EXAM_CLOSE">After the exam closes</option>
                    <option value="AFTER_RESULT_PUBLISH">After results are officially published</option>
                    <option value="NEVER">Never</option>
                  </Select>
                </Field>
                <Field label="Considered result when multiple attempts">
                  <Select value={s.resultSelectionRule} onChange={(x) => set('resultSelectionRule', x.target.value as ExamSettings['resultSelectionRule'])}>
                    <option value="BEST">Best score</option><option value="LATEST">Latest attempt</option><option value="FIRST">First attempt</option><option value="ALL">All attempts (no single score)</option>
                  </Select>
                </Field>
              </div>
            </Card>
            <Card title="Certificate">
              <div className="space-y-3">
                <Toggle label="Issue certificates" checked={s.certificate.enabled} onChange={(v) => set('certificate', { ...s.certificate, enabled: v })} />
                {s.certificate.enabled && (
                  <>
                    <Field label="Eligibility" error={errs['certificate.criteria']}>
                      <Select value={s.certificate.criteria} onChange={(x) => set('certificate', { ...s.certificate, criteria: x.target.value as ExamSettings['certificate']['criteria'] })}>
                        <option value="PASS">Candidate passes</option><option value="MIN_PERCENTAGE">Minimum percentage</option><option value="COMPLETION">Completion (any submission)</option>
                      </Select>
                    </Field>
                    {s.certificate.criteria === 'MIN_PERCENTAGE' && <Field label="Minimum %" error={errs['certificate.minPercentage']}><Input type="number" min={0} max={100} value={s.certificate.minPercentage ?? ''} onChange={(x) => set('certificate', { ...s.certificate, minPercentage: numOrNull(x.target.value) })} /></Field>}
                    <Field label="Template">
                      <Select value={s.certificate.templateId ?? ''} onChange={(x) => set('certificate', { ...s.certificate, templateId: x.target.value || null })}>
                        <option value="">Default template</option>
                        {templates.data?.map((t) => <option key={t.id} value={t.id}>{t.name}{t.isDefault ? ' (default)' : ''}</option>)}
                      </Select>
                    </Field>
                  </>
                )}
              </div>
            </Card>
          </>
        )}
      </fieldset>
      {editable && <Button loading={busy} onClick={submit}>Save settings</Button>}
    </div>
  );
}

function Structure({ e, editable }: { e: ExamDetail; editable: boolean }) {
  const qc = useQueryClient();
  const subjects = useSubjects();
  const [secEdit, setSecEdit] = useState<Partial<Section> | null>(null);
  const [picker, setPicker] = useState<Section | null>(null);
  const [override, setOverride] = useState<SectionQ | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin-exam', e.id] });
  const act = async (fn: () => Promise<unknown>, msg?: string) => {
    try {
      await fn();
      refresh();
      if (msg) toast.success(msg);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const moveSection = (idx: number, dir: -1 | 1) => {
    const ids = e.sections.map((s) => s.id);
    const j = idx + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[idx], ids[j]] = [ids[j], ids[idx]];
    void act(() => api.put(`/admin/exams/${e.id}/sections/order`, { ids }));
  };
  const moveQ = (s: Section, idx: number, dir: -1 | 1) => {
    const ids = s.questions.map((q) => q.id);
    const j = idx + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[idx], ids[j]] = [ids[j], ids[idx]];
    void act(() => api.put(`/admin/sections/${s.id}/questions/order`, { ids }));
  };
  return (
    <div className="space-y-4">
      {e.currentVersionId && <Alert tone="blue">You are editing the working copy. Candidates see the published version until you re-publish.</Alert>}
      {editable && (
        <div className="flex flex-wrap gap-2">
          <Button icon={<Plus className="h-4 w-4" />} onClick={() => setSecEdit({})}>Add section</Button>
          <Button to={`/admin/imports?examId=${e.id}`} variant="secondary" icon={<Upload className="h-4 w-4" />}>Import questions from CSV</Button>
        </div>
      )}
      {e.sections.length === 0 && <Alert tone="amber">Add at least one section, then add questions from the question bank or import a CSV.</Alert>}
      {e.sections.map((s, si) => (
        <Card
          key={s.id}
          title={<span>{s.name} <span className="text-sm font-normal text-slate-500">· {s.subjectName ?? 'No subject'} · {s.questions.length} questions{s.defaultMarks !== null ? ` · +${s.defaultMarks}/−${s.defaultNegativeMarks ?? 0} default` : ''}</span></span>}
          actions={
            editable && (
              <>
                <Button size="sm" variant="ghost" aria-label="Move section up" onClick={() => moveSection(si, -1)} icon={<ArrowUp className="h-4 w-4" />} />
                <Button size="sm" variant="ghost" aria-label="Move section down" onClick={() => moveSection(si, 1)} icon={<ArrowDown className="h-4 w-4" />} />
                <Button size="sm" variant="secondary" onClick={() => setSecEdit(s)}>Edit</Button>
                <Button size="sm" onClick={() => setPicker(s)} icon={<Plus className="h-4 w-4" />}>Add questions</Button>
                <Button size="sm" variant="ghost" aria-label="Delete section" onClick={() => confirm(`Delete section "${s.name}" and remove its ${s.questions.length} question(s) from this exam?`) && act(() => api.delete(`/admin/sections/${s.id}`), 'Section deleted')} icon={<Trash2 className="h-4 w-4 text-red-600" />} />
              </>
            )
          }
          padded={false}
        >
          <DataTable
            rows={s.questions}
            empty="No questions in this section yet."
            columns={[
              { key: 'n', header: '#', render: (q) => s.questions.indexOf(q) + 1 },
              { key: 'q', header: 'Question', render: (q) => <div className="max-w-md"><Link to={`/admin/questions/${q.questionId}`} className="text-xs font-medium text-brand-700">{q.code}</Link> <span className="text-xs text-slate-400">v{q.version} · {q.typeLabel}</span><p className="line-clamp-2 text-sm">{q.text}</p>{q.newerThanPublished && <Badge tone="amber">Newer than published</Badge>}{q.status !== 'ACTIVE' && <Badge tone="red">{q.status}</Badge>}</div> },
              { key: 'm', header: 'Marks', render: (q) => <span title={q.marks === null ? 'Inherited' : 'Overridden'}>+{fmtNum(q.effectiveMarks)} / −{fmtNum(q.effectiveNegativeMarks)}{q.marks !== null || q.negativeMarks !== null ? <Badge className="ml-1" tone="blue">override</Badge> : null}</span> },
              {
                key: 'act',
                header: '',
                render: (q) =>
                  editable && (
                    <div className="flex gap-1">
                      <Button size="sm" variant="ghost" aria-label="Up" onClick={() => moveQ(s, s.questions.indexOf(q), -1)} icon={<ArrowUp className="h-3.5 w-3.5" />} />
                      <Button size="sm" variant="ghost" aria-label="Down" onClick={() => moveQ(s, s.questions.indexOf(q), 1)} icon={<ArrowDown className="h-3.5 w-3.5" />} />
                      <Button size="sm" variant="ghost" onClick={() => setOverride(q)}>Marks</Button>
                      <Button size="sm" variant="ghost" aria-label="Remove" onClick={() => act(() => api.delete(`/admin/exam-questions/${q.id}`), 'Removed from exam')} icon={<Trash2 className="h-3.5 w-3.5 text-red-600" />} />
                    </div>
                  ),
              },
            ]}
          />
        </Card>
      ))}
      {secEdit && <SectionModal examId={e.id} value={secEdit} subjects={subjects.data ?? []} onClose={() => setSecEdit(null)} onSaved={refresh} />}
      {picker && <QuestionPicker examId={e.id} section={picker} onClose={() => setPicker(null)} onAdded={refresh} />}
      {override && <OverrideModal q={override} sections={e.sections} onClose={() => setOverride(null)} onSaved={refresh} />}
    </div>
  );
}

function SectionModal({ examId, value, subjects, onClose, onSaved }: { examId: string; value: Partial<Section>; subjects: { id: string; name: string }[]; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState({
    name: value.name ?? '', description: value.description ?? '', instructions: value.instructions ?? '', subjectId: value.subjectId ?? '',
    defaultMarks: value.defaultMarks === null || value.defaultMarks === undefined ? '' : String(value.defaultMarks),
    defaultNegativeMarks: value.defaultNegativeMarks === null || value.defaultNegativeMarks === undefined ? '' : String(value.defaultNegativeMarks),
    randomizeQuestions: value.randomizeQuestions === null || value.randomizeQuestions === undefined ? '' : String(value.randomizeQuestions),
    randomizeOptions: value.randomizeOptions === null || value.randomizeOptions === undefined ? '' : String(value.randomizeOptions),
  });
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const tri = (x: string) => (x === '' ? null : x === 'true');
  const submit = async () => {
    setBusy(true);
    const body = { name: v.name, description: v.description || null, instructions: v.instructions || null, subjectId: v.subjectId || null, defaultMarks: numOrNull(v.defaultMarks), defaultNegativeMarks: numOrNull(v.defaultNegativeMarks), randomizeQuestions: tri(v.randomizeQuestions), randomizeOptions: tri(v.randomizeOptions) };
    try {
      if (value.id) await api.patch(`/admin/sections/${value.id}`, body);
      else await api.post(`/admin/exams/${examId}/sections`, body);
      toast.success('Section saved');
      onSaved();
      onClose();
    } catch (err) {
      if (err instanceof ApiError) setErrs(err.fieldErrors);
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const triSelect = (k: 'randomizeQuestions' | 'randomizeOptions', label: string) => (
    <Field label={label}><Select value={v[k]} onChange={(x) => setV({ ...v, [k]: x.target.value })}><option value="">Inherit from exam</option><option value="true">Yes</option><option value="false">No</option></Select></Field>
  );
  return (
    <Modal open onClose={onClose} title={value.id ? 'Edit section' : 'Add section'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={submit}>Save</Button></>}>
      <div className="space-y-3">
        <Field label="Section name" error={errs.name} required><Input value={v.name} onChange={(x) => setV({ ...v, name: x.target.value })} /></Field>
        <Field label="Subject"><Select value={v.subjectId} onChange={(x) => setV({ ...v, subjectId: x.target.value })}><option value="">None</option>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Default marks" hint="Empty = use question bank marks"><Input type="number" step="0.25" min={0} value={v.defaultMarks} onChange={(x) => setV({ ...v, defaultMarks: x.target.value })} /></Field>
          <Field label="Default negative marks"><Input type="number" step="0.25" min={0} value={v.defaultNegativeMarks} onChange={(x) => setV({ ...v, defaultNegativeMarks: x.target.value })} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">{triSelect('randomizeQuestions', 'Randomize questions')}{triSelect('randomizeOptions', 'Randomize options')}</div>
        <Field label="Description"><Textarea rows={2} value={v.description} onChange={(x) => setV({ ...v, description: x.target.value })} /></Field>
        <Field label="Section instructions"><Textarea rows={2} value={v.instructions} onChange={(x) => setV({ ...v, instructions: x.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function OverrideModal({ q, sections, onClose, onSaved }: { q: SectionQ; sections: Section[]; onClose: () => void; onSaved: () => void }) {
  const [marks, setMarks] = useState(q.marks === null ? '' : String(q.marks));
  const [neg, setNeg] = useState(q.negativeMarks === null ? '' : String(q.negativeMarks));
  const [sectionId, setSectionId] = useState(sections.find((s) => s.questions.some((x) => x.id === q.id))?.id ?? '');
  const save = useAction(() => api.patch(`/admin/exam-questions/${q.id}`, { marks: numOrNull(marks), negativeMarks: numOrNull(neg), sectionId }), { success: 'Saved', onSuccess: () => { onSaved(); onClose(); } });
  return (
    <Modal open onClose={onClose} title={`Marks for ${q.code}`} size="sm" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="space-y-3">
        <p className="text-sm text-slate-500">Leave empty to inherit (section default › bank default › exam default). Currently +{fmtNum(q.effectiveMarks)} / −{fmtNum(q.effectiveNegativeMarks)}.</p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Marks"><Input type="number" step="0.25" min={0} value={marks} onChange={(x) => setMarks(x.target.value)} /></Field>
          <Field label="Negative marks"><Input type="number" step="0.25" min={0} value={neg} onChange={(x) => setNeg(x.target.value)} /></Field>
        </div>
        <Field label="Section"><Select value={sectionId} onChange={(x) => setSectionId(x.target.value)}>{sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
      </div>
    </Modal>
  );
}

interface BankRow {
  id: string;
  code: string;
  type: string;
  typeLabel: string;
  difficulty: string;
  status: string;
  text: string;
  subject: { name: string } | null;
  defaultMarks: number;
}

function QuestionPicker({ examId, section, onClose, onAdded }: { examId: string; section: Section; onClose: () => void; onAdded: () => void }) {
  const list = useList<BankRow>('bank-picker', '/admin/questions', { excludeExamId: examId, status: 'ACTIVE', subjectId: section.subjectId ?? '', pageSize: '10' });
  const subjects = useSubjects();
  const [selected, setSelected] = useState<string[]>([]);
  const add = useAction(() => api.post<{ added: number; skippedAlreadyInExam: number }>(`/admin/sections/${section.id}/questions`, { questionIds: selected }), {
    success: (r) => `${r.data.added} question(s) added${r.data.skippedAlreadyInExam ? `, ${r.data.skippedAlreadyInExam} already in exam` : ''}`,
    onSuccess: () => { onAdded(); onClose(); },
  });
  return (
    <Modal open onClose={onClose} title={`Add questions to ${section.name}`} size="xl" footer={<><span className="mr-auto self-center text-sm text-slate-500">{selected.length} selected</span><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!selected.length} loading={add.isPending} onClick={() => add.mutate()}>Add selected</Button></>}>
      <div className="mb-3 flex flex-wrap gap-2">
        <Input placeholder="Search text or code" className="max-w-xs" onKeyDown={(x) => x.key === 'Enter' && list.set('q', (x.target as HTMLInputElement).value)} />
        <Select value={list.params.subjectId ?? ''} onChange={(x) => list.set('subjectId', x.target.value)} className="w-auto"><option value="">All subjects</option>{subjects.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
        <Select value={list.params.type ?? ''} onChange={(x) => list.set('type', x.target.value)} className="w-auto"><option value="">All types</option>{['SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'TRUE_FALSE', 'NUMERICAL', 'FILL_BLANK', 'MATCH_FOLLOWING', 'ASSERTION_REASON', 'COMPREHENSION', 'IMAGE_BASED', 'AUDIO_VIDEO'].map((t) => <option key={t} value={t}>{titleCase(t)}</option>)}</Select>
        <Select value={list.params.difficulty ?? ''} onChange={(x) => list.set('difficulty', x.target.value)} className="w-auto"><option value="">Any difficulty</option><option value="EASY">Easy</option><option value="MEDIUM">Medium</option><option value="HARD">Hard</option></Select>
      </div>
      <DataTable
        loading={list.isLoading}
        rows={list.rows}
        empty="No active questions available (questions already in this exam are hidden)."
        columns={[
          { key: 'sel', header: <input type="checkbox" aria-label="Select page" checked={!!list.rows?.length && list.rows.every((r) => selected.includes(r.id))} onChange={(x) => setSelected(x.target.checked ? [...new Set([...selected, ...(list.rows ?? []).map((r) => r.id)])] : selected.filter((s) => !(list.rows ?? []).some((r) => r.id === s)))} />, render: (r) => <input type="checkbox" aria-label={`Select ${r.code}`} checked={selected.includes(r.id)} onChange={(x) => setSelected(x.target.checked ? [...selected, r.id] : selected.filter((s) => s !== r.id))} /> },
          { key: 'code', header: 'Code', render: (r) => <span className="text-xs font-medium">{r.code}</span> },
          { key: 'text', header: 'Question', render: (r) => <span className="line-clamp-2">{r.text}</span> },
          { key: 'type', header: 'Type', render: (r) => <span className="text-xs">{r.typeLabel}</span> },
          { key: 'sub', header: 'Subject', render: (r) => <span className="text-xs">{r.subject?.name ?? '—'}</span> },
          { key: 'd', header: 'Difficulty', render: (r) => titleCase(r.difficulty) },
        ]}
      />
      <Pagination meta={list.meta} onPage={(p) => list.set('page', String(p))} />
    </Modal>
  );
}

interface ResultRow {
  attemptId: string;
  candidate: string;
  email: string;
  attemptNumber: number;
  version: number;
  status: string;
  obtainedMarks: number;
  maxMarks: number;
  percentage: number;
  correct: number;
  incorrect: number;
  unattempted: number;
  passed: boolean | null;
  submittedAt: string;
  submitType: string;
  revision: number;
}

function ResultsTab({ e }: { e: ExamDetail }) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const list = useList<ResultRow>('exam-results', `/admin/exams/${e.id}/results`);
  const [versionId, setVersionId] = useState(e.currentVersionId ?? '');
  const summary = list.summary as undefined | { evaluated: number; averageMarks: number | null; averagePercentage: number | null; highest: number | null; lowest: number | null; passCount: number; failedEvaluations: number; visibility: { visible: boolean; reason: string | null }; resultsPublishedAt: string | null; mode: string };
  const pub = useAction((on: boolean) => api.post(`/admin/exams/${e.id}/results/${on ? 'publish' : 'unpublish'}`), { success: 'Result publication updated', invalidate: ['exam-results', 'admin-exam'] });
  return (
    <div className="space-y-4">
      {summary && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {[
            ['Evaluated', summary.evaluated],
            ['Average', summary.averageMarks === null ? '—' : `${fmtNum(summary.averageMarks)} (${fmtNum(summary.averagePercentage)}%)`],
            ['Highest', summary.highest ?? '—'],
            ['Lowest', summary.lowest ?? '—'],
            ['Passed', summary.passCount],
          ].map(([k, v]) => (
            <div key={k as string} className="rounded-lg border border-slate-200 bg-white p-3"><p className="text-xs text-slate-500">{k}</p><p className="text-lg font-semibold">{v}</p></div>
          ))}
        </div>
      )}
      {summary && (
        <Card title="Result publication">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span>Mode: <strong>{titleCase(summary.mode)}</strong></span>
            <span>Currently {summary.visibility.visible ? <Badge tone="green">visible to candidates</Badge> : <Badge tone="amber">hidden</Badge>}</span>
            {summary.resultsPublishedAt && <span className="text-slate-500">Published {fmtDateTime(summary.resultsPublishedAt)}</span>}
            {can('result.publish') && (summary.resultsPublishedAt ? <Button size="sm" variant="secondary" onClick={() => pub.mutate(false)}>Unpublish results</Button> : <Button size="sm" onClick={() => pub.mutate(true)}>Publish results now</Button>)}
            {can('report.export') && <Button size="sm" variant="ghost" icon={<Download className="h-4 w-4" />} onClick={() => download(`/admin/exams/${e.id}/results?format=csv`)}>Export CSV</Button>}
          </div>
          {summary.mode !== 'MANUAL' && <p className="mt-2 text-xs text-slate-500">Publishing manually also unlocks explanations configured as “after results are officially published”.</p>}
        </Card>
      )}
      <DataTable
        loading={list.isLoading}
        rows={list.rows}
        rowKey={(r) => r.attemptId}
        empty="No submitted attempts yet."
        columns={[
          { key: 'c', header: 'Candidate', render: (r) => <Link to={`/admin/attempts/${r.attemptId}`} className="hover:text-brand-700"><p className="font-medium">{r.candidate}</p><p className="text-xs text-slate-500">{r.email}</p></Link> },
          { key: 'a', header: 'Attempt', render: (r) => `#${r.attemptNumber} · v${r.version}` },
          { key: 's', header: 'Score', render: (r) => <><strong>{fmtNum(r.obtainedMarks)}</strong>/{fmtNum(r.maxMarks)} <span className="text-xs text-slate-500">({fmtNum(r.percentage)}%)</span>{r.revision > 1 && <Badge tone="amber" className="ml-1">rev {r.revision}</Badge>}</> },
          { key: 'cw', header: 'C / W / U', render: (r) => `${r.correct} / ${r.incorrect} / ${r.unattempted}` },
          { key: 'p', header: 'Result', render: (r) => (r.passed === null ? '—' : r.passed ? <Badge tone="green">Pass</Badge> : <Badge tone="red">Fail</Badge>) },
          { key: 'at', header: 'Submitted', render: (r) => <span className="text-xs">{fmtDateTime(r.submittedAt)}<br />{titleCase(r.submitType ?? '')}</span> },
        ]}
      />
      <Pagination meta={list.meta} onPage={(p) => list.set('page', String(p))} />
      {can('result.read') && (
        <Card title="Answer-key corrections & re-evaluation">
          <div className="mb-3 flex items-center gap-2">
            <span className="text-sm">Version</span>
            <Select value={versionId} onChange={(x) => setVersionId(x.target.value)} className="w-auto">{e.versions.map((v) => <option key={v.id} value={v.id}>v{v.versionNumber} ({v.attemptCount} attempts)</option>)}</Select>
          </div>
          {versionId && <Corrections versionId={versionId} onChanged={() => qc.invalidateQueries({ queryKey: ['exam-results'] })} />}
        </Card>
      )}
    </div>
  );
}

interface CorrectionData {
  versionNumber: number;
  questions: { number: number; questionVersionId: string; code: string; type: string; text: string; options: { key: string; text: string }[] | null; answerKey: { correct?: string[] }; correction: { action: string; correctedAnswer: { correct?: string[] } | null; reason: string } | null }[];
}

function Corrections({ versionId, onChanged }: { versionId: string; onChanged: () => void }) {
  const { can } = useAuth();
  const q = useQuery({ queryKey: ['corrections', versionId], queryFn: async () => (await api.get<CorrectionData>(`/admin/exam-versions/${versionId}/corrections`)).data });
  const [edit, setEdit] = useState<CorrectionData['questions'][number] | null>(null);
  const [reeval, setReeval] = useState(false);
  const run = useAction((reason: string) => api.post<{ reevaluated: number; failed: string[] }>(`/admin/exam-versions/${versionId}/reevaluate`, { reason }), { success: (r) => `${r.data.reevaluated} attempt(s) re-evaluated`, onSuccess: () => { setReeval(false); onChanged(); } });
  if (q.isLoading) return <Spinner />;
  const corrected = q.data?.questions.filter((x) => x.correction) ?? [];
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">Correct a wrong answer key, award bonus marks to everyone, or drop a question. Candidates&apos; responses are never changed; previous results are kept as revisions.</p>
      {corrected.length > 0 && <Alert tone="amber">{corrected.length} correction(s) defined. Run re-evaluation to apply them.</Alert>}
      <div className="max-h-96 overflow-y-auto rounded-lg border border-slate-200">
        <table className="min-w-full text-sm">
          <tbody className="divide-y divide-slate-100">
            {q.data?.questions.map((x) => (
              <tr key={x.questionVersionId}>
                <td className="px-3 py-2 text-xs text-slate-500">Q{x.number}<br />{x.code}</td>
                <td className="px-3 py-2"><p className="line-clamp-2">{x.text}</p>{x.correction && <Badge tone="amber">{titleCase(x.correction.action)}: {x.correction.reason}</Badge>}</td>
                <td className="px-3 py-2 text-xs">{x.answerKey.correct ? `Key: ${x.answerKey.correct.join(', ')}` : ''}</td>
                <td className="px-3 py-2">{can('result.modify') && <Button size="sm" variant="ghost" onClick={() => setEdit(x)}>Correct</Button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {can('result.modify') && <Button onClick={() => setReeval(true)}>Re-evaluate all submitted attempts</Button>}
      {edit && <CorrectionModal versionId={versionId} q={edit} onClose={() => setEdit(null)} onSaved={() => q.refetch()} />}
      <ConfirmDialog open={reeval} onClose={() => setReeval(false)} onConfirm={(r) => run.mutate(r)} title="Re-evaluate attempts" message="Scores and certificates of all submitted attempts in this version are recalculated. The previous result is stored as a revision." requireReason="Reason (audited)" loading={run.isPending} />
    </div>
  );
}

function CorrectionModal({ versionId, q, onClose, onSaved }: { versionId: string; q: CorrectionData['questions'][number]; onClose: () => void; onSaved: () => void }) {
  const [action, setAction] = useState(q.correction?.action ?? (q.options ? 'CORRECT_ANSWER' : 'BONUS'));
  const [correct, setCorrect] = useState<string[]>(q.correction?.correctedAnswer?.correct ?? q.answerKey.correct ?? []);
  const [reason, setReason] = useState(q.correction?.reason ?? '');
  const save = useAction(() => api.post(`/admin/exam-versions/${versionId}/corrections`, { questionVersionId: q.questionVersionId, action, reason, ...(action === 'CORRECT_ANSWER' ? { correctedAnswer: { correct } } : {}) }), { success: 'Correction saved', onSuccess: () => { onSaved(); onClose(); } });
  return (
    <Modal open onClose={onClose} title={`Correct Q${q.number} (${q.code})`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={reason.trim().length < 3} onClick={() => save.mutate()}>Save correction</Button></>}>
      <div className="space-y-3">
        <p className="text-sm">{q.text}</p>
        <Field label="Action">
          <Select value={action} onChange={(x) => setAction(x.target.value)}>
            {q.options && <option value="CORRECT_ANSWER">Change correct answer</option>}
            <option value="BONUS">Bonus – full marks to everyone</option>
            <option value="DROP">Drop – exclude from scoring</option>
            {q.correction && <option value="REMOVE">Remove existing correction</option>}
          </Select>
        </Field>
        {action === 'CORRECT_ANSWER' && q.options && (
          <div className="space-y-1">{q.options.map((o) => <Checkbox key={o.key} label={`${o.key}. ${o.text}`} checked={correct.includes(o.key)} onChange={(v) => setCorrect(v ? [...correct, o.key] : correct.filter((c) => c !== o.key))} />)}</div>
        )}
        <Field label="Reason (audited)" required><Textarea value={reason} onChange={(x) => setReason(x.target.value)} /></Field>
      </div>
    </Modal>
  );
}

function Announce({ e }: { e: ExamDetail }) {
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [audience, setAudience] = useState('ALL');
  const send = useAction(() => api.post<{ recipients: number }>(`/admin/exams/${e.id}/announce`, { subject, message, audience }), { success: (r) => `Announcement queued for ${r.data.recipients} candidate(s)`, onSuccess: () => { setSubject(''); setMessage(''); } });
  return (
    <Card title="Send an exam announcement">
      <div className="max-w-2xl space-y-3">
        <Field label="Audience"><Select value={audience} onChange={(x) => setAudience(x.target.value)}><option value="ALL">Everyone who attempted or purchased</option><option value="ATTEMPTED">Candidates who attempted</option><option value="ENTITLED">Candidates who purchased</option></Select></Field>
        <Field label="Subject" required><Input value={subject} onChange={(x) => setSubject(x.target.value)} maxLength={150} /></Field>
        <Field label="Message" required><Textarea rows={6} value={message} onChange={(x) => setMessage(x.target.value)} maxLength={5000} /></Field>
        <Button loading={send.isPending} disabled={subject.length < 3 || message.length < 5} onClick={() => send.mutate()}>Send announcement</Button>
      </div>
    </Card>
  );
}
