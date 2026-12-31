import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, BookOpen, ChevronLeft, ChevronRight, Clock, CloudOff, Grid3x3, Loader2, Maximize, MonitorSmartphone, Save, Send, Wifi } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { fmtDuration } from '@/lib/format';
import { Alert, Button, Field, Input, Modal, Spinner, cn } from '@/components/ui';
import { Markdown } from '@/components/Markdown';
import { useAuth } from '@/lib/auth';
import { PaletteButton, PaletteLegend } from './Palette';
import { QuestionView } from './QuestionView';
import { paletteState, type PaletteState } from './types';
import { useEngine } from './useEngine';

export default function ExamEngine() {
  const { attemptId = '' } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const onFinished = useCallback(
    ({ notice }: { notice?: string }) => {
      qc.invalidateQueries();
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      nav(`/results/${attemptId}`, { replace: true, state: { notice } });
    },
    [attemptId, nav, qc],
  );
  const e = useEngine(attemptId, onFinished);
  const [index, setIndex] = useState(0);
  const [sectionKey, setSectionKey] = useState<string | null>(null);
  const [showSubmit, setShowSubmit] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [passageOpen, setPassageOpen] = useState(true);
  const [remaining, setRemaining] = useState<number>(0);
  const [fsRequired, setFsRequired] = useState(false);
  const [tabWarning, setTabWarning] = useState<string | null>(null);
  const firedWarnings = useRef<Set<number> | null>(null);
  const autoSubmitted = useRef(false);

  const p = e.payload;
  const questions = useMemo(() => p?.questions ?? [], [p]);
  const q = questions[index];

  // Navigate → mark visited, accrue time
  useEffect(() => {
    if (q && e.status === 'ready') {
      e.setCurrent(q.id);
      setSectionKey(q.sectionKey);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q?.id, e.status]);

  // ── Timer ──
  useEffect(() => {
    if (!p || !e.deadline) return;
    if (!firedWarnings.current) {
      const left = (e.deadline - e.now()) / 1000;
      firedWarnings.current = new Set(p.settings.timerWarnings.filter((m) => left <= m * 60));
    }
    const tick = () => {
      const left = Math.max(0, Math.floor((e.deadline - e.now()) / 1000));
      setRemaining(left);
      for (const m of [...p.settings.timerWarnings, 1]) {
        if (left <= m * 60 && left > 0 && !firedWarnings.current!.has(m)) {
          firedWarnings.current!.add(m);
          toast.warning(`${m} minute${m === 1 ? '' : 's'} remaining`, { description: 'Your exam will be submitted automatically when the timer reaches zero.', duration: 8000 });
        }
      }
      if (left <= 0 && !autoSubmitted.current && e.status === 'ready') {
        autoSubmitted.current = true;
        toast.info("Time's up! Submitting your exam…");
        void e.submit('AUTO_TIMEOUT');
      }
    };
    tick();
    const t = window.setInterval(tick, 500);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p, e.deadline, e.status]);

  // ── Security deterrents (PRD §33.2) ──
  const security = p?.settings.security;
  useEffect(() => {
    if (!security || e.status !== 'ready') return;
    const onVis = async () => {
      if (document.visibilityState === 'hidden' && security.detectTabSwitch) {
        const r = await e.postEvent('TAB_SWITCH');
        if (r && !r.autoSubmitted) setTabWarning(r.limit ? `You switched away from the exam (${r.tabSwitchCount}/${r.limit}). The exam will be submitted automatically if you exceed the limit.` : 'You switched away from the exam window. This has been recorded.');
      }
    };
    const block = (type: string) => (ev: Event) => {
      if (!security.blockCopyPaste) return;
      const target = ev.target as HTMLElement;
      if (type === 'PASTE_BLOCKED' && target?.tagName === 'INPUT') return; // allow typing answers
      ev.preventDefault();
      void e.postEvent(type);
    };
    const onCopy = block('COPY_BLOCKED');
    const onCut = block('COPY_BLOCKED');
    const onPaste = block('PASTE_BLOCKED');
    const onCtx = block('CONTEXT_MENU_BLOCKED');
    const onFs = () => {
      if (security.fullScreen === 'PROMPT' && !document.fullscreenElement) {
        setFsRequired(true);
        void e.postEvent('FULLSCREEN_EXIT');
      }
    };
    document.addEventListener('visibilitychange', onVis);
    document.addEventListener('copy', onCopy);
    document.addEventListener('cut', onCut);
    document.addEventListener('paste', onPaste);
    document.addEventListener('contextmenu', onCtx);
    document.addEventListener('fullscreenchange', onFs);
    if (security.fullScreen === 'PROMPT' && !document.fullscreenElement && document.fullscreenEnabled) setFsRequired(true);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('cut', onCut);
      document.removeEventListener('paste', onPaste);
      document.removeEventListener('contextmenu', onCtx);
      document.removeEventListener('fullscreenchange', onFs);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [security, e.status]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (e.status !== 'ready' || showSubmit) return;
      const t = ev.target as HTMLElement;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) return;
      if (ev.key === 'ArrowRight') setIndex((i) => Math.min(i + 1, questions.length - 1));
      if (ev.key === 'ArrowLeft') setIndex((i) => Math.max(i - 1, 0));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [e.status, questions.length, showSubmit]);

  const counts = useMemo(() => {
    const c: Record<PaletteState, number> = { NOT_VISITED: 0, NOT_ANSWERED: 0, ANSWERED: 0, MARKED: 0, ANSWERED_MARKED: 0 };
    for (const x of questions) {
      const s = e.states[x.id];
      if (s) c[paletteState(s)]++;
    }
    return c;
  }, [questions, e.states]);

  if (e.status === 'loading' || (!p && e.status !== 'error')) return <Spinner label="Loading your exam…" className="min-h-screen" />;
  if (e.status === 'error' || !p)
    return (
      <div className="mx-auto max-w-md px-4 py-20 text-center">
        <AlertTriangle className="mx-auto h-10 w-10 text-red-500" />
        <p className="mt-3 font-medium">{e.error ?? 'Unable to load the exam.'}</p>
        <Button className="mt-4" onClick={() => window.location.reload()}>Retry</Button>
      </div>
    );

  const st = q ? e.states[q.id] : null;
  const sectionQuestions = (key: string) => questions.map((x, i) => ({ x, i })).filter(({ x }) => x.sectionKey === key);
  const go = (i: number) => {
    setIndex(Math.max(0, Math.min(questions.length - 1, i)));
    setPaletteOpen(false);
  };
  const locked = e.status !== 'ready';
  const answered = counts.ANSWERED + counts.ANSWERED_MARKED;
  const marked = counts.MARKED + counts.ANSWERED_MARKED;
  const timerTone = remaining <= 300 ? 'bg-red-600 text-white' : remaining <= 600 ? 'bg-amber-400 text-amber-950' : 'bg-slate-900 text-white';
  const currentSection = p.sections.find((s) => s.key === (sectionKey ?? q?.sectionKey));

  const palette = (
    <div className="space-y-4">
      <PaletteLegend counts={counts} compact />
      {p.sections.map((s) => (
        <div key={s.key}>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{s.name}</p>
          <div className="grid grid-cols-5 gap-2">
            {sectionQuestions(s.key).map(({ x, i }) => (
              <PaletteButton key={x.id} n={x.number} state={paletteState(e.states[x.id] ?? x.state)} current={i === index} onClick={() => go(i)} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <div className={cn('flex h-[100dvh] flex-col bg-slate-100', security?.blockCopyPaste && 'no-select')}>
      {/* Header */}
      <header className="flex items-center gap-3 border-b border-slate-200 bg-white px-3 py-2 sm:px-4">
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-sm font-semibold sm:text-base">{p.attempt.exam.name}</h1>
          <p className="hidden text-xs text-slate-500 sm:block">Attempt #{p.attempt.attemptNumber} · {questions.length} questions</p>
        </div>
        <SyncIndicator status={e.sync} online={e.online} pending={e.pendingCount} />
        <div className={cn('flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-mono text-base font-bold tabular-nums sm:text-lg', timerTone)} role="timer" aria-live="off" aria-label={`Time remaining ${fmtDuration(remaining)}`}>
          <Clock className="h-4 w-4" aria-hidden /> {fmtDuration(remaining)}
        </div>
        <Button variant="success" size="sm" className="hidden sm:inline-flex" icon={<Send className="h-4 w-4" />} onClick={() => setShowSubmit(true)} disabled={locked}>
          Submit
        </Button>
      </header>

      {!e.online && (
        <div className="flex items-center gap-2 bg-red-600 px-4 py-2 text-sm text-white" role="alert">
          <CloudOff className="h-4 w-4" /> You are offline. Keep answering – your answers are stored on this device and will sync when you reconnect. The timer keeps running.
        </div>
      )}
      {tabWarning && (
        <div className="flex items-center justify-between gap-2 bg-amber-100 px-4 py-2 text-sm text-amber-900">
          <span>{tabWarning}</span>
          <button className="font-medium underline" onClick={() => setTabWarning(null)}>Dismiss</button>
        </div>
      )}
      {e.error && (
        <div className="flex items-center justify-between gap-2 bg-amber-100 px-4 py-2 text-sm text-amber-900">
          <span>{e.error}</span>
          <button className="font-medium underline" onClick={() => e.setError(null)}>Dismiss</button>
        </div>
      )}

      {/* Section tabs */}
      <nav className="flex gap-1 overflow-x-auto border-b border-slate-200 bg-white px-2" aria-label="Sections">
        {p.sections.map((s) => {
          const first = questions.findIndex((x) => x.sectionKey === s.key);
          const sq = sectionQuestions(s.key);
          const done = sq.filter(({ x }) => ['ANSWERED', 'ANSWERED_MARKED'].includes(paletteState(e.states[x.id] ?? x.state))).length;
          return (
            <button key={s.key} onClick={() => go(first)} className={cn('whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium', currentSection?.key === s.key ? 'border-brand-700 text-brand-700' : 'border-transparent text-slate-600 hover:text-slate-900')}>
              {s.name} <span className="ml-1 text-xs text-slate-400">{done}/{sq.length}</span>
            </button>
          );
        })}
      </nav>

      <div className="flex min-h-0 flex-1">
        {/* Question area */}
        <main className="flex min-w-0 flex-1 flex-col">
          {q && st && (
            <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
              {q.passage && (
                <section className={cn('border-b border-slate-200 bg-white lg:w-1/2 lg:border-b-0 lg:border-r', 'overflow-y-auto')} aria-label="Passage">
                  <button className="flex w-full items-center justify-between px-4 py-2 text-left text-sm font-semibold lg:cursor-default" onClick={() => setPassageOpen((o) => !o)}>
                    <span className="flex items-center gap-2"><BookOpen className="h-4 w-4" /> {q.passage.title ?? 'Passage'}</span>
                    <span className="text-xs text-brand-700 lg:hidden">{passageOpen ? 'Hide' : 'Show'}</span>
                  </button>
                  <div className={cn('px-4 pb-4', !passageOpen && 'hidden lg:block')}>
                    <Markdown>{q.passage.body}</Markdown>
                  </div>
                </section>
              )}
              <section className="min-h-0 flex-1 overflow-y-auto bg-white p-4 sm:p-6">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <h2 className="text-base font-semibold">Question {q.number}</h2>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="rounded bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">+{q.marks}</span>
                    {q.negativeMarks > 0 && <span className="rounded bg-red-50 px-2 py-0.5 font-medium text-red-700">−{q.negativeMarks}</span>}
                    {q.partialAllowed && <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-600">Partial marking</span>}
                  </div>
                </div>
                <fieldset disabled={locked}>
                  <QuestionView q={q} response={st.response} onChange={(r, o) => e.update(q.id, { response: r }, o)} onMediaError={(id) => void e.postEvent('MEDIA_ERROR', { mediaId: id, questionNumber: q.number })} />
                </fieldset>
              </section>
            </div>
          )}
          {/* Action bar */}
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 bg-white px-3 py-2 sm:px-4">
            <Button variant="secondary" size="sm" onClick={() => go(index - 1)} disabled={index === 0} icon={<ChevronLeft className="h-4 w-4" />}>
              <span className="hidden sm:inline">Previous</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={locked}
              onClick={() => {
                if (!q) return;
                e.update(q.id, { markedForReview: !st?.markedForReview });
                if (!st?.markedForReview) go(index + 1);
              }}
            >
              {st?.markedForReview ? 'Unmark review' : 'Mark for Review & Next'}
            </Button>
            <Button variant="ghost" size="sm" disabled={locked || !st?.response} onClick={() => q && e.update(q.id, { response: null })}>
              Clear Response
            </Button>
            <div className="ml-auto flex gap-2">
              <Button variant="secondary" size="sm" className="lg:hidden" onClick={() => setPaletteOpen(true)} icon={<Grid3x3 className="h-4 w-4" />}>
                {answered}/{questions.length}
              </Button>
              <Button size="sm" disabled={locked} onClick={() => { void e.flush(); if (index < questions.length - 1) go(index + 1); else setShowSubmit(true); }} icon={<Save className="h-4 w-4" />}>
                {index < questions.length - 1 ? 'Save & Next' : 'Save & Finish'}
                {index < questions.length - 1 && <ChevronRight className="h-4 w-4" />}
              </Button>
              <Button variant="success" size="sm" className="sm:hidden" onClick={() => setShowSubmit(true)} disabled={locked} aria-label="Submit exam" icon={<Send className="h-4 w-4" />} />
            </div>
          </div>
        </main>

        {/* Palette (desktop) */}
        <aside className="hidden w-80 shrink-0 overflow-y-auto border-l border-slate-200 bg-white p-4 lg:block" aria-label="Question palette">
          {palette}
          <Button variant="success" className="mt-6 w-full" onClick={() => setShowSubmit(true)} disabled={locked} icon={<Send className="h-4 w-4" />}>
            Submit Exam
          </Button>
        </aside>
      </div>

      {/* Palette drawer (mobile/tablet) */}
      {paletteOpen && (
        <div className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden" onClick={() => setPaletteOpen(false)}>
          <div className="absolute bottom-0 left-0 right-0 max-h-[80vh] overflow-y-auto rounded-t-2xl bg-white p-5" onClick={(ev) => ev.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-semibold">Question palette</h2>
              <Button variant="ghost" size="sm" onClick={() => setPaletteOpen(false)}>Close</Button>
            </div>
            {palette}
          </div>
        </div>
      )}

      {/* Submit confirmation */}
      <Modal
        open={showSubmit && e.status === 'ready'}
        onClose={() => setShowSubmit(false)}
        title="Submit exam?"
        footer={
          <>
            <Button variant="secondary" onClick={() => setShowSubmit(false)}>Return to Exam</Button>
            <Button variant="success" onClick={() => { setShowSubmit(false); void e.submit('MANUAL'); }}>Submit</Button>
          </>
        }
      >
        <p className="text-sm text-slate-700">
          You have attempted <strong>{answered}</strong> of <strong>{questions.length}</strong> questions. Are you sure you want to submit? You cannot change your answers after submitting.
        </p>
        <ul className="mt-4 grid grid-cols-2 gap-2 text-sm">
          <li className="rounded-lg bg-emerald-50 p-2">Answered: <strong>{counts.ANSWERED}</strong></li>
          <li className="rounded-lg bg-violet-50 p-2">Answered & marked: <strong>{counts.ANSWERED_MARKED}</strong></li>
          <li className="rounded-lg bg-red-50 p-2">Not answered: <strong>{counts.NOT_ANSWERED}</strong></li>
          <li className="rounded-lg bg-violet-50 p-2">Marked (no answer): <strong>{counts.MARKED}</strong></li>
          <li className="col-span-2 rounded-lg bg-slate-50 p-2">Not visited: <strong>{counts.NOT_VISITED}</strong></li>
        </ul>
        {questions.length - answered > 0 && <Alert tone="amber" className="mt-3">{questions.length - answered} question(s) are unanswered.</Alert>}
        {marked > 0 && <Alert tone="blue" className="mt-2">{marked} question(s) are marked for review. Answered questions that are marked will still be evaluated.</Alert>}
        {e.pendingCount > 0 && <Alert tone="amber" className="mt-2">{e.pendingCount} change(s) are not yet saved; they will be sent with your submission.</Alert>}
      </Modal>

      {/* Submitting overlay */}
      {e.status === 'submitting' && (
        <Overlay>
          <Loader2 className="h-10 w-10 animate-spin text-brand-700" />
          <p className="mt-3 font-medium">Submitting your exam… please do not close this window.</p>
        </Overlay>
      )}
      {e.status === 'submit-failed' && (
        <Overlay>
          <AlertTriangle className="h-10 w-10 text-amber-500" />
          <p className="mt-3 max-w-md text-center font-medium">We couldn&apos;t confirm your submission. Your saved answers are safe and the exam will be submitted automatically when time ends.</p>
          <div className="mt-4 flex gap-2">
            <Button onClick={e.retrySubmit}>Retry submit</Button>
            <Button variant="secondary" onClick={() => nav('/dashboard')}>Go to dashboard</Button>
          </div>
        </Overlay>
      )}
      {e.status === 'replaced' && (
        <Overlay>
          <MonitorSmartphone className="h-10 w-10 text-brand-700" />
          <p className="mt-3 max-w-md text-center font-medium">This exam is open in another window or device.</p>
          <p className="mt-1 max-w-md text-center text-sm text-slate-500">Only one window can be used at a time. The timer keeps running.</p>
          <div className="mt-4 flex gap-2">
            <Button onClick={() => void e.reclaim()}>Continue here</Button>
            <Button variant="secondary" onClick={() => nav('/dashboard')}>Leave</Button>
          </div>
        </Overlay>
      )}
      {e.status === 'session' && <SessionModal onDone={e.resumeAfterLogin} />}
      {fsRequired && e.status === 'ready' && (
        <Overlay>
          <Maximize className="h-10 w-10 text-brand-700" />
          <p className="mt-3 max-w-md text-center font-medium">This exam must be taken in full-screen mode.</p>
          <Button
            className="mt-4"
            onClick={async () => {
              try {
                await document.documentElement.requestFullscreen();
                void e.postEvent('FULLSCREEN_ENTER');
              } catch {
                /* browser refused – allow continuing */
              }
              setFsRequired(false);
            }}
          >
            Enter full screen
          </Button>
        </Overlay>
      )}
    </div>
  );
}

function Overlay({ children }: { children: React.ReactNode }) {
  return <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-white/95 p-6 backdrop-blur-sm">{children}</div>;
}

function SyncIndicator({ status, online, pending }: { status: string; online: boolean; pending: number }) {
  const map: Record<string, { text: string; cls: string; icon: React.ReactNode }> = {
    saved: { text: 'All answers saved', cls: 'text-emerald-700', icon: <Wifi className="h-4 w-4" /> },
    saving: { text: 'Saving…', cls: 'text-slate-500', icon: <Loader2 className="h-4 w-4 animate-spin" /> },
    retrying: { text: `Save failed – retrying (${pending})`, cls: 'text-amber-700', icon: <AlertTriangle className="h-4 w-4" /> },
    offline: { text: `Offline – ${pending} pending`, cls: 'text-red-600', icon: <CloudOff className="h-4 w-4" /> },
  };
  const s = map[!online ? 'offline' : status] ?? map.saved;
  return (
    <span className={cn('hidden items-center gap-1 text-xs font-medium md:flex', s.cls)} role="status" aria-live="polite">
      {s.icon} {s.text}
    </span>
  );
}

function SessionModal({ onDone }: { onDone: () => void }) {
  const { me, setMe } = useAuth();
  const [identifier, setIdentifier] = useState(me?.user.email ?? '');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Modal open onClose={() => undefined} title="Session expired" size="sm">
      <p className="mb-3 text-sm text-slate-600">Please log in again to continue. Your answers are stored on this device and the timer is still running.</p>
      <form
        className="space-y-3"
        onSubmit={async (ev) => {
          ev.preventDefault();
          setBusy(true);
          try {
            const r = await api.post<never>('/auth/login', { identifier, password });
            setMe(r.data);
            onDone();
          } catch (e) {
            setErr(errorMessage(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        {err && <Alert tone="red">{err}</Alert>}
        <Field label="Email or mobile"><Input value={identifier} onChange={(e) => setIdentifier(e.target.value)} /></Field>
        <Field label="Password"><Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus /></Field>
        <Button type="submit" className="w-full" loading={busy}>Log in & continue</Button>
      </form>
    </Modal>
  );
}
