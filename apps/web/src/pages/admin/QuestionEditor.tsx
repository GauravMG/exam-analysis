import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Copy, ImagePlus, Plus, Trash2, X } from 'lucide-react';
import { api, ApiError, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDateTime } from '@/lib/format';
import { Alert, Badge, Button, Card, Checkbox, ConfirmDialog, ErrorState, Field, Input, Modal, PageHeader, Select, Spinner, StatusBadge, Tabs, Textarea, Toggle } from '@/components/ui';
import { Markdown } from '@/components/Markdown';
import { QuestionView, type AnswerKey } from '@/pages/exam/QuestionView';
import type { CandidateQuestion, MediaRef, QType } from '@/pages/exam/types';
import { LETTERS } from '@/pages/exam/types';
import { useCategoryOptions, useSubjects } from './Catalog';
import { TYPE_OPTIONS } from './Questions';
import { MediaPicker } from './Media';

const CHOICE: QType[] = ['SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'TRUE_FALSE', 'ASSERTION_REASON', 'COMPREHENSION', 'IMAGE_BASED', 'AUDIO_VIDEO'];
const AR_DEFAULTS = ['Both A and R are true and R is the correct explanation of A', 'Both A and R are true but R is not the correct explanation of A', 'A is true but R is false', 'A is false but R is true'];

interface Form {
  type: QType;
  code: string;
  subjectId: string;
  categoryId: string;
  difficulty: string;
  status: string;
  tags: string;
  defaultMarks: string;
  defaultNegativeMarks: string;
  partialMarking: boolean;
  lockOptionOrder: boolean;
  text: string;
  media: MediaRef[];
  explanation: string;
  solution: string;
  reference: string;
  videoExplanationUrl: string;
  options: { text: string; mediaId: string | null }[];
  correct: string[];
  selectionMode: 'SINGLE' | 'MULTIPLE';
  reason: string;
  passageId: string;
  answerMin: string;
  answerMax: string;
  blanks: string[];
  caseSensitive: boolean;
  pairs: { left: string; right: string }[];
}

const empty = (type: QType = 'SINGLE_CHOICE'): Form => ({
  type, code: '', subjectId: '', categoryId: '', difficulty: 'MEDIUM', status: 'ACTIVE', tags: '', defaultMarks: '1', defaultNegativeMarks: '0', partialMarking: false, lockOptionOrder: false,
  text: '', media: [], explanation: '', solution: '', reference: '', videoExplanationUrl: '',
  options: type === 'ASSERTION_REASON' ? AR_DEFAULTS.map((t) => ({ text: t, mediaId: null })) : [{ text: '', mediaId: null }, { text: '', mediaId: null }, { text: '', mediaId: null }, { text: '', mediaId: null }],
  correct: [], selectionMode: 'SINGLE', reason: '', passageId: '', answerMin: '', answerMax: '', blanks: [''], caseSensitive: false, pairs: [{ left: '', right: '' }, { left: '', right: '' }, { left: '', right: '' }],
});

interface Detail {
  id: string;
  code: string;
  type: QType;
  typeLabel: string;
  subjectId: string | null;
  categoryId: string | null;
  difficulty: string;
  status: string;
  passageId: string | null;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  currentVersionId: string;
  currentVersion: { id: string; versionNumber: number; content: Record<string, unknown>; defaultMarks: string | number; defaultNegativeMarks: string | number; partialMarking: boolean; lockOptionOrder: boolean; isLocked: boolean };
  versions: { id: string; versionNumber: number; content: { text: string }; defaultMarks: number; defaultNegativeMarks: number; isLocked: boolean; createdAt: string; answerKey: AnswerKey }[];
  usage: { exams: { examId: string; examName: string; examCode: string; status: string; section: string }[]; attemptCount: number; lockedVersions: number };
}

function fromDetail(d: Detail): Form {
  const c = d.currentVersion.content as Record<string, never>;
  const base = empty(d.type);
  const options = (c.options as { text: string; mediaId: string | null }[] | undefined) ?? [];
  const answer = c.answer as { min: number; max: number } | undefined;
  return {
    ...base,
    code: d.code,
    subjectId: d.subjectId ?? '',
    categoryId: d.categoryId ?? '',
    difficulty: d.difficulty === 'MIXED' ? 'MEDIUM' : d.difficulty,
    status: d.status === 'RETIRED' ? 'ACTIVE' : d.status,
    tags: d.tags.join(', '),
    defaultMarks: String(Number(d.currentVersion.defaultMarks)),
    defaultNegativeMarks: String(Number(d.currentVersion.defaultNegativeMarks)),
    partialMarking: d.currentVersion.partialMarking,
    lockOptionOrder: d.currentVersion.lockOptionOrder,
    text: c.text ?? '',
    media: (c.media as MediaRef[]) ?? [],
    explanation: c.explanation ?? '',
    solution: c.solution ?? '',
    reference: c.reference ?? '',
    videoExplanationUrl: c.videoExplanationUrl ?? '',
    options: options.length ? options.map((o) => ({ text: o.text, mediaId: o.mediaId ?? null })) : base.options,
    correct: (c.correct as string[]) ?? [],
    selectionMode: (c.selectionMode as 'SINGLE' | 'MULTIPLE') ?? 'SINGLE',
    reason: c.reason ?? '',
    passageId: d.passageId ?? '',
    answerMin: answer ? String(answer.min) : '',
    answerMax: answer ? String(answer.max) : '',
    blanks: ((c.blanks as string[][]) ?? [[]]).map((alts) => alts.join(' | ')),
    caseSensitive: !!c.caseSensitive,
    pairs: ((c.pairs as { left: string; right: string }[]) ?? base.pairs).map((p) => ({ left: p.left, right: p.right })),
  };
}

function toPayload(f: Form) {
  const isChoice = CHOICE.includes(f.type);
  const blanks = f.blanks.map((b) => b.split('|').map((x) => x.trim()).filter(Boolean));
  const min = f.answerMin === '' ? NaN : Number(f.answerMin);
  const max = f.answerMax === '' ? min : Number(f.answerMax);
  return {
    code: f.code || undefined,
    type: f.type,
    subjectId: f.subjectId || null,
    categoryId: f.categoryId || null,
    difficulty: f.difficulty,
    status: f.status,
    tags: f.tags.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean),
    defaultMarks: Number(f.defaultMarks) || 0,
    defaultNegativeMarks: Number(f.defaultNegativeMarks) || 0,
    partialMarking: f.partialMarking,
    lockOptionOrder: f.lockOptionOrder,
    content: {
      text: f.text,
      media: f.media.map((m) => m.id),
      explanation: f.explanation || null,
      solution: f.solution || null,
      reference: f.reference || null,
      videoExplanationUrl: f.videoExplanationUrl || null,
      ...(isChoice ? { options: f.type === 'TRUE_FALSE' ? undefined : f.options, correct: f.correct, selectionMode: f.selectionMode } : {}),
      ...(f.type === 'ASSERTION_REASON' ? { reason: f.reason } : {}),
      ...(f.type === 'COMPREHENSION' ? { passageId: f.passageId || null } : {}),
      ...(f.type === 'NUMERICAL' && Number.isFinite(min) ? { answer: { min, max: Number.isFinite(max) ? max : min } } : {}),
      ...(f.type === 'FILL_BLANK' ? { blanks, caseSensitive: f.caseSensitive } : {}),
      ...(f.type === 'MATCH_FOLLOWING' ? { pairs: f.pairs } : {}),
    },
  };
}

/** Builds the candidate view + answer key locally for the live preview. */
function previewOf(f: Form): { q: CandidateQuestion; key: AnswerKey; passage?: string } {
  const options = f.type === 'TRUE_FALSE' ? [{ text: 'True', mediaId: null }, { text: 'False', mediaId: null }] : f.options.filter((o) => o.text || o.mediaId);
  const pairs = f.pairs.filter((p) => p.left || p.right);
  const q: CandidateQuestion = {
    id: 'preview',
    number: 1,
    sectionKey: '',
    type: f.type,
    marks: Number(f.defaultMarks) || 0,
    negativeMarks: Number(f.defaultNegativeMarks) || 0,
    partialAllowed: f.partialMarking,
    text: f.text || '*Question text…*',
    media: f.media,
    selectionMode: f.type === 'MULTIPLE_CHOICE' ? 'MULTIPLE' : ['COMPREHENSION', 'IMAGE_BASED', 'AUDIO_VIDEO'].includes(f.type) ? f.selectionMode : 'SINGLE',
    options: CHOICE.includes(f.type) ? options.map((o, i) => ({ key: LETTERS[i], text: o.text, mediaId: o.mediaId })) : undefined,
    reason: f.reason,
    blanksCount: f.blanks.length,
    left: f.type === 'MATCH_FOLLOWING' ? pairs.map((p, i) => ({ id: `L${i + 1}`, text: p.left })) : undefined,
    right: f.type === 'MATCH_FOLLOWING' ? pairs.map((p, i) => ({ id: `R${i + 1}`, text: p.right })) : undefined,
    state: { visited: false, markedForReview: false, response: null, seq: 0 },
  };
  const key: AnswerKey = {
    correct: f.correct,
    answer: f.answerMin !== '' ? { min: Number(f.answerMin), max: f.answerMax === '' ? Number(f.answerMin) : Number(f.answerMax) } : undefined,
    blanks: f.blanks.map((b) => b.split('|').map((x) => x.trim()).filter(Boolean)),
    matches: f.type === 'MATCH_FOLLOWING' ? Object.fromEntries(pairs.map((_, i) => [`L${i + 1}`, `R${i + 1}`])) : undefined,
  };
  return { q, key };
}

export default function QuestionEditor() {
  const { id } = useParams();
  const isNew = !id;
  const nav = useNavigate();
  const qc = useQueryClient();
  const { can } = useAuth();
  const subjects = useSubjects();
  const cats = useCategoryOptions();
  const detail = useQuery({ queryKey: ['question', id], queryFn: async () => (await api.get<Detail>(`/admin/questions/${id}`)).data, enabled: !isNew });
  const [f, setF] = useState<Form>(empty());
  const [errors, setErrors] = useState<string[]>([]);
  const [fieldErrs, setFieldErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'edit' | 'versions' | 'usage'>('edit');
  const [mediaFor, setMediaFor] = useState<null | { target: 'question' } | { target: 'option'; index: number }>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => {
    if (detail.data) setF(fromDetail(detail.data));
  }, [detail.data]);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((s) => ({ ...s, [k]: v }));
  const preview = useMemo(() => previewOf(f), [f]);
  const isChoice = CHOICE.includes(f.type);
  const multi = f.type === 'MULTIPLE_CHOICE' || (['COMPREHENSION', 'IMAGE_BASED', 'AUDIO_VIDEO'].includes(f.type) && f.selectionMode === 'MULTIPLE');
  const editable = isNew ? can('question.create') : can('question.update');

  const save = async () => {
    setBusy(true);
    setErrors([]);
    setFieldErrs({});
    try {
      const body = toPayload(f);
      if (isNew) {
        const r = await api.post<{ id: string }>('/admin/questions', body);
        toast.success('Question created');
        qc.invalidateQueries({ queryKey: ['questions'] });
        nav(`/admin/questions/${r.data.id}`, { replace: true });
      } else {
        const r = await api.patch<{ versionCreated: boolean }>(`/admin/questions/${id}`, body);
        toast.success(r.data.versionCreated ? 'Saved as a new version (previous version is used by published exams).' : 'Question saved');
        qc.invalidateQueries({ queryKey: ['question', id] });
        qc.invalidateQueries({ queryKey: ['questions'] });
      }
    } catch (e) {
      if (e instanceof ApiError) {
        setErrors(e.detailMessages.filter((m, i, a) => a.indexOf(m) === i));
        setFieldErrs(e.fieldErrors);
      }
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const action = async (path: string, msg: string) => {
    try {
      await api.post(`/admin/questions/${id}/${path}`);
      toast.success(msg);
      qc.invalidateQueries({ queryKey: ['question', id] });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  if (!isNew && detail.isLoading) return <Spinner />;
  if (!isNew && detail.error) return <ErrorState error={detail.error} />;
  const d = detail.data;
  const locked = !!d?.currentVersion.isLocked;

  return (
    <div className="space-y-4">
      <PageHeader
        back={<Link to="/admin/questions" className="text-sm text-brand-700 hover:underline">← Question bank</Link>}
        title={isNew ? 'New question' : `Question ${d!.code}`}
        subtitle={!isNew && <span className="flex flex-wrap items-center gap-2">{d!.typeLabel} · version {d!.currentVersion.versionNumber} <StatusBadge status={d!.status} />{locked && <Badge tone="amber">Used in published exams – saving creates a new version</Badge>}</span>}
        actions={
          !isNew && (
            <>
              {can('question.create') && <Button variant="secondary" icon={<Copy className="h-4 w-4" />} onClick={async () => { const r = await api.post<{ id: string }>(`/admin/questions/${id}/duplicate`); toast.success('Duplicated as draft'); nav(`/admin/questions/${r.data.id}`); }}>Duplicate</Button>}
              {can('question.update') && (d!.status === 'RETIRED' ? <Button variant="secondary" onClick={() => action('activate', 'Question activated')}>Activate</Button> : <Button variant="secondary" onClick={() => action('retire', 'Question retired')}>Retire</Button>)}
              {can('question.delete') && <Button variant="ghost" className="text-red-600" onClick={() => setConfirmDelete(true)}>Delete</Button>}
            </>
          )
        }
      />
      {!isNew && <Tabs active={tab} onChange={setTab} tabs={[{ key: 'edit', label: 'Edit' }, { key: 'versions', label: `Versions (${d!.versions.length})` }, { key: 'usage', label: `Usage (${d!.usage.exams.length} exams)` }]} />}
      {tab === 'versions' && d && (
        <div className="space-y-3">
          {d.versions.map((v) => (
            <Card key={v.id} title={<span>Version {v.versionNumber} {v.id === d.currentVersionId && <Badge tone="green">Current</Badge>} {v.isLocked && <Badge>Locked</Badge>}</span>} actions={<span className="text-xs text-slate-500">{fmtDateTime(v.createdAt)}</span>}>
              <Markdown>{v.content.text}</Markdown>
              <p className="mt-2 text-xs text-slate-500">Marks +{v.defaultMarks}/−{v.defaultNegativeMarks} · Key: {JSON.stringify(v.answerKey)}</p>
            </Card>
          ))}
        </div>
      )}
      {tab === 'usage' && d && (
        <Card>
          <p className="mb-3 text-sm text-slate-600">Answered {d.usage.attemptCount} time(s) across attempts. {d.usage.lockedVersions} version(s) are locked by published exams.</p>
          {d.usage.exams.length === 0 ? <p className="text-sm text-slate-500">Not used in any exam.</p> : (
            <ul className="divide-y divide-slate-100 text-sm">{d.usage.exams.map((e) => <li key={e.examId} className="flex justify-between py-2"><Link className="hover:text-brand-700" to={`/admin/exams/${e.examId}`}>{e.examName} ({e.examCode}) – {e.section}</Link><StatusBadge status={e.status} /></li>)}</ul>
          )}
        </Card>
      )}
      {tab === 'edit' && (
        <div className="grid gap-4 xl:grid-cols-[1fr_420px]">
          <fieldset disabled={!editable} className="space-y-4">
            {errors.length > 0 && <Alert tone="red" title="Please fix the following"><ul className="list-disc pl-5">{errors.map((m) => <li key={m}>{m}</li>)}</ul></Alert>}
            <Card title="Question">
              <div className="grid gap-3 md:grid-cols-3">
                <Field label="Type" required>
                  <Select value={f.type} disabled={locked} onChange={(e) => { const t = e.target.value as QType; setF((s) => ({ ...empty(t), ...s, type: t, options: t === 'ASSERTION_REASON' && !s.options.some((o) => o.text) ? empty(t).options : s.options, correct: [] })); }}>
                    {TYPE_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </Select>
                </Field>
                <Field label="Question ID" hint={isNew ? 'Optional – auto-generated' : undefined} error={fieldErrs.code}><Input value={f.code} disabled={!isNew} onChange={(e) => set('code', e.target.value.toUpperCase())} placeholder="Q-000123" /></Field>
                <Field label="Status"><Select value={f.status} onChange={(e) => set('status', e.target.value)}><option value="ACTIVE">Active</option><option value="DRAFT">Draft</option></Select></Field>
              </div>
              <Field label={f.type === 'ASSERTION_REASON' ? 'Assertion (A)' : 'Question text'} hint={f.type === 'FILL_BLANK' ? 'Markdown & LaTeX ($x^2$). Use {{1}}, {{2}}… where blanks appear.' : 'Markdown supported. Math: $x^2$ inline, $$…$$ block.'} className="mt-3" required>
                <Textarea rows={5} value={f.text} onChange={(e) => set('text', e.target.value)} />
              </Field>
              {f.type === 'ASSERTION_REASON' && <Field label="Reason (R)" className="mt-3" required><Textarea rows={3} value={f.reason} onChange={(e) => set('reason', e.target.value)} /></Field>}
              <div className="mt-3">
                <p className="mb-1 text-sm font-medium text-slate-700">Media {f.type === 'IMAGE_BASED' && <span className="text-red-600">* image required</span>}{f.type === 'AUDIO_VIDEO' && <span className="text-red-600">* audio/video required</span>}</p>
                <div className="flex flex-wrap gap-2">
                  {f.media.map((m) => (
                    <span key={m.id} className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs">
                      {m.kind} · {m.name ?? m.id.slice(0, 8)}
                      <button type="button" onClick={() => set('media', f.media.filter((x) => x.id !== m.id))} aria-label="Remove media"><X className="h-3.5 w-3.5" /></button>
                    </span>
                  ))}
                  <Button size="sm" variant="secondary" icon={<ImagePlus className="h-4 w-4" />} onClick={() => setMediaFor({ target: 'question' })}>Add media</Button>
                </div>
              </div>
            </Card>

            {f.type === 'COMPREHENSION' && <PassageField value={f.passageId} onChange={(v) => set('passageId', v)} />}

            {isChoice && (
              <Card title={f.type === 'TRUE_FALSE' ? 'Correct answer' : 'Options'}>
                {['COMPREHENSION', 'IMAGE_BASED', 'AUDIO_VIDEO'].includes(f.type) && (
                  <Field label="Selection" className="mb-3"><Select value={f.selectionMode} onChange={(e) => { set('selectionMode', e.target.value as 'SINGLE' | 'MULTIPLE'); set('correct', []); }}><option value="SINGLE">Single answer</option><option value="MULTIPLE">Multiple answers</option></Select></Field>
                )}
                {f.type === 'TRUE_FALSE' ? (
                  <div className="flex gap-6">
                    {['A', 'B'].map((k) => <label key={k} className="flex items-center gap-2 text-sm"><input type="radio" checked={f.correct[0] === k} onChange={() => set('correct', [k])} /> {k === 'A' ? 'True' : 'False'}</label>)}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {f.options.map((o, i) => (
                      <div key={i} className="flex items-start gap-2">
                        <span className="mt-2 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-bold">{LETTERS[i]}</span>
                        <div className="min-w-0 flex-1">
                          <Input value={o.text} onChange={(e) => set('options', f.options.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} placeholder={`Option ${LETTERS[i]}`} />
                          {o.mediaId && <span className="mt-1 inline-flex items-center gap-1 text-xs text-slate-500">Image attached <button type="button" onClick={() => set('options', f.options.map((x, j) => (j === i ? { ...x, mediaId: null } : x)))}><X className="h-3 w-3" /></button></span>}
                        </div>
                        <label className="mt-2 flex items-center gap-1 text-xs">
                          <input type={multi ? 'checkbox' : 'radio'} name="correct" checked={f.correct.includes(LETTERS[i])} onChange={(e) => set('correct', multi ? (e.target.checked ? [...f.correct, LETTERS[i]] : f.correct.filter((c) => c !== LETTERS[i])) : [LETTERS[i]])} /> Correct
                        </label>
                        <Button size="sm" variant="ghost" aria-label="Attach image" onClick={() => setMediaFor({ target: 'option', index: i })} icon={<ImagePlus className="h-4 w-4" />} />
                        <Button size="sm" variant="ghost" aria-label="Remove option" disabled={f.options.length <= 2} onClick={() => { set('options', f.options.filter((_, j) => j !== i)); set('correct', []); }} icon={<Trash2 className="h-4 w-4" />} />
                      </div>
                    ))}
                    {f.options.length < 6 && <Button size="sm" variant="secondary" icon={<Plus className="h-4 w-4" />} onClick={() => set('options', [...f.options, { text: '', mediaId: null }])}>Add option</Button>}
                  </div>
                )}
                {['SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'COMPREHENSION', 'IMAGE_BASED', 'AUDIO_VIDEO'].includes(f.type) && <div className="mt-3"><Checkbox label="Lock option order (never shuffle, e.g. 'All of the above')" checked={f.lockOptionOrder} onChange={(v) => set('lockOptionOrder', v)} /></div>}
              </Card>
            )}

            {f.type === 'NUMERICAL' && (
              <Card title="Correct answer">
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Value / minimum" required><Input type="number" step="any" value={f.answerMin} onChange={(e) => set('answerMin', e.target.value)} /></Field>
                  <Field label="Maximum (for a range)" hint="Leave empty for an exact value"><Input type="number" step="any" value={f.answerMax} onChange={(e) => set('answerMax', e.target.value)} /></Field>
                </div>
              </Card>
            )}

            {f.type === 'FILL_BLANK' && (
              <Card title="Accepted answers per blank">
                <div className="space-y-2">
                  {f.blanks.map((b, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <span className="w-16 text-sm text-slate-500">{`{{${i + 1}}}`}</span>
                      <Input value={b} onChange={(e) => set('blanks', f.blanks.map((x, j) => (j === i ? e.target.value : x)))} placeholder="Answer | alternative | another" />
                      <Button size="sm" variant="ghost" disabled={f.blanks.length <= 1} onClick={() => set('blanks', f.blanks.filter((_, j) => j !== i))} icon={<Trash2 className="h-4 w-4" />} aria-label="Remove blank" />
                    </div>
                  ))}
                  <div className="flex items-center gap-4">
                    {f.blanks.length < 10 && <Button size="sm" variant="secondary" onClick={() => set('blanks', [...f.blanks, ''])}>Add blank</Button>}
                    <Checkbox label="Case sensitive" checked={f.caseSensitive} onChange={(v) => set('caseSensitive', v)} />
                  </div>
                </div>
              </Card>
            )}

            {f.type === 'MATCH_FOLLOWING' && (
              <Card title="Pairs (left item matches the right item on the same row)">
                <div className="space-y-2">
                  {f.pairs.map((p, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <Input value={p.left} placeholder={`Left ${i + 1}`} onChange={(e) => set('pairs', f.pairs.map((x, j) => (j === i ? { ...x, left: e.target.value } : x)))} />
                      <span aria-hidden>↔</span>
                      <Input value={p.right} placeholder={`Right ${i + 1}`} onChange={(e) => set('pairs', f.pairs.map((x, j) => (j === i ? { ...x, right: e.target.value } : x)))} />
                      <Button size="sm" variant="ghost" disabled={f.pairs.length <= 2} onClick={() => set('pairs', f.pairs.filter((_, j) => j !== i))} icon={<Trash2 className="h-4 w-4" />} aria-label="Remove pair" />
                    </div>
                  ))}
                  {f.pairs.length < 6 && <Button size="sm" variant="secondary" onClick={() => set('pairs', [...f.pairs, { left: '', right: '' }])}>Add pair</Button>}
                  <p className="text-xs text-slate-500">The right column is shuffled for each candidate automatically.</p>
                </div>
              </Card>
            )}

            <Card title="Classification & marking">
              <div className="grid gap-3 md:grid-cols-3">
                <Field label="Subject"><Select value={f.subjectId} onChange={(e) => set('subjectId', e.target.value)}><option value="">None</option>{subjects.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
                <Field label="Category"><Select value={f.categoryId} onChange={(e) => set('categoryId', e.target.value)}><option value="">None</option>{cats.data?.flat.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</Select></Field>
                <Field label="Difficulty"><Select value={f.difficulty} onChange={(e) => set('difficulty', e.target.value)}><option value="EASY">Easy</option><option value="MEDIUM">Medium</option><option value="HARD">Hard</option></Select></Field>
                <Field label="Default marks" hint="Overridable per section/exam"><Input type="number" step="0.25" min={0} value={f.defaultMarks} onChange={(e) => set('defaultMarks', e.target.value)} /></Field>
                <Field label="Default negative marks"><Input type="number" step="0.25" min={0} value={f.defaultNegativeMarks} onChange={(e) => set('defaultNegativeMarks', e.target.value)} /></Field>
                <Field label="Tags (comma separated)"><Input value={f.tags} onChange={(e) => set('tags', e.target.value)} /></Field>
              </div>
              {['MULTIPLE_CHOICE', 'FILL_BLANK', 'MATCH_FOLLOWING', 'COMPREHENSION', 'IMAGE_BASED', 'AUDIO_VIDEO'].includes(f.type) && <div className="mt-3"><Toggle label="Allow partial marking (when the exam enables it)" checked={f.partialMarking} onChange={(v) => set('partialMarking', v)} /></div>}
            </Card>

            <Card title="Explanation & solution (optional)">
              <div className="space-y-3">
                <Field label="Explanation"><Textarea rows={3} value={f.explanation} onChange={(e) => set('explanation', e.target.value)} /></Field>
                <Field label="Solution"><Textarea rows={3} value={f.solution} onChange={(e) => set('solution', e.target.value)} /></Field>
                <div className="grid gap-3 md:grid-cols-2">
                  <Field label="Reference / source"><Input value={f.reference} onChange={(e) => set('reference', e.target.value)} /></Field>
                  <Field label="Video explanation URL" error={fieldErrs['content.videoExplanationUrl']}><Input value={f.videoExplanationUrl} onChange={(e) => set('videoExplanationUrl', e.target.value)} placeholder="https://…" /></Field>
                </div>
              </div>
            </Card>
            {editable && <Button size="lg" loading={busy} onClick={save}>{isNew ? 'Create question' : locked ? 'Save as new version' : 'Save question'}</Button>}
          </fieldset>
          <div className="xl:sticky xl:top-20 xl:self-start">
            <Card title="Live preview (candidate view with answer key)">
              {f.type === 'COMPREHENSION' && <p className="mb-2 text-xs text-slate-500">The passage is shown beside the question in the exam.</p>}
              <QuestionView q={preview.q} response={null} answerKey={preview.key} />
            </Card>
          </div>
        </div>
      )}
      {mediaFor && (
        <MediaPicker
          kind={mediaFor.target === 'option' ? 'IMAGE' : undefined}
          onClose={() => setMediaFor(null)}
          onPick={(m) => {
            if (mediaFor.target === 'question') set('media', f.media.some((x) => x.id === m.id) ? f.media : [...f.media, { id: m.id, kind: m.kind, name: m.originalName, mimeType: m.mimeType }]);
            else set('options', f.options.map((o, j) => (j === mediaFor.index ? { ...o, mediaId: m.id } : o)));
            setMediaFor(null);
          }}
        />
      )}
      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={async () => { try { await api.delete(`/admin/questions/${id}`); toast.success('Question deleted'); nav('/admin/questions'); } catch (e) { toast.error(errorMessage(e)); setConfirmDelete(false); } }}
        title="Delete question?"
        message="Questions used in published exams or attempts cannot be deleted – retire them instead. The question will be removed from draft exams."
        tone="danger"
        confirmLabel="Delete"
      />
    </div>
  );
}

function PassageField({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['passages'], queryFn: async () => (await api.get<{ id: string; code: string; title: string | null; body: string; _count: { questions: number } }[]>('/admin/passages?pageSize=100')).data });
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(false);
  const [p, setP] = useState({ code: '', title: '', body: '' });
  const selected = list.data?.find((x) => x.id === value);
  const save = async () => {
    try {
      if (editing && selected) {
        const r = await api.patch<{ questionsUpdated: number }>(`/admin/passages/${selected.id}`, { title: p.title || null, body: p.body });
        toast.success(`Passage updated (${r.data.questionsUpdated} linked question(s) refreshed)`);
      } else {
        const r = await api.post<{ id: string }>('/admin/passages', { code: p.code, title: p.title || null, body: p.body });
        onChange(r.data.id);
        toast.success('Passage created');
      }
      qc.invalidateQueries({ queryKey: ['passages'] });
      setCreating(false);
      setEditing(false);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  return (
    <Card title="Passage" actions={<><Button size="sm" variant="secondary" onClick={() => { setP({ code: '', title: '', body: '' }); setCreating(true); }}>New passage</Button>{selected && <Button size="sm" variant="ghost" onClick={() => { setP({ code: selected.code, title: selected.title ?? '', body: selected.body }); setEditing(true); }}>Edit passage</Button>}</>}>
      <Field label="Select passage" required>
        <Select value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">Select…</option>
          {list.data?.map((x) => <option key={x.id} value={x.id}>{x.code}{x.title ? ` – ${x.title}` : ''} ({x._count.questions} questions)</option>)}
        </Select>
      </Field>
      {selected && <div className="mt-3 max-h-48 overflow-y-auto rounded-lg bg-slate-50 p-3 text-sm"><Markdown>{selected.body}</Markdown></div>}
      <Modal open={creating || editing} onClose={() => { setCreating(false); setEditing(false); }} title={editing ? 'Edit passage' : 'New passage'} size="lg" footer={<><Button variant="secondary" onClick={() => { setCreating(false); setEditing(false); }}>Cancel</Button><Button onClick={save}>Save</Button></>}>
        <div className="space-y-3">
          {editing && <Alert tone="amber">Editing a passage refreshes all linked questions (questions used in published exams get a new version).</Alert>}
          <Field label="Code" required><Input value={p.code} disabled={editing} onChange={(e) => setP({ ...p, code: e.target.value.toUpperCase() })} placeholder="P-ENV-1" /></Field>
          <Field label="Title"><Input value={p.title} onChange={(e) => setP({ ...p, title: e.target.value })} /></Field>
          <Field label="Passage text (Markdown)" required><Textarea rows={10} value={p.body} onChange={(e) => setP({ ...p, body: e.target.value })} /></Field>
        </div>
      </Modal>
    </Card>
  );
}
