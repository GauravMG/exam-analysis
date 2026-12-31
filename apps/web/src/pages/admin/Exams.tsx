import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Copy, Plus } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useForm } from '@/lib/useForm';
import { fmtDateTime, fmtMoney } from '@/lib/format';
import { Alert, Badge, Button, DataTable, ErrorState, Field, Input, Modal, PageHeader, Pagination, Select, StatusBadge } from '@/components/ui';
import { FilterBar, FilterSelect, SearchBox, useAction, useList } from './common';
import { useCategoryOptions } from './Catalog';

interface ExamRow {
  id: string;
  name: string;
  code: string;
  status: string;
  category: string;
  isFree: boolean;
  price: number;
  durationMinutes: number;
  version: number | null;
  hasUnpublishedChanges: boolean;
  questionCount: number;
  sectionCount: number;
  attemptCount: number;
  updatedAt: string;
}

export default function ExamsPage() {
  const nav = useNavigate();
  const { can } = useAuth();
  const list = useList<ExamRow>('admin-exams', '/admin/exams');
  const cats = useCategoryOptions();
  const [creating, setCreating] = useState(false);
  const dup = useAction((id: string) => api.post<{ id: string }>(`/admin/exams/${id}/duplicate`), { success: 'Exam duplicated', invalidate: ['admin-exams'], onSuccess: (r) => nav(`/admin/exams/${r.data.id}`) });
  return (
    <div>
      <PageHeader title="Exams" subtitle="Create, configure, publish and manage exams." actions={can('exam.create') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>Create exam</Button>} />
      <FilterBar>
        <SearchBox value={list.params.q ?? ''} onChange={(v) => list.set('q', v)} placeholder="Name or code" />
        <FilterSelect label="Status" value={list.params.status ?? ''} onChange={(v) => list.set('status', v)} options={['DRAFT', 'IN_REVIEW', 'PUBLISHED', 'ACTIVE', 'CLOSED', 'ARCHIVED'].map((s) => [s, s.replace('_', ' ')])} />
        <FilterSelect label="Category" value={list.params.categoryId ?? ''} onChange={(v) => list.set('categoryId', v)} options={(cats.data?.flat ?? []).map((c) => [c.id, c.label])} />
        <FilterSelect label="Price" value={list.params.isFree ?? ''} onChange={(v) => list.set('isFree', v)} options={[['true', 'Free'], ['false', 'Paid']]} />
      </FilterBar>
      {list.error ? <ErrorState error={list.error} /> : (
        <>
          <DataTable
            loading={list.isLoading}
            rows={list.rows}
            onRowClick={(e) => nav(`/admin/exams/${e.id}`)}
            columns={[
              { key: 'name', header: 'Exam', render: (e) => <><p className="font-medium">{e.name}</p><p className="text-xs text-slate-500">{e.code} · {e.category}</p></> },
              { key: 'status', header: 'Status', render: (e) => <div className="flex flex-col items-start gap-1"><StatusBadge status={e.status} />{e.hasUnpublishedChanges && <Badge tone="amber">Unpublished changes</Badge>}</div> },
              { key: 'v', header: 'Version', render: (e) => (e.version ? `v${e.version}` : '—') },
              { key: 'q', header: 'Structure', render: (e) => `${e.sectionCount} sections · ${e.questionCount} Qs · ${e.durationMinutes} min` },
              { key: 'price', header: 'Price', render: (e) => (e.isFree ? <Badge tone="green">Free</Badge> : fmtMoney(e.price)) },
              { key: 'attempts', header: 'Attempts', render: (e) => e.attemptCount },
              { key: 'updated', header: 'Updated', render: (e) => <span className="text-xs">{fmtDateTime(e.updatedAt)}</span> },
              { key: 'act', header: '', render: (e) => can('exam.create') && <Button size="sm" variant="ghost" aria-label="Duplicate" title="Duplicate" onClick={(ev) => { ev.stopPropagation(); dup.mutate(e.id); }} icon={<Copy className="h-4 w-4" />} /> },
            ]}
          />
          <Pagination meta={list.meta} onPage={(p) => list.set('page', String(p))} />
        </>
      )}
      {creating && <CreateExamModal onClose={() => setCreating(false)} />}
    </div>
  );
}

function CreateExamModal({ onClose }: { onClose: () => void }) {
  const nav = useNavigate();
  const cats = useCategoryOptions();
  const f = useForm({ name: '', code: '', categoryId: '', durationMinutes: '60', examType: 'MOCK_TEST' });
  const create = useAction(() => api.post<{ id: string }>('/admin/exams', { ...f.values, durationMinutes: Number(f.values.durationMinutes) }), { success: 'Exam created as draft', invalidate: ['admin-exams'], onSuccess: (r) => nav(`/admin/exams/${r.data.id}`) });
  return (
    <Modal open onClose={onClose} title="Create exam" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={create.isPending} onClick={() => create.mutate(undefined, { onError: f.handleError })}>Create draft</Button></>}>
      <div className="space-y-3">
        {f.formError && <Alert tone="red">{f.formError}</Alert>}
        <Field label="Exam name" error={f.errors.name} required><Input value={f.values.name} onChange={(e) => f.set('name', e.target.value)} placeholder="SSC CGL Mock Test – 2026 Batch 1" /></Field>
        <Field label="Exam code" error={f.errors.code} hint="Unique, letters/numbers/-/_" required><Input value={f.values.code} onChange={(e) => f.set('code', e.target.value.toUpperCase())} placeholder="SSC-CGL-2026-B1" /></Field>
        <Field label="Category" error={f.errors.categoryId} required>
          <Select value={f.values.categoryId} onChange={(e) => f.set('categoryId', e.target.value)}>
            <option value="">Select…</option>
            {cats.data?.flat.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Duration (minutes)" error={f.errors.durationMinutes} required><Input type="number" min={1} max={600} value={f.values.durationMinutes} onChange={(e) => f.set('durationMinutes', e.target.value)} /></Field>
          <Field label="Exam type">
            <Select value={f.values.examType} onChange={(e) => f.set('examType', e.target.value)}>
              <option value="MOCK_TEST">Mock test</option><option value="PRACTICE_TEST">Practice test</option><option value="PREVIOUS_YEAR">Previous year</option><option value="SECTIONAL_TEST">Sectional test</option><option value="QUIZ">Quiz</option>
            </Select>
          </Field>
        </div>
      </div>
    </Modal>
  );
}
