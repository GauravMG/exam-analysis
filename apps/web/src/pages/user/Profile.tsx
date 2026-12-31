import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useForm } from '@/lib/useForm';
import { fmtDate, fmtDateTime } from '@/lib/format';
import { Alert, Badge, Button, Card, Field, Input, PageHeader, Spinner } from '@/components/ui';

interface Profile {
  firstName: string;
  lastName: string | null;
  email: string;
  mobile: string;
  createdAt: string;
  lastLoginAt: string | null;
}

export default function ProfilePage() {
  const qc = useQueryClient();
  const nav = useNavigate();
  const { logout, refresh } = useAuth();
  const q = useQuery({ queryKey: ['profile'], queryFn: async () => (await api.get<Profile>('/me/profile')).data });
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: async () => (await api.get<{ id: string; ip: string; userAgent: string; lastSeenAt: string; current: boolean }[]>('/me/sessions')).data });
  const f = useForm({ firstName: '', lastName: '', mobile: '' });
  const pw = useForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
  useEffect(() => {
    if (q.data) f.reset({ firstName: q.data.firstName, lastName: q.data.lastName ?? '', mobile: q.data.mobile });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.data]);
  const save = useMutation({
    mutationFn: () => api.patch('/me/profile', f.values),
    onSuccess: () => {
      toast.success('Profile updated');
      qc.invalidateQueries({ queryKey: ['profile'] });
      void refresh();
    },
    onError: f.handleError,
  });
  const change = useMutation({
    mutationFn: () => api.post('/me/password', pw.values),
    onSuccess: () => {
      toast.success('Password changed. Other devices have been signed out.');
      pw.reset();
      qc.invalidateQueries({ queryKey: ['sessions'] });
    },
    onError: (e) => {
      pw.handleError(e);
      const fe = (e as { fieldErrors?: Record<string, string> }).fieldErrors;
      if (fe?.password) pw.setErrors({ ...fe, newPassword: fe.password });
    },
  });
  const logoutAll = useMutation({
    mutationFn: () => api.post('/auth/logout-all'),
    onSuccess: async () => {
      await logout();
      nav('/login');
    },
  });
  if (q.isLoading) return <Spinner />;
  return (
    <div className="space-y-6">
      <PageHeader title="Profile & security" subtitle={`Member since ${fmtDate(q.data?.createdAt)}`} />
      <Card title="Personal details">
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }} noValidate>
          {f.formError && <Alert tone="red" className="sm:col-span-2">{f.formError}</Alert>}
          <Field label="First name" error={f.errors.firstName} required><Input value={f.values.firstName} onChange={(e) => f.set('firstName', e.target.value)} invalid={!!f.errors.firstName} /></Field>
          <Field label="Last name" error={f.errors.lastName}><Input value={f.values.lastName} onChange={(e) => f.set('lastName', e.target.value)} /></Field>
          <Field label="Email" hint="Contact support to change your email address."><Input value={q.data?.email ?? ''} disabled /></Field>
          <Field label="Mobile" error={f.errors.mobile} required><Input value={f.values.mobile} onChange={(e) => f.set('mobile', e.target.value)} invalid={!!f.errors.mobile} /></Field>
          <div className="sm:col-span-2"><Button type="submit" loading={save.isPending}>Save changes</Button></div>
        </form>
      </Card>
      <Card title="Change password">
        <form className="grid gap-4 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); change.mutate(); }} noValidate>
          {pw.formError && <Alert tone="red" className="sm:col-span-3">{pw.formError}</Alert>}
          <Field label="Current password" error={pw.errors.currentPassword} required><Input type="password" autoComplete="current-password" value={pw.values.currentPassword} onChange={(e) => pw.set('currentPassword', e.target.value)} invalid={!!pw.errors.currentPassword} /></Field>
          <Field label="New password" error={pw.errors.newPassword ?? pw.errors.password} hint="8+ characters with a letter and a number" required><Input type="password" autoComplete="new-password" value={pw.values.newPassword} onChange={(e) => pw.set('newPassword', e.target.value)} /></Field>
          <Field label="Confirm new password" error={pw.errors.confirmPassword} required><Input type="password" autoComplete="new-password" value={pw.values.confirmPassword} onChange={(e) => pw.set('confirmPassword', e.target.value)} /></Field>
          <div className="sm:col-span-3"><Button type="submit" loading={change.isPending} disabled={!pw.values.currentPassword || !pw.values.newPassword}>Update password</Button></div>
        </form>
      </Card>
      <Card title="Active sessions" actions={<Button variant="danger" size="sm" loading={logoutAll.isPending} onClick={() => logoutAll.mutate()}>Log out of all devices</Button>}>
        <ul className="divide-y divide-slate-100 text-sm">
          {sessions.data?.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0 truncate text-slate-600">{s.userAgent ?? 'Unknown device'} · {s.ip}</span>
              <span className="shrink-0 text-xs text-slate-500">{s.current ? <Badge tone="green">This device</Badge> : `Last seen ${fmtDateTime(s.lastSeenAt)}`}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
