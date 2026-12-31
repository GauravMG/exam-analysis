import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Download, Plus, Upload } from 'lucide-react';
import { api, download, errorMessage, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { titleCase } from '@/lib/format';
import { Badge, Button, DataTable, ErrorState, Input, PageHeader, Pagination, Select, StatusBadge } from '@/components/ui';
import { toast } from 'sonner';
import { FilterBar, FilterSelect, SearchBox, useAction, useList } from './common';
import { useCategoryOptions, useSubjects } from './Catalog';

export const TYPE_OPTIONS: [string, string][] = [
  ['SINGLE_CHOICE', 'Single Choice MCQ'],
  ['MULTIPLE_CHOICE', 'Multiple Choice MCQ'],
  ['TRUE_FALSE', 'True / False'],
  ['NUMERICAL', 'Numerical Answer'],
  ['FILL_BLANK', 'Fill in the Blank'],
  ['MATCH_FOLLOWING', 'Match the Following'],
  ['ASSERTION_REASON', 'Assertion & Reason'],
  ['COMPREHENSION', 'Passage / Comprehension'],
  ['IMAGE_BASED', 'Image Based'],
  ['AUDIO_VIDEO', 'Audio / Video Based'],
];

interface Row {
  id: string;
  code: string;
  type: string;
  typeLabel: string;
  difficulty: string;
  status: string;
  subject: { name: string } | null;
  category: { name: string } | null;
  text: string;
  version: number | null;
  isLocked: boolean;
  defaultMarks: number;
  defaultNegativeMarks: number;
  tags: string[];
  usedInExams: number;
}

export default function QuestionsPage() {
  const nav = useNavigate();
  const { can } = useAuth();
  const list = useList<Row>('questions', '/admin/questions', { importId: new URLSearchParams(window.location.search).get('importId') ?? '' });
  const subjects = useSubjects();
  const cats = useCategoryOptions();
  const [selected, setSelected] = useState<string[]>([]);
  const [tag, setTag] = useState('');
  const bulk = useAction((body: { action: string; tag?: string }) => api.post('/admin/questions/bulk', { ids: selected, ...body }), { success: 'Updated', invalidate: ['questions'], onSuccess: () => setSelected([]) });
  return (
    <div>
      <PageHeader
        title="Question bank"
        subtitle="Reusable, versioned questions. Editing a question used in a published exam creates a new version; past attempts keep the original."
        actions={
          <>
            {can('question.export') && <Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={() => download(`/admin/questions/export${qs({ ...list.params, page: undefined })}`).catch((e) => toast.error(errorMessage(e)))}>Export CSV</Button>}
            {can('question.import') && <Button to="/admin/imports" variant="secondary" icon={<Upload className="h-4 w-4" />}>Import CSV</Button>}
            {can('question.create') && <Button to="/admin/questions/new" icon={<Plus className="h-4 w-4" />}>New question</Button>}
          </>
        }
      />
      <FilterBar>
        <SearchBox value={list.params.q ?? ''} onChange={(v) => list.set('q', v)} placeholder="Code or question text" />
        <FilterSelect label="Type" value={list.params.type ?? ''} onChange={(v) => list.set('type', v)} options={TYPE_OPTIONS} />
        <FilterSelect label="Subject" value={list.params.subjectId ?? ''} onChange={(v) => list.set('subjectId', v)} options={(subjects.data ?? []).map((s) => [s.id, s.name])} />
        <FilterSelect label="Category" value={list.params.categoryId ?? ''} onChange={(v) => list.set('categoryId', v)} options={(cats.data?.flat ?? []).map((c) => [c.id, c.label])} />
        <FilterSelect label="Difficulty" value={list.params.difficulty ?? ''} onChange={(v) => list.set('difficulty', v)} options={[['EASY', 'Easy'], ['MEDIUM', 'Medium'], ['HARD', 'Hard']]} />
        <FilterSelect label="Status" value={list.params.status ?? ''} onChange={(v) => list.set('status', v)} options={[['ACTIVE', 'Active'], ['DRAFT', 'Draft'], ['RETIRED', 'Retired']]} />
        <Input placeholder="Tag" className="w-32" defaultValue={list.params.tag} onKeyDown={(e) => e.key === 'Enter' && list.set('tag', (e.target as HTMLInputElement).value)} aria-label="Tag filter" />
        {list.params.importId && <Badge tone="blue">Import filter <button onClick={() => list.set('importId', '')} className="ml-1">×</button></Badge>}
      </FilterBar>
      {selected.length > 0 && can('question.update') && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-brand-50 p-2 text-sm">
          <span className="font-medium">{selected.length} selected</span>
          <Button size="sm" variant="secondary" onClick={() => bulk.mutate({ action: 'activate' })}>Activate</Button>
          <Button size="sm" variant="secondary" onClick={() => bulk.mutate({ action: 'retire' })}>Retire</Button>
          <Input value={tag} onChange={(e) => setTag(e.target.value)} placeholder="tag" className="w-28" />
          <Button size="sm" variant="secondary" disabled={!tag} onClick={() => bulk.mutate({ action: 'tag', tag })}>Add tag</Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected([])}>Clear</Button>
        </div>
      )}
      {list.error ? <ErrorState error={list.error} /> : (
        <>
          <DataTable
            loading={list.isLoading}
            rows={list.rows}
            onRowClick={(r) => nav(`/admin/questions/${r.id}`)}
            columns={[
              { key: 'sel', header: '', render: (r) => <input type="checkbox" aria-label={`Select ${r.code}`} checked={selected.includes(r.id)} onClick={(e) => e.stopPropagation()} onChange={(e) => setSelected(e.target.checked ? [...selected, r.id] : selected.filter((x) => x !== r.id))} /> },
              { key: 'code', header: 'Code', render: (r) => <><span className="text-xs font-semibold">{r.code}</span><p className="text-xs text-slate-400">v{r.version}{r.isLocked && ' · locked'}</p></> },
              { key: 'text', header: 'Question', render: (r) => <div className="max-w-md"><p className="line-clamp-2">{r.text}</p><div className="mt-1 flex flex-wrap gap-1">{r.tags.map((t) => <Badge key={t}>{t}</Badge>)}</div></div> },
              { key: 'type', header: 'Type', render: (r) => <span className="text-xs">{r.typeLabel}</span> },
              { key: 'subject', header: 'Subject', render: (r) => <span className="text-xs">{r.subject?.name ?? '—'}</span> },
              { key: 'diff', header: 'Difficulty', render: (r) => titleCase(r.difficulty) },
              { key: 'marks', header: 'Marks', render: (r) => `+${r.defaultMarks}/−${r.defaultNegativeMarks}` },
              { key: 'used', header: 'Exams', render: (r) => r.usedInExams },
              { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
            ]}
          />
          <Pagination meta={list.meta} onPage={(p) => list.set('page', String(p))} />
        </>
      )}
    </div>
  );
}

export { Select };
