import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Check, Eye, EyeOff, Mail, X } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { useAuth, useSiteSettings, type Me } from '@/lib/auth';
import { useForm } from '@/lib/useForm';
import { Alert, Button, Card, Checkbox, Field, Input, Spinner, cn } from '@/components/ui';

function AuthShell({ title, subtitle, children }: { title: string; subtitle?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <h1 className="text-center text-2xl font-bold">{title}</h1>
      {subtitle && <p className="mt-1 text-center text-sm text-slate-500">{subtitle}</p>}
      <Card className="mt-6">{children}</Card>
    </div>
  );
}

function PasswordInput({ id, value, onChange, invalid, autoComplete }: { id: string; value: string; onChange: (v: string) => void; invalid?: boolean; autoComplete?: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input id={id} type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} invalid={invalid} autoComplete={autoComplete} className="pr-10" maxLength={128} />
      <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-2 top-2 text-slate-400 hover:text-slate-600" aria-label={show ? 'Hide password' : 'Show password'}>
        {show ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
      </button>
    </div>
  );
}

const safeReturn = (u: string | null) => (u && u.startsWith('/') && !u.startsWith('//') ? u : null);

export function Login() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const qc = useQueryClient();
  const { setMe } = useAuth();
  const f = useForm({ identifier: '', password: '' });
  const [showResend, setShowResend] = useState(false);
  const returnUrl = safeReturn(params.get('returnUrl'));
  const m = useMutation({
    mutationFn: async () => (await api.post<Me>('/auth/login', f.values)).data,
    onSuccess: (me) => {
      nav(returnUrl ?? (me.isStaff ? '/admin' : '/dashboard'), { replace: true });
      setMe(me);
      void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
      toast.success(`Welcome back, ${me.user.firstName}!`);
    },
    onError: f.handleError,
  });
  return (
    <AuthShell title="Log in" subtitle="Use your email address or mobile number.">
      {returnUrl && <Alert tone="blue" className="mb-4">Please log in or register to continue.</Alert>}
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
        noValidate
      >
        {f.formError && <Alert tone="red">{f.formError}</Alert>}
        <Field label="Email or mobile number" htmlFor="identifier" error={f.errors.identifier} required>
          <Input id="identifier" autoComplete="username" value={f.values.identifier} onChange={(e) => f.set('identifier', e.target.value)} invalid={!!f.errors.identifier} autoFocus />
        </Field>
        <Field label="Password" htmlFor="password" error={f.errors.password} required>
          <PasswordInput id="password" value={f.values.password} onChange={(v) => f.set('password', v)} invalid={!!f.errors.password} autoComplete="current-password" />
        </Field>
        <div className="flex items-center justify-between text-sm">
          <Link to="/forgot-password" className="text-brand-700 hover:underline">Forgot password?</Link>
          <button type="button" className="text-slate-500 hover:underline" onClick={() => setShowResend((s) => !s)}>Didn&apos;t get setup email?</button>
        </div>
        <Button type="submit" className="w-full" loading={m.isPending} disabled={!f.values.identifier || !f.values.password}>Log in</Button>
      </form>
      {showResend && <ResendSetup />}
      <p className="mt-6 text-center text-sm text-slate-600">
        New here? <Link to="/register" className="font-medium text-brand-700 hover:underline">Create an account</Link>
      </p>
    </AuthShell>
  );
}

function ResendSetup({ defaultEmail = '' }: { defaultEmail?: string }) {
  const [email, setEmail] = useState(defaultEmail);
  const [done, setDone] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: async () => (await api.post<{ message: string }>('/auth/password/setup/resend', { email })).data,
    onSuccess: (d) => {
      setDone(d.message);
      setErr(null);
    },
    onError: (e) => setErr(e instanceof ApiError ? e.message : 'Failed'),
  });
  return (
    <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <p className="mb-2 text-sm font-medium">Resend password setup link</p>
      {done ? (
        <Alert tone="green">{done}</Alert>
      ) : (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
          <Input type="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email" />
          <Button type="submit" variant="secondary" loading={m.isPending} disabled={!email}>Send</Button>
        </form>
      )}
      {err && <p className="mt-2 text-sm text-red-600">{err}</p>}
    </div>
  );
}

export function Register() {
  const nav = useNavigate();
  const { data: site } = useSiteSettings();
  const f = useForm({ firstName: '', lastName: '', email: '', mobile: '', acceptTerms: false });
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: async () => (await api.post<{ emailMasked: string }>('/auth/register', f.values)).data,
    onSuccess: (d) => nav('/register/success', { state: { emailMasked: d.emailMasked } }),
    onError: (e) => {
      f.handleError(e);
      if (e instanceof ApiError && e.code === 'EMAIL_PENDING_ACTIVATION') setPendingEmail(f.values.email);
    },
  });
  if (site && !site['auth.registrationOpen']) {
    return (
      <AuthShell title="Registration closed">
        <Alert tone="amber">Registrations are temporarily closed. Please check back later.</Alert>
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Create your account" subtitle="No OTP needed – we'll email you a link to set your password.">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); m.mutate(); }} noValidate>
        {f.formError && <Alert tone="red">{f.formError}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="First name" htmlFor="firstName" error={f.errors.firstName} required>
            <Input id="firstName" autoComplete="given-name" value={f.values.firstName} onChange={(e) => f.set('firstName', e.target.value)} invalid={!!f.errors.firstName} maxLength={50} />
          </Field>
          <Field label="Last name" htmlFor="lastName" error={f.errors.lastName}>
            <Input id="lastName" autoComplete="family-name" value={f.values.lastName} onChange={(e) => f.set('lastName', e.target.value)} invalid={!!f.errors.lastName} maxLength={50} />
          </Field>
        </div>
        <Field label="Email address" htmlFor="email" error={f.errors.email} required>
          <Input id="email" type="email" autoComplete="email" value={f.values.email} onChange={(e) => f.set('email', e.target.value)} invalid={!!f.errors.email} maxLength={254} />
        </Field>
        <Field label="Mobile number" htmlFor="mobile" error={f.errors.mobile} hint="10-digit Indian mobile number, or international format starting with +" required>
          <Input id="mobile" type="tel" inputMode="tel" autoComplete="tel" value={f.values.mobile} onChange={(e) => f.set('mobile', e.target.value)} invalid={!!f.errors.mobile} maxLength={20} placeholder="98765 43210" />
        </Field>
        <Field error={f.errors.acceptTerms}>
          <Checkbox
            checked={f.values.acceptTerms}
            onChange={(v) => f.set('acceptTerms', v)}
            label={<>I agree to the <Link to="/terms" target="_blank" className="text-brand-700 underline">Terms</Link> and <Link to="/privacy" target="_blank" className="text-brand-700 underline">Privacy Policy</Link>.</>}
          />
        </Field>
        <Button type="submit" className="w-full" loading={m.isPending}>Register</Button>
      </form>
      {pendingEmail && <ResendSetup defaultEmail={pendingEmail} />}
      <p className="mt-6 text-center text-sm text-slate-600">
        Already registered? <Link to="/login" className="font-medium text-brand-700 hover:underline">Log in</Link>
      </p>
    </AuthShell>
  );
}

export function RegisterSuccess() {
  const loc = useLocation();
  const masked = (loc.state as { emailMasked?: string } | null)?.emailMasked;
  return (
    <AuthShell title="Check your email">
      <div className="flex flex-col items-center text-center">
        <Mail className="h-12 w-12 text-brand-700" aria-hidden />
        <p className="mt-3 text-sm text-slate-700">
          Your account has been created. We&apos;ve emailed a link to set your password{masked ? <> to <strong>{masked}</strong></> : ''}.
        </p>
        <p className="mt-2 text-xs text-slate-500">The link expires in 48 hours and can be used once. Check your spam folder if you don&apos;t see it.</p>
        <Button to="/login" variant="secondary" className="mt-4">Go to login</Button>
      </div>
      <ResendSetup />
    </AuthShell>
  );
}

export function ForgotPassword() {
  const f = useForm({ email: '' });
  const [sent, setSent] = useState<string | null>(null);
  const m = useMutation({ mutationFn: async () => (await api.post<{ message: string }>('/auth/password/forgot', f.values)).data, onSuccess: (d) => setSent(d.message), onError: f.handleError });
  return (
    <AuthShell title="Forgot password" subtitle="Enter your registered email to receive a reset link.">
      {sent ? (
        <div className="space-y-4">
          <Alert tone="green">{sent}</Alert>
          <p className="text-xs text-slate-500">The link is valid for 30 minutes.</p>
          <Button to="/login" variant="secondary" className="w-full">Back to login</Button>
        </div>
      ) : (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); m.mutate(); }} noValidate>
          {f.formError && <Alert tone="red">{f.formError}</Alert>}
          <Field label="Email address" htmlFor="email" error={f.errors.email} required>
            <Input id="email" type="email" autoComplete="email" value={f.values.email} onChange={(e) => f.set('email', e.target.value)} invalid={!!f.errors.email} autoFocus />
          </Field>
          <Button type="submit" className="w-full" loading={m.isPending} disabled={!f.values.email}>Send reset link</Button>
          <p className="text-center text-sm"><Link to="/login" className="text-brand-700 hover:underline">Back to login</Link></p>
        </form>
      )}
    </AuthShell>
  );
}

const RULES = [
  { test: (p: string) => p.length >= 8, label: 'At least 8 characters' },
  { test: (p: string) => /[A-Za-z]/.test(p), label: 'At least one letter' },
  { test: (p: string) => /\d/.test(p), label: 'At least one number' },
];

export function SetPassword({ mode }: { mode: 'setup' | 'reset' }) {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const nav = useNavigate();
  const f = useForm({ password: '', confirmPassword: '' });
  const base = mode === 'setup' ? '/auth/password/setup' : '/auth/password/reset';
  const check = useQuery({ queryKey: ['token', mode, token], queryFn: async () => (await api.post<{ firstName: string }>(`${base}/validate`, { token })).data, retry: false, enabled: !!token });
  const m = useMutation({
    mutationFn: async () => api.post(base, { token, ...f.values }),
    onSuccess: () => {
      toast.success(mode === 'setup' ? 'Password set. Your account is active – please log in.' : 'Password updated. Please log in.');
      nav('/login', { replace: true });
    },
    onError: f.handleError,
  });
  useEffect(() => {
    document.querySelector('meta[name="referrer"]')?.remove();
    const meta = document.createElement('meta');
    meta.name = 'referrer';
    meta.content = 'no-referrer';
    document.head.appendChild(meta);
  }, []);
  const title = mode === 'setup' ? 'Set your password' : 'Reset your password';
  if (!token) return <AuthShell title={title}><Alert tone="red">This link is invalid.</Alert></AuthShell>;
  if (check.isLoading) return <Spinner />;
  if (check.error) {
    const e = check.error as ApiError;
    return (
      <AuthShell title={title}>
        <Alert tone="red" title={e.message} />
        {e.code === 'TOKEN_USED' ? (
          <Button to="/login" className="w-full mt-4 block">Go to login</Button>
        ) : mode === 'setup' ? (
          <ResendSetup />
        ) : (
          <Button to="/forgot-password" variant="secondary" className="w-full mt-4 block">Request a new link</Button>
        )}
      </AuthShell>
    );
  }
  const pw = f.values.password;
  return (
    <AuthShell title={title} subtitle={`Hi ${check.data?.firstName}, choose a strong password.`}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); m.mutate(); }} noValidate>
        {f.formError && <Alert tone="red">{f.formError}</Alert>}
        <Field label="New password" htmlFor="password" error={f.errors.password} required>
          <PasswordInput id="password" value={pw} onChange={(v) => f.set('password', v)} invalid={!!f.errors.password} autoComplete="new-password" />
        </Field>
        <ul className="space-y-1 text-xs" aria-label="Password requirements">
          {RULES.map((r) => (
            <li key={r.label} className={cn('flex items-center gap-1', r.test(pw) ? 'text-emerald-700' : 'text-slate-500')}>
              {r.test(pw) ? <Check className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" />} {r.label}
            </li>
          ))}
        </ul>
        <Field label="Confirm password" htmlFor="confirmPassword" error={f.errors.confirmPassword} required>
          <PasswordInput id="confirmPassword" value={f.values.confirmPassword} onChange={(v) => f.set('confirmPassword', v)} invalid={!!f.errors.confirmPassword || (!!f.values.confirmPassword && f.values.confirmPassword !== pw)} autoComplete="new-password" />
        </Field>
        <Button type="submit" className="w-full" loading={m.isPending} disabled={!RULES.every((r) => r.test(pw)) || pw !== f.values.confirmPassword}>
          {mode === 'setup' ? 'Set password' : 'Reset password'}
        </Button>
      </form>
    </AuthShell>
  );
}
