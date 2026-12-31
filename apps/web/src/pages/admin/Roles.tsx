import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useForm } from '@/lib/useForm';
import { Alert, Badge, Button, Card, Checkbox, ConfirmDialog, ErrorState, Field, Input, Modal, PageHeader, Spinner } from '@/components/ui';
import { useAction } from './common';
import { useRoles } from './Users';

interface Permission {
  id: string;
  code: string;
  module: string;
  description: string;
}

export default function RolesPage() {
  const { can } = useAuth();
  const roles = useRoles();
  const perms = useQuery({ queryKey: ['permissions'], queryFn: async () => (await api.get<Permission[]>('/admin/roles/permissions')).data });
  const [editing, setEditing] = useState<{ id?: string; name: string; description: string; permissionCodes: string[]; isSystem?: boolean; code?: string } | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const grouped = useMemo(() => {
    const g: Record<string, Permission[]> = {};
    for (const p of perms.data ?? []) (g[p.module] ??= []).push(p);
    return g;
  }, [perms.data]);
  const del = useAction((id: string) => api.delete(`/admin/roles/${id}`), { success: 'Role deleted', invalidate: ['roles'], onSuccess: () => setDeleting(null) });
  if (roles.isLoading || perms.isLoading) return <Spinner />;
  if (roles.error) return <ErrorState error={roles.error} />;
  return (
    <div>
      <PageHeader title="Roles & permissions" subtitle="Roles are configurable bundles of code-defined permissions. Changes apply on the user's next request." actions={can('role.manage') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing({ name: '', description: '', permissionCodes: ['admin.access'] })}>New role</Button>} />
      <div className="grid gap-4 md:grid-cols-2">
        {roles.data!.map((r) => (
          <Card key={r.id} title={<span className="flex items-center gap-2">{r.name} {r.isSystem && <Badge>System</Badge>}</span>} actions={can('role.manage') && (
            <>
              <Button size="sm" variant="secondary" onClick={() => setEditing({ id: r.id, name: r.name, description: r.description ?? '', permissionCodes: r.permissions, isSystem: r.isSystem, code: r.code })}>Edit</Button>
              {!r.isSystem && <Button size="sm" variant="ghost" aria-label="Delete role" onClick={() => setDeleting(r.id)} icon={<Trash2 className="h-4 w-4 text-red-600" />} />}
            </>
          )}>
            <p className="text-sm text-slate-600">{r.description}</p>
            <p className="mt-2 text-xs text-slate-500">{r.userCount} user(s) · {r.permissions.length} permission(s) · code {r.code}</p>
          </Card>
        ))}
      </div>
      {editing && <RoleEditor value={editing} grouped={grouped} onClose={() => setEditing(null)} />}
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} onConfirm={() => deleting && del.mutate(deleting)} title="Delete role" message="Roles assigned to users cannot be deleted." tone="danger" confirmLabel="Delete" loading={del.isPending} />
    </div>
  );
}

function RoleEditor({ value, grouped, onClose }: { value: { id?: string; name: string; description: string; permissionCodes: string[]; isSystem?: boolean; code?: string }; grouped: Record<string, Permission[]>; onClose: () => void }) {
  const f = useForm({ name: value.name, description: value.description, permissionCodes: value.permissionCodes });
  const save = useAction(() => (value.id ? api.patch(`/admin/roles/${value.id}`, f.values) : api.post('/admin/roles', f.values)), { success: 'Role saved', invalidate: ['roles'], onSuccess: onClose });
  const toggle = (code: string, on: boolean) => f.set('permissionCodes', on ? [...new Set([...f.values.permissionCodes, code])] : f.values.permissionCodes.filter((c) => c !== code));
  const locked = value.code === 'SUPER_ADMIN' || value.code === 'CANDIDATE';
  return (
    <Modal open onClose={onClose} title={value.id ? `Edit role: ${value.name}` : 'New role'} size="xl" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={() => save.mutate(undefined, { onError: f.handleError })}>Save</Button></>}>
      <div className="space-y-4">
        {f.formError && <Alert tone="red">{f.formError}</Alert>}
        {locked && <Alert tone="blue">The permissions of this system role are fixed.</Alert>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" error={f.errors.name} required><Input value={f.values.name} onChange={(e) => f.set('name', e.target.value)} /></Field>
          <Field label="Description"><Input value={f.values.description} onChange={(e) => f.set('description', e.target.value)} /></Field>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {Object.entries(grouped).map(([module, ps]) => (
            <fieldset key={module} className="rounded-lg border border-slate-200 p-3">
              <legend className="px-1 text-sm font-semibold">{module}</legend>
              <div className="space-y-1.5">
                {ps.map((p) => (
                  <Checkbox key={p.code} label={<span className="font-mono text-xs">{p.code}</span>} description={p.description} checked={f.values.permissionCodes.includes(p.code)} disabled={locked} onChange={(v) => toggle(p.code, v)} />
                ))}
              </div>
            </fieldset>
          ))}
        </div>
      </div>
    </Modal>
  );
}
