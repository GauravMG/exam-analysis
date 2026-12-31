import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api } from '@/lib/api';
import { useForm } from '@/lib/useForm';
import { Alert, Badge, Button, Card, Checkbox, ConfirmDialog, DataTable, ErrorState, Field, Input, Modal, PageHeader, Select, Spinner, Textarea } from '@/components/ui';
import { useAction } from './common';

interface Cat {
  id: string;
  name: string;
  slug: string;
  parentId: string | null;
  description: string | null;
  icon: string | null;
  sortOrder: number;
  isActive: boolean;
  _count: { exams: number; questions: number; children: number };
  children?: Cat[];
}

export const useCategoryOptions = () =>
  useQuery({ queryKey: ['admin-categories'], queryFn: async () => (await api.get<Cat[]>('/admin/categories')) as unknown as { data: Cat[]; flat: { id: string; label: string; parentId: string | null; isActive: boolean }[] } });
export const useSubjects = () => useQuery({ queryKey: ['admin-subjects'], queryFn: async () => (await api.get<{ id: string; name: string; code: string; isActive: boolean; description: string | null; _count: { questions: number; sections: number } }[]>('/admin/subjects')).data });

export function CategoriesPage() {
  const q = useCategoryOptions();
  const [edit, setEdit] = useState<Partial<Cat> | null>(null);
  const [del, setDel] = useState<Cat | null>(null);
  const remove = useAction((id: string) => api.delete(`/admin/categories/${id}`), { success: 'Category deleted', invalidate: ['admin-categories', 'categories'], onSuccess: () => setDel(null) });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} />;
  const roots = q.data!.data;
  const row = (c: Cat, child = false) => (
    <div key={c.id} className={`flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 py-2 ${child ? 'pl-8' : ''}`}>
      <div className="flex items-center gap-2">
        <span aria-hidden>{c.icon ?? (child ? '•' : '📁')}</span>
        <span className={child ? '' : 'font-semibold'}>{c.name}</span>
        <span className="text-xs text-slate-400">/{c.slug} · order {c.sortOrder}</span>
        {!c.isActive && <Badge tone="red">Inactive</Badge>}
      </div>
      <div className="flex items-center gap-2 text-xs text-slate-500">
        <span>{c._count.exams} exams · {c._count.questions} questions</span>
        {!child && <Button size="sm" variant="ghost" onClick={() => setEdit({ parentId: c.id, isActive: true, sortOrder: (c.children?.length ?? 0) + 1 })}>+ Subcategory</Button>}
        <Button size="sm" variant="secondary" onClick={() => setEdit(c)}>Edit</Button>
        <Button size="sm" variant="ghost" className="text-red-600" onClick={() => setDel(c)}>Delete</Button>
      </div>
    </div>
  );
  return (
    <div>
      <PageHeader title="Categories" subtitle="Two levels: category › subcategory. Deactivated categories hide their exams from the catalog." actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setEdit({ parentId: null, isActive: true, sortOrder: roots.length + 1 })}>New category</Button>} />
      <Card>
        {roots.length === 0 ? <p className="text-sm text-slate-500">No categories yet.</p> : roots.map((r) => <div key={r.id}>{row(r)}{r.children?.map((c) => row(c, true))}</div>)}
      </Card>
      {edit && <CategoryModal value={edit} roots={roots} onClose={() => setEdit(null)} />}
      <ConfirmDialog open={!!del} onClose={() => setDel(null)} onConfirm={() => del && remove.mutate(del.id)} title={`Delete ${del?.name}?`} message="Categories with subcategories, exams or questions cannot be deleted – deactivate them instead." tone="danger" confirmLabel="Delete" loading={remove.isPending} />
    </div>
  );
}

function CategoryModal({ value, roots, onClose }: { value: Partial<Cat>; roots: Cat[]; onClose: () => void }) {
  const f = useForm({ name: value.name ?? '', parentId: value.parentId ?? '', description: value.description ?? '', icon: value.icon ?? '', sortOrder: String(value.sortOrder ?? 0), isActive: value.isActive ?? true });
  const save = useAction(
    () => {
      const body = { ...f.values, parentId: f.values.parentId || null, sortOrder: Number(f.values.sortOrder) || 0, icon: f.values.icon || null, description: f.values.description || null };
      return value.id ? api.patch<{ affectedExams?: number }>(`/admin/categories/${value.id}`, body) : api.post('/admin/categories', body);
    },
    { success: (r) => ((r as { data?: { affectedExams?: number } }).data?.affectedExams ? `Saved. ${(r as { data: { affectedExams: number } }).data.affectedExams} published exam(s) are now hidden from the catalog.` : 'Category saved'), invalidate: ['admin-categories', 'categories'], onSuccess: onClose },
  );
  return (
    <Modal open onClose={onClose} title={value.id ? 'Edit category' : 'New category'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={() => save.mutate(undefined, { onError: f.handleError })}>Save</Button></>}>
      <div className="space-y-3">
        {f.formError && <Alert tone="red">{f.formError}</Alert>}
        <Field label="Name" error={f.errors.name} required><Input value={f.values.name} onChange={(e) => f.set('name', e.target.value)} /></Field>
        <Field label="Parent" error={f.errors.parentId}>
          <Select value={f.values.parentId} onChange={(e) => f.set('parentId', e.target.value)}>
            <option value="">— Top-level category —</option>
            {roots.filter((r) => r.id !== value.id).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Icon (emoji)"><Input value={f.values.icon} onChange={(e) => f.set('icon', e.target.value)} maxLength={16} /></Field>
          <Field label="Sort order"><Input type="number" value={f.values.sortOrder} onChange={(e) => f.set('sortOrder', e.target.value)} /></Field>
        </div>
        <Field label="Description" error={f.errors.description}><Textarea value={f.values.description} onChange={(e) => f.set('description', e.target.value)} maxLength={500} /></Field>
        <Checkbox label="Active" checked={f.values.isActive} onChange={(v) => f.set('isActive', v)} />
      </div>
    </Modal>
  );
}

export function SubjectsPage() {
  const q = useSubjects();
  const [edit, setEdit] = useState<{ id?: string; name: string; code: string; description: string; isActive: boolean } | null>(null);
  const remove = useAction((id: string) => api.delete(`/admin/subjects/${id}`), { success: 'Subject deleted', invalidate: ['admin-subjects'] });
  return (
    <div>
      <PageHeader title="Subjects" subtitle="Reusable subjects for questions and sections; used for subject-wise analysis." actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setEdit({ name: '', code: '', description: '', isActive: true })}>New subject</Button>} />
      {q.error ? <ErrorState error={q.error} /> : (
        <DataTable
          loading={q.isLoading}
          rows={q.data}
          columns={[
            { key: 'name', header: 'Subject', render: (s) => <span className="font-medium">{s.name}</span> },
            { key: 'code', header: 'Code', render: (s) => <span className="font-mono text-xs">{s.code}</span> },
            { key: 'usage', header: 'Usage', render: (s) => `${s._count.questions} questions · ${s._count.sections} sections` },
            { key: 'status', header: 'Status', render: (s) => (s.isActive ? <Badge tone="green">Active</Badge> : <Badge tone="red">Inactive</Badge>) },
            { key: 'act', header: '', render: (s) => <div className="flex gap-1"><Button size="sm" variant="secondary" onClick={() => setEdit({ id: s.id, name: s.name, code: s.code, description: s.description ?? '', isActive: s.isActive })}>Edit</Button>{s._count.questions + s._count.sections === 0 && <Button size="sm" variant="ghost" className="text-red-600" onClick={() => remove.mutate(s.id)}>Delete</Button>}</div> },
          ]}
        />
      )}
      {edit && <SubjectModal value={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function SubjectModal({ value, onClose }: { value: { id?: string; name: string; code: string; description: string; isActive: boolean }; onClose: () => void }) {
  const f = useForm({ name: value.name, code: value.code, description: value.description, isActive: value.isActive });
  const save = useAction(() => (value.id ? api.patch(`/admin/subjects/${value.id}`, f.values) : api.post('/admin/subjects', f.values)), { success: 'Subject saved', invalidate: ['admin-subjects', 'subjects'], onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title={value.id ? 'Edit subject' : 'New subject'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={() => save.mutate(undefined, { onError: f.handleError })}>Save</Button></>}>
      <div className="space-y-3">
        {f.formError && <Alert tone="red">{f.formError}</Alert>}
        <Field label="Name" error={f.errors.name} required><Input value={f.values.name} onChange={(e) => f.set('name', e.target.value)} /></Field>
        <Field label="Code" error={f.errors.code} hint="Short unique code, e.g. QA" required><Input value={f.values.code} onChange={(e) => f.set('code', e.target.value.toUpperCase())} maxLength={20} /></Field>
        <Field label="Description"><Textarea value={f.values.description} onChange={(e) => f.set('description', e.target.value)} /></Field>
        <Checkbox label="Active" checked={f.values.isActive} onChange={(v) => f.set('isActive', v)} />
      </div>
    </Modal>
  );
}
