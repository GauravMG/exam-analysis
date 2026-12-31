import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Plus } from 'lucide-react';
import { api, download } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useForm } from '@/lib/useForm';
import { fmtDateTime, fmtNum } from '@/lib/format';
import { Alert, Badge, Button, Card, Checkbox, ConfirmDialog, DataTable, ErrorState, Field, Input, KeyValue, Modal, PageHeader, Pagination, Spinner, StatusBadge } from '@/components/ui';
import { FilterBar, FilterSelect, SearchBox, useAction, useList } from './common';

interface UserRow {
  id: string;
  firstName: string;
  lastName: string | null;
  email: string;
  mobile: string;
  status: string;
  locked: boolean;
  roles: { id: string; code: string; name: string }[];
  lastLoginAt: string | null;
  createdAt: string;
}
interface Role {
  id: string;
  code: string;
  name: string;
  isSystem: boolean;
  userCount: number;
  permissions: string[];
  description: string | null;
}

export const useRoles = () => useQuery({ queryKey: ['roles'], queryFn: async () => (await api.get<Role[]>('/admin/roles')).data });

export function UsersPage() {
  const nav = useNavigate();
  const { can } = useAuth();
  const list = useList<UserRow>('users', '/admin/users');
  const roles = useRoles();
  const [creating, setCreating] = useState(false);
  return (
    <div>
      <PageHeader
        title="Users"
        subtitle="Candidates and staff accounts."
        actions={
          <>
            {can('report.export') && <Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={() => download(`/admin/users?format=csv&q=${encodeURIComponent(list.params.q ?? '')}&status=${list.params.status ?? ''}`)}>Export CSV</Button>}
            {can('user.create') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>Create user</Button>}
          </>
        }
      />
      <FilterBar>
        <SearchBox value={list.params.q ?? ''} onChange={(v) => list.set('q', v)} placeholder="Name, email or mobile" />
        <FilterSelect label="Status" value={list.params.status ?? ''} onChange={(v) => list.set('status', v)} options={[['ACTIVE', 'Active'], ['PENDING_ACTIVATION', 'Pending activation'], ['INACTIVE', 'Inactive'], ['LOCKED', 'Locked']]} />
        <FilterSelect label="Role" value={list.params.roleId ?? ''} onChange={(v) => list.set('roleId', v)} options={(roles.data ?? []).map((r) => [r.id, r.name])} />
        <FilterSelect label="Type" value={list.params.staff ?? ''} onChange={(v) => list.set('staff', v)} options={[['true', 'Staff'], ['false', 'Candidates']]} />
      </FilterBar>
      {list.error ? <ErrorState error={list.error} /> : (
        <>
          <DataTable
            loading={list.isLoading}
            rows={list.rows}
            onRowClick={(r) => nav(`/admin/users/${r.id}`)}
            columns={[
              { key: 'name', header: 'Name', render: (u) => <><p className="font-medium">{u.firstName} {u.lastName}</p><p className="text-xs text-slate-500">{u.email}</p></> },
              { key: 'mobile', header: 'Mobile', render: (u) => u.mobile },
              { key: 'roles', header: 'Roles', render: (u) => <div className="flex flex-wrap gap-1">{u.roles.filter((r) => r.code !== 'CANDIDATE').map((r) => <Badge key={r.id} tone="blue">{r.name}</Badge>)}{u.roles.every((r) => r.code === 'CANDIDATE') && <Badge>Candidate</Badge>}</div> },
              { key: 'status', header: 'Status', render: (u) => <div className="flex gap-1"><StatusBadge status={u.status} />{u.locked && <StatusBadge status="LOCKED" />}</div> },
              { key: 'login', header: 'Last login', render: (u) => fmtDateTime(u.lastLoginAt) },
              { key: 'created', header: 'Registered', render: (u) => fmtDateTime(u.createdAt) },
            ]}
          />
          <Pagination meta={list.meta} onPage={(p) => list.set('page', String(p))} />
        </>
      )}
      <CreateUserModal open={creating} onClose={() => setCreating(false)} roles={roles.data ?? []} />
    </div>
  );
}

function CreateUserModal({ open, onClose, roles }: { open: boolean; onClose: () => void; roles: Role[] }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const f = useForm({ firstName: '', lastName: '', email: '', mobile: '', roleIds: [] as string[], sendSetupEmail: true });
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      const r = await api.post<{ id: string }>('/admin/users', f.values);
      qc.invalidateQueries({ queryKey: ['users'] });
      onClose();
      f.reset();
      nav(`/admin/users/${r.data.id}`);
    } catch (e) {
      f.handleError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} onClose={onClose} title="Create user" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={submit}>Create</Button></>}>
      <div className="space-y-3">
        {f.formError && <Alert tone="red">{f.formError}</Alert>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="First name" error={f.errors.firstName} required><Input value={f.values.firstName} onChange={(e) => f.set('firstName', e.target.value)} /></Field>
          <Field label="Last name"><Input value={f.values.lastName} onChange={(e) => f.set('lastName', e.target.value)} /></Field>
        </div>
        <Field label="Email" error={f.errors.email} required><Input type="email" value={f.values.email} onChange={(e) => f.set('email', e.target.value)} /></Field>
        <Field label="Mobile" error={f.errors.mobile} required><Input value={f.values.mobile} onChange={(e) => f.set('mobile', e.target.value)} /></Field>
        <Field label="Roles" error={f.errors.roleIds} hint="Leave empty to create a candidate account.">
          <div className="grid gap-2 sm:grid-cols-2">
            {roles.filter((r) => r.code !== 'CANDIDATE').map((r) => (
              <Checkbox key={r.id} label={r.name} checked={f.values.roleIds.includes(r.id)} onChange={(v) => f.set('roleIds', v ? [...f.values.roleIds, r.id] : f.values.roleIds.filter((x) => x !== r.id))} />
            ))}
          </div>
        </Field>
        <Checkbox label="Send password setup email" checked={f.values.sendSetupEmail} onChange={(v) => f.set('sendSetupEmail', v)} />
      </div>
    </Modal>
  );
}

interface UserDetailData extends UserRow {
  termsAcceptedAt: string | null;
  deactivatedReason: string | null;
  failedLoginCount: number;
  sessions: { id: string; ip: string; userAgent: string; createdAt: string; lastSeenAt: string }[];
  attempts: { id: string; exam: { name: string; code: string }; attemptNumber: number; status: string; startedAt: string; submittedAt: string | null; obtainedMarks: number | null; maxMarks: number | null }[];
  orders: { id: string; orderNo: string; exam: string; status: string; total: number; createdAt: string }[];
}

export function UserDetail() {
  const { id = '' } = useParams();
  const { can, me } = useAuth();
  const q = useQuery({ queryKey: ['user', id], queryFn: async () => (await api.get<UserDetailData>(`/admin/users/${id}`)).data });
  const roles = useRoles();
  const f = useForm({ firstName: '', lastName: '', email: '', mobile: '' });
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<null | 'deactivate'>(null);
  const [roleIds, setRoleIds] = useState<string[] | null>(null);
  const inv = ['user', 'users'];
  const save = useAction(() => api.patch(`/admin/users/${id}`, f.values), { success: 'User updated', invalidate: inv, onSuccess: () => setEditing(false) });
  const deactivate = useAction((reason: string) => api.post(`/admin/users/${id}/deactivate`, { reason }), { success: 'User deactivated', invalidate: inv, onSuccess: () => setConfirm(null) });
  const activate = useAction(() => api.post(`/admin/users/${id}/activate`), { success: 'User activated', invalidate: inv });
  const unlock = useAction(() => api.post(`/admin/users/${id}/unlock`), { success: 'Account unlocked', invalidate: inv });
  const resend = useAction(() => api.post(`/admin/users/${id}/resend-setup`), { success: 'Setup email sent' });
  const revoke = useAction(() => api.post(`/admin/users/${id}/revoke-sessions`), { success: 'All sessions revoked', invalidate: inv });
  const saveRoles = useAction(() => api.put(`/admin/users/${id}/roles`, { roleIds: roleIds ?? [] }), { success: 'Roles updated', invalidate: inv, onSuccess: () => setRoleIds(null) });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} />;
  const u = q.data!;
  const currentRoleIds = roleIds ?? u.roles.map((r) => r.id);
  return (
    <div className="space-y-6">
      <PageHeader
        back={<Link to="/admin/users" className="text-sm text-brand-700 hover:underline">← Users</Link>}
        title={`${u.firstName} ${u.lastName ?? ''}`}
        subtitle={u.email}
        actions={
          <>
            {can('user.update') && u.locked && <Button variant="secondary" loading={unlock.isPending} onClick={() => unlock.mutate()}>Unlock</Button>}
            {can('user.update') && u.status === 'PENDING_ACTIVATION' && <Button variant="secondary" loading={resend.isPending} onClick={() => resend.mutate()}>Resend setup email</Button>}
            {can('user.update') && <Button variant="secondary" loading={revoke.isPending} onClick={() => revoke.mutate()}>Revoke sessions</Button>}
            {can('user.deactivate') && u.id !== me?.user.id && (u.status === 'INACTIVE' ? <Button variant="success" loading={activate.isPending} onClick={() => activate.mutate()}>Activate</Button> : <Button variant="danger" onClick={() => setConfirm('deactivate')}>Deactivate</Button>)}
          </>
        }
      />
      {u.status === 'INACTIVE' && u.deactivatedReason && <Alert tone="red" title="Deactivated">{u.deactivatedReason}</Alert>}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Profile" actions={can('user.update') && !editing && <Button size="sm" variant="secondary" onClick={() => { f.reset({ firstName: u.firstName, lastName: u.lastName ?? '', email: u.email, mobile: u.mobile }); setEditing(true); }}>Edit</Button>}>
          {editing ? (
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined, { onError: f.handleError }); }}>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="First name" error={f.errors.firstName}><Input value={f.values.firstName} onChange={(e) => f.set('firstName', e.target.value)} /></Field>
                <Field label="Last name"><Input value={f.values.lastName} onChange={(e) => f.set('lastName', e.target.value)} /></Field>
              </div>
              <Field label="Email" error={f.errors.email}><Input value={f.values.email} onChange={(e) => f.set('email', e.target.value)} /></Field>
              <Field label="Mobile" error={f.errors.mobile}><Input value={f.values.mobile} onChange={(e) => f.set('mobile', e.target.value)} /></Field>
              <div className="flex gap-2"><Button type="submit" loading={save.isPending}>Save</Button><Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button></div>
            </form>
          ) : (
            <KeyValue
              items={[
                ['Mobile', u.mobile],
                ['Status', <span className="flex gap-1"><StatusBadge status={u.status} />{u.locked && <StatusBadge status="LOCKED" />}</span>],
                ['Registered', fmtDateTime(u.createdAt)],
                ['Last login', fmtDateTime(u.lastLoginAt)],
                ['Terms accepted', fmtDateTime(u.termsAcceptedAt)],
                ['Failed logins', u.failedLoginCount],
              ]}
            />
          )}
        </Card>
        <Card title="Roles" actions={can('user.assign_roles') && roleIds && <Button size="sm" loading={saveRoles.isPending} onClick={() => saveRoles.mutate()}>Save roles</Button>}>
          <div className="grid gap-2 sm:grid-cols-2">
            {roles.data?.map((r) => (
              <Checkbox
                key={r.id}
                label={r.name}
                description={r.description ?? undefined}
                checked={currentRoleIds.includes(r.id)}
                disabled={!can('user.assign_roles') || r.code === 'CANDIDATE'}
                onChange={(v) => setRoleIds(v ? [...currentRoleIds, r.id] : currentRoleIds.filter((x) => x !== r.id))}
              />
            ))}
          </div>
        </Card>
      </div>
      <Card title="Attempts" padded={false}>
        <DataTable
          rows={u.attempts}
          empty="No attempts."
          columns={[
            { key: 'exam', header: 'Exam', render: (a) => <Link to={`/admin/attempts/${a.id}`} className="font-medium hover:text-brand-700">{a.exam.name}</Link> },
            { key: 'n', header: '#', render: (a) => a.attemptNumber },
            { key: 'status', header: 'Status', render: (a) => <StatusBadge status={a.status} /> },
            { key: 'started', header: 'Started', render: (a) => fmtDateTime(a.startedAt) },
            { key: 'score', header: 'Score', render: (a) => (a.obtainedMarks === null ? '—' : `${fmtNum(a.obtainedMarks)}/${fmtNum(a.maxMarks)}`) },
          ]}
        />
      </Card>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Active sessions" padded={false}>
          <DataTable rows={u.sessions} empty="No active sessions." columns={[{ key: 'ua', header: 'Device', render: (s) => <span className="line-clamp-1 text-xs">{s.userAgent}</span> }, { key: 'ip', header: 'IP', render: (s) => s.ip }, { key: 'seen', header: 'Last seen', render: (s) => fmtDateTime(s.lastSeenAt) }]} />
        </Card>
        <Card title="Orders" padded={false}>
          <DataTable rows={u.orders} empty="No orders." columns={[{ key: 'no', header: 'Order', render: (o) => <Link to={`/admin/orders/${o.id}`} className="hover:text-brand-700">{o.orderNo}</Link> }, { key: 'exam', header: 'Exam', render: (o) => o.exam }, { key: 'status', header: 'Status', render: (o) => <StatusBadge status={o.status} /> }, { key: 'total', header: 'Total', render: (o) => o.total }]} />
        </Card>
      </div>
      <ConfirmDialog open={confirm === 'deactivate'} onClose={() => setConfirm(null)} onConfirm={(r) => deactivate.mutate(r)} title="Deactivate user" message="The user will be signed out of all devices and cannot log in until reactivated." requireReason="Reason" tone="danger" confirmLabel="Deactivate" loading={deactivate.isPending} />
    </div>
  );
}
