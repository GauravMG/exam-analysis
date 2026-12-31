/**
 * Client side of the exam engine (PRD §17, §22, §23):
 *  - local journal in localStorage with per-question sequence numbers
 *  - immediate/debounced/periodic batch sync with exponential backoff
 *  - timer derived from the server deadline + clock offset
 *  - single active client (claim token + BroadcastChannel)
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError, request } from '@/lib/api';
import type { AttemptPayload, QuestionState, Response } from './types';
import { normalize } from './types';

interface PendingItem {
  seq: number;
  response: Response;
  markedForReview: boolean;
  visited: boolean;
  timeSpentDelta: number;
}

export type EngineStatus = 'loading' | 'ready' | 'replaced' | 'session' | 'submitting' | 'submit-failed' | 'finished' | 'error';
export type SyncStatus = 'saved' | 'saving' | 'offline' | 'retrying';

const journalKey = (id: string) => `exam-journal:${id}`;
const tabId = Math.random().toString(36).slice(2);

function readJournal(id: string): Record<string, PendingItem> {
  try {
    return JSON.parse(localStorage.getItem(journalKey(id)) ?? '{}');
  } catch {
    return {};
  }
}

export function useEngine(attemptId: string, onFinished: (info: { notice?: string }) => void) {
  const [payload, setPayload] = useState<AttemptPayload | null>(null);
  const [states, setStates] = useState<Record<string, QuestionState>>({});
  const [status, setStatus] = useState<EngineStatus>('loading');
  const [sync, setSync] = useState<SyncStatus>('saved');
  const [error, setError] = useState<string | null>(null);
  const [online, setOnline] = useState<boolean>(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [deadline, setDeadline] = useState<number>(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [lostOffline, setLostOffline] = useState(0);

  const pending = useRef(new Map<string, PendingItem>());
  const statesRef = useRef(states);
  statesRef.current = states;
  const token = useRef<string | null>(null);
  const offset = useRef(0); // serverTime - clientTime (ms)
  const inFlight = useRef(false);
  const backoff = useRef(0);
  const retryTimer = useRef<number | null>(null);
  const debounceTimer = useRef<number | null>(null);
  const statusRef = useRef(status);
  statusRef.current = status;
  const channel = useRef<BroadcastChannel | null>(null);
  const currentRef = useRef<{ id: string | null; since: number }>({ id: null, since: Date.now() });

  const persist = useCallback(() => {
    try {
      if (pending.current.size === 0) localStorage.removeItem(journalKey(attemptId));
      else localStorage.setItem(journalKey(attemptId), JSON.stringify(Object.fromEntries(pending.current)));
    } catch {
      /* storage unavailable – server sync still works */
    }
    setPendingCount(pending.current.size);
  }, [attemptId]);

  const finish = useCallback(
    (notice?: string) => {
      if (statusRef.current === 'finished') return;
      const lost = pending.current.size;
      pending.current.clear();
      persist();
      setStatus('finished');
      onFinished({ notice: notice ?? (lost ? `Your exam was submitted. ${lost} answer change(s) made while offline could not be saved.` : undefined) });
    },
    [onFinished, persist],
  );

  const applyServerTime = (serverNow: string, sentAt: number, deadlineAt?: string) => {
    const now = Date.now();
    offset.current = new Date(serverNow).getTime() - (sentAt + now) / 2;
    if (deadlineAt) setDeadline(new Date(deadlineAt).getTime());
  };

  const handleSyncError = useCallback(
    (e: unknown) => {
      if (e instanceof ApiError) {
        if (e.code === 'ATTEMPT_CLIENT_REPLACED') {
          setStatus('replaced');
          return true;
        }
        if (e.code === 'ATTEMPT_LOCKED' || e.code === 'ATTEMPT_TIME_OVER') {
          finish(e.code === 'ATTEMPT_TIME_OVER' ? 'Time is up. Your exam was submitted automatically.' : 'This exam has already been submitted.');
          return true;
        }
        if (e.status === 401) {
          setStatus('session');
          return true;
        }
      }
      return false;
    },
    [finish],
  );

  const flush = useCallback(async (): Promise<boolean> => {
    if (inFlight.current || pending.current.size === 0 || statusRef.current !== 'ready') return pending.current.size === 0;
    if (debounceTimer.current) {
      window.clearTimeout(debounceTimer.current);
      debounceTimer.current = null;
    }
    inFlight.current = true;
    setSync('saving');
    const batch = [...pending.current.entries()].slice(0, 200);
    const sentAt = Date.now();
    try {
      const res = await request<{ data: { results: { attemptQuestionId: string; status: string; seq: number; error?: string }[]; serverNow: string; deadlineAt: string } }>(
        `/attempts/${attemptId}/answers`,
        {
          method: 'PUT',
          body: { items: batch.map(([id, p]) => ({ attemptQuestionId: id, seq: p.seq, response: p.response, markedForReview: p.markedForReview, visited: p.visited, timeSpentDelta: p.timeSpentDelta })) },
          headers: { 'X-Attempt-Client': token.current ?? '' },
          timeoutMs: 10000,
        },
      );
      applyServerTime(res.data.serverNow, sentAt, res.data.deadlineAt);
      for (const r of res.data.results) {
        const p = pending.current.get(r.attemptQuestionId);
        if (p && p.seq <= r.seq) pending.current.delete(r.attemptQuestionId);
        if (r.status === 'invalid') {
          pending.current.delete(r.attemptQuestionId);
          setError(r.error ?? 'An answer could not be saved.');
        }
      }
      persist();
      backoff.current = 0;
      setSync(pending.current.size ? 'saving' : 'saved');
      inFlight.current = false;
      if (pending.current.size) void flush();
      return pending.current.size === 0;
    } catch (e) {
      inFlight.current = false;
      if (handleSyncError(e)) return false;
      setSync(navigator.onLine ? 'retrying' : 'offline');
      const delay = Math.min(30000, 1000 * 2 ** backoff.current) + Math.random() * 500;
      backoff.current = Math.min(backoff.current + 1, 5);
      if (retryTimer.current) window.clearTimeout(retryTimer.current);
      retryTimer.current = window.setTimeout(() => void flush(), delay);
      return false;
    }
  }, [attemptId, handleSyncError, persist]);

  const claim = useCallback(async () => {
    const res = await api.post<{ clientToken: string }>(`/attempts/${attemptId}/claim`);
    token.current = res.data.clientToken;
    channel.current?.postMessage({ type: 'claimed', tabId });
  }, [attemptId]);

  // ── Initial load ──
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const sentAt = Date.now();
        const res = await api.get<AttemptPayload>(`/attempts/${attemptId}`);
        if (cancelled) return;
        const data = res.data;
        if (data.attempt.status !== 'IN_PROGRESS') {
          const journal = readJournal(attemptId);
          const lost = Object.keys(journal).length;
          localStorage.removeItem(journalKey(attemptId));
          setStatus('finished');
          onFinished({ notice: data.attempt.submitType === 'AUTO_TIMEOUT' ? `Time ran out and your exam was submitted automatically.${lost ? ` ${lost} unsynced change(s) could not be saved.` : ''}` : 'This exam has already been submitted.' });
          return;
        }
        applyServerTime(data.attempt.serverNow, sentAt, data.attempt.deadlineAt);
        await claim();
        // Merge local journal (only entries newer than the server's copy)
        const journal = readJournal(attemptId);
        const st: Record<string, QuestionState> = {};
        for (const q of data.questions) {
          const j = journal[q.id];
          if (j && j.seq > q.state.seq) {
            st[q.id] = { visited: j.visited, markedForReview: j.markedForReview, response: j.response, seq: j.seq };
            pending.current.set(q.id, j);
          } else st[q.id] = q.state;
        }
        persist();
        setPayload(data);
        setStates(st);
        setStatus('ready');
      } catch (e) {
        if (cancelled) return;
        if (e instanceof ApiError && e.code === 'ATTEMPT_LOCKED') {
          setStatus('finished');
          onFinished({ notice: 'This exam has already been submitted.' });
          return;
        }
        setError(e instanceof Error ? e.message : 'Failed to load exam.');
        setStatus('error');
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attemptId]);

  // After becoming ready, push anything restored from the journal
  useEffect(() => {
    if (status === 'ready' && pending.current.size) void flush();
  }, [status, flush]);

  // ── Online/offline ──
  useEffect(() => {
    const on = () => {
      setOnline(true);
      backoff.current = 0;
      void flush();
      void resyncTime();
    };
    const off = () => {
      setOnline(false);
      setSync('offline');
    };
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flush]);

  // ── Multi-tab detection (deterrent; the server token is the enforcement) ──
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel(`attempt-${attemptId}`);
    channel.current = ch;
    ch.onmessage = (m) => {
      if (m.data?.type === 'claimed' && m.data.tabId !== tabId && statusRef.current === 'ready') {
        setStatus('replaced');
        void postEvent('MULTI_TAB_DETECTED');
      }
    };
    return () => ch.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attemptId]);

  const resyncTime = useCallback(async () => {
    try {
      const sentAt = Date.now();
      const r = await api.get<{ serverNow: string; deadlineAt: string; status: string }>(`/attempts/${attemptId}/time`);
      applyServerTime(r.data.serverNow, sentAt, r.data.deadlineAt);
      if (r.data.status !== 'IN_PROGRESS') finish(r.data.status === 'AUTO_SUBMITTED' ? 'Your exam was submitted automatically.' : 'This exam has already been submitted.');
    } catch (e) {
      handleSyncError(e);
    }
  }, [attemptId, finish, handleSyncError]);

  // ── Periodic sync + time re-sync ──
  const autosaveSec = payload?.settings.autosaveIntervalSeconds ?? 30;
  useEffect(() => {
    if (status !== 'ready') return;
    const periodic = window.setInterval(() => {
      accrueTime();
      void flush();
    }, autosaveSec * 1000);
    const timeSync = window.setInterval(() => void resyncTime(), 60_000);
    return () => {
      window.clearInterval(periodic);
      window.clearInterval(timeSync);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, autosaveSec, flush, resyncTime]);

  // Warn before leaving with unsynced answers; best-effort final flush
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (statusRef.current !== 'ready') return;
      if (pending.current.size) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    const hide = () => {
      if (document.visibilityState === 'hidden' && pending.current.size && token.current) {
        const items = [...pending.current.entries()].map(([id, p]) => ({ attemptQuestionId: id, ...p }));
        void request(`/attempts/${attemptId}/answers`, { method: 'PUT', body: { items }, headers: { 'X-Attempt-Client': token.current }, keepalive: true }).catch(() => undefined);
      }
    };
    window.addEventListener('beforeunload', handler);
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.removeEventListener('beforeunload', handler);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [attemptId]);

  /** Records a local change and schedules a sync. */
  const update = useCallback(
    (id: string, patch: Partial<Pick<QuestionState, 'response' | 'markedForReview' | 'visited'>>, opts: { debounce?: boolean; timeDelta?: number } = {}) => {
      if (statusRef.current !== 'ready') return;
      const q = payload?.questions.find((x) => x.id === id);
      const cur = statesRef.current[id];
      if (!cur || !q) return;
      const prev = pending.current.get(id);
      const next: QuestionState = { ...cur, ...patch };
      if ('response' in patch) next.response = normalize(q.type, patch.response ?? null);
      next.seq = Math.max(cur.seq, prev?.seq ?? 0) + 1;
      pending.current.set(id, { seq: next.seq, response: next.response, markedForReview: next.markedForReview, visited: next.visited, timeSpentDelta: (prev?.timeSpentDelta ?? 0) + (opts.timeDelta ?? 0) });
      statesRef.current = { ...statesRef.current, [id]: next };
      setStates(statesRef.current);
      persist();
      if (debounceTimer.current) window.clearTimeout(debounceTimer.current);
      debounceTimer.current = window.setTimeout(() => void flush(), opts.debounce ? 600 : 0);
    },
    [payload, persist, flush],
  );

  /** Adds the time spent on the current question into its pending item. */
  const accrueTime = useCallback(() => {
    const cur = currentRef.current;
    if (!cur.id) return;
    const sec = Math.round((Date.now() - cur.since) / 1000);
    currentRef.current = { id: cur.id, since: Date.now() };
    if (sec < 1 || document.visibilityState === 'hidden') return;
    const p = pending.current.get(cur.id);
    const st = statesRef.current[cur.id];
    if (!st) return;
    const seq = Math.max(st.seq, p?.seq ?? 0) + 1;
    pending.current.set(cur.id, { seq, response: st.response, markedForReview: st.markedForReview, visited: true, timeSpentDelta: (p?.timeSpentDelta ?? 0) + Math.min(sec, 900) });
    statesRef.current = { ...statesRef.current, [cur.id]: { ...st, seq } };
    setStates(statesRef.current);
    persist();
  }, [persist]);

  const setCurrent = useCallback(
    (id: string) => {
      if (currentRef.current.id && currentRef.current.id !== id) accrueTime();
      currentRef.current = { id, since: Date.now() };
      const st = statesRef.current[id];
      if (st && !st.visited) update(id, { visited: true });
      else void flush();
    },
    [accrueTime, update, flush],
  );

  const postEvent = useCallback(
    async (type: string, meta?: Record<string, unknown>) => {
      try {
        const r = await api.post<{ autoSubmitted: boolean; tabSwitchCount?: number; limit?: number | null }>(`/attempts/${attemptId}/events`, { type, meta });
        if (r.data.autoSubmitted) finish('Your exam was submitted automatically because the tab-switch limit was exceeded.');
        return r.data;
      } catch {
        return null;
      }
    },
    [attemptId, finish],
  );

  const submit = useCallback(
    async (reason: 'MANUAL' | 'AUTO_TIMEOUT') => {
      if (statusRef.current === 'submitting' || statusRef.current === 'finished') return;
      accrueTime();
      setStatus('submitting');
      statusRef.current = 'submitting';
      const items = [...pending.current.entries()].map(([id, p]) => ({ attemptQuestionId: id, ...p }));
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          await request(`/attempts/${attemptId}/submit`, { method: 'POST', body: { items, reason }, headers: { 'X-Attempt-Client': token.current ?? '', 'Idempotency-Key': `${attemptId}-submit` }, timeoutMs: 20000 });
          pending.current.clear();
          persist();
          setStatus('finished');
          statusRef.current = 'finished';
          onFinished({ notice: reason === 'AUTO_TIMEOUT' ? "Time's up! Your exam has been submitted automatically." : undefined });
          return;
        } catch (e) {
          if (e instanceof ApiError && (e.code === 'ATTEMPT_LOCKED' || e.code === 'ATTEMPT_TIME_OVER')) {
            finish('Your exam has been submitted.');
            return;
          }
          if (e instanceof ApiError && e.code === 'ATTEMPT_CLIENT_REPLACED') {
            setStatus('replaced');
            return;
          }
          if (e instanceof ApiError && e.status === 401) {
            setStatus('session');
            return;
          }
          await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
        }
      }
      setLostOffline(pending.current.size);
      setStatus('submit-failed');
    },
    [accrueTime, attemptId, finish, onFinished, persist],
  );

  const reclaim = useCallback(async () => {
    try {
      await claim();
      setStatus('ready');
      statusRef.current = 'ready';
      void flush();
    } catch (e) {
      if (!handleSyncError(e)) setError(e instanceof Error ? e.message : 'Failed');
    }
  }, [claim, flush, handleSyncError]);

  const resumeAfterLogin = useCallback(() => {
    setStatus('ready');
    statusRef.current = 'ready';
    void flush();
  }, [flush]);

  const retrySubmit = useCallback(() => {
    setStatus('ready');
    statusRef.current = 'ready';
    void submit('MANUAL');
  }, [submit]);

  const now = () => Date.now() + offset.current;
  const counts = useMemo(() => states, [states]);

  return { payload, states: counts, status, sync, error, setError, online, deadline, now, update, setCurrent, flush, submit, reclaim, resumeAfterLogin, retrySubmit, postEvent, pendingCount, lostOffline };
}
