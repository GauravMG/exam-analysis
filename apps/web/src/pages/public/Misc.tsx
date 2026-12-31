import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { BadgeCheck, ShieldAlert } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { useAuth, useSiteSettings } from '@/lib/auth';
import { useForm } from '@/lib/useForm';
import { fmtDate, fmtNum } from '@/lib/format';
import { Alert, Button, Card, Field, Input, Spinner, Textarea } from '@/components/ui';
import { Markdown } from '@/components/Markdown';

export function Contact() {
  const { me } = useAuth();
  const { data: site } = useSiteSettings();
  const f = useForm({ name: me ? `${me.user.firstName} ${me.user.lastName ?? ''}`.trim() : '', email: me?.user.email ?? '', subject: '', message: '' });
  const [done, setDone] = useState(false);
  const m = useMutation({ mutationFn: () => api.post('/contact', f.values), onSuccess: () => setDone(true), onError: f.handleError });
  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <h1 className="text-2xl font-bold">Contact & support</h1>
      <p className="mt-1 text-sm text-slate-500">Questions about an exam, your account or a payment? Write to us{site ? <> or email <a className="text-brand-700" href={`mailto:${site['site.supportEmail']}`}>{site['site.supportEmail']}</a></> : ''}.</p>
      <Card className="mt-6">
        {done ? (
          <Alert tone="green" title="Thanks for reaching out!">We&apos;ve received your message and will reply within 2 business days.</Alert>
        ) : (
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); m.mutate(); }} noValidate>
            {f.formError && <Alert tone="red">{f.formError}</Alert>}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Name" htmlFor="name" error={f.errors.name} required><Input id="name" value={f.values.name} onChange={(e) => f.set('name', e.target.value)} invalid={!!f.errors.name} /></Field>
              <Field label="Email" htmlFor="email" error={f.errors.email} required><Input id="email" type="email" value={f.values.email} onChange={(e) => f.set('email', e.target.value)} invalid={!!f.errors.email} /></Field>
            </div>
            <Field label="Subject" htmlFor="subject" error={f.errors.subject} required><Input id="subject" value={f.values.subject} onChange={(e) => f.set('subject', e.target.value)} invalid={!!f.errors.subject} maxLength={150} /></Field>
            <Field label="Message" htmlFor="message" error={f.errors.message} hint={`${f.values.message.length}/2000 (minimum 20 characters)`} required>
              <Textarea id="message" rows={6} value={f.values.message} onChange={(e) => f.set('message', e.target.value)} invalid={!!f.errors.message} maxLength={2000} />
            </Field>
            <Button type="submit" loading={m.isPending}>Send message</Button>
          </form>
        )}
      </Card>
    </div>
  );
}

export function Legal({ kind }: { kind: 'terms' | 'privacy' }) {
  const { data, isLoading } = useSiteSettings();
  if (isLoading) return <Spinner />;
  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <Card>
        <Markdown>{data?.[kind === 'terms' ? 'legal.terms' : 'legal.privacy'] ?? ''}</Markdown>
      </Card>
    </div>
  );
}

interface VerifyData {
  certificateNo: string;
  status: 'ISSUED' | 'REVOKED';
  recipientName: string;
  examName: string;
  issuedAt: string;
  revokedAt: string | null;
  score: { obtainedMarks: number; maxMarks: number; percentage: number } | null;
}

export function Verify() {
  const { code = '' } = useParams();
  const nav = useNavigate();
  const [input, setInput] = useState(code);
  const q = useQuery({ queryKey: ['verify', code], queryFn: async () => (await api.get<VerifyData>(`/certificates/verify/${encodeURIComponent(code)}`)).data, enabled: !!code, retry: false });
  return (
    <div className="mx-auto max-w-xl px-4 py-10">
      <h1 className="text-2xl font-bold">Verify a certificate</h1>
      <p className="mt-1 text-sm text-slate-500">Enter the verification code or certificate ID printed on the certificate.</p>
      <form className="mt-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (input.trim()) nav(`/verify/${input.trim().toUpperCase()}`); }}>
        <Input value={input} onChange={(e) => setInput(e.target.value)} placeholder="e.g. K7PX2M9QRT" aria-label="Verification code" maxLength={40} />
        <Button type="submit">Verify</Button>
      </form>
      <div className="mt-6">
        {q.isLoading && <Spinner label="Verifying…" />}
        {q.error && <Alert tone="red">{(q.error as ApiError).status === 404 ? 'No certificate found for this code.' : (q.error as Error).message}</Alert>}
        {q.data && (
          <Card>
            <div className="flex items-center gap-3">
              {q.data.status === 'ISSUED' ? <BadgeCheck className="h-10 w-10 text-emerald-600" aria-hidden /> : <ShieldAlert className="h-10 w-10 text-red-600" aria-hidden />}
              <div>
                <p className="text-lg font-semibold">{q.data.status === 'ISSUED' ? 'Valid certificate' : 'Revoked certificate'}</p>
                <p className="text-sm text-slate-500">{q.data.certificateNo}</p>
              </div>
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
              <dt className="text-slate-500">Awarded to</dt><dd className="font-medium">{q.data.recipientName}</dd>
              <dt className="text-slate-500">Exam</dt><dd className="font-medium">{q.data.examName}</dd>
              <dt className="text-slate-500">Issued on</dt><dd className="font-medium">{fmtDate(q.data.issuedAt)}</dd>
              {q.data.score && (<><dt className="text-slate-500">Score</dt><dd className="font-medium">{fmtNum(q.data.score.obtainedMarks)} / {fmtNum(q.data.score.maxMarks)} ({fmtNum(q.data.score.percentage)}%)</dd></>)}
              {q.data.revokedAt && (<><dt className="text-slate-500">Revoked on</dt><dd className="font-medium text-red-700">{fmtDate(q.data.revokedAt)}</dd></>)}
            </dl>
          </Card>
        )}
      </div>
    </div>
  );
}

export function NotFound() {
  return (
    <div className="mx-auto max-w-lg px-4 py-20 text-center">
      <p className="text-5xl font-bold text-brand-700">404</p>
      <h1 className="mt-2 text-xl font-semibold">Page not found</h1>
      <p className="mt-1 text-sm text-slate-500">The page you&apos;re looking for doesn&apos;t exist.</p>
      <Button to="/exams" className="mt-4 inline-block">Browse exams</Button>
    </div>
  );
}
