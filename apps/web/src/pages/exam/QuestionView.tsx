import { useState } from 'react';
import { AlertTriangle, Check, RefreshCw, X } from 'lucide-react';
import { Markdown } from '@/components/Markdown';
import { cn } from '@/components/ui';
import { LETTERS, type CandidateQuestion, type MediaRef, type Response } from './types';

export interface AnswerKey {
  correct?: string[];
  answer?: { min: number; max: number };
  blanks?: string[][];
  matches?: Record<string, string>;
  caseSensitive?: boolean;
}

interface Props {
  q: Pick<CandidateQuestion, 'id' | 'type' | 'text' | 'media' | 'selectionMode' | 'options' | 'reason' | 'blanksCount' | 'left' | 'right'>;
  response: Response;
  onChange?: (r: Response, opts?: { debounce?: boolean }) => void;
  answerKey?: AnswerKey | null;
  onMediaError?: (mediaId: string) => void;
}

export function MediaView({ media, onError }: { media: MediaRef; onError?: (id: string) => void }) {
  const [failed, setFailed] = useState(false);
  const [nonce, setNonce] = useState(0);
  const src = `/api/media/${media.id}${nonce ? `?r=${nonce}` : ''}`;
  if (failed) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
        <AlertTriangle className="h-5 w-5" aria-hidden />
        <span>{media.kind === 'IMAGE' ? 'Image' : 'Media'} unavailable. You can still answer this question.</span>
        <button type="button" className="inline-flex items-center gap-1 text-brand-700 hover:underline" onClick={() => { setFailed(false); setNonce(Date.now()); }}>
          <RefreshCw className="h-3.5 w-3.5" /> Retry
        </button>
      </div>
    );
  }
  const fail = () => {
    setFailed(true);
    onError?.(media.id);
  };
  if (media.kind === 'IMAGE')
    return (
      <a href={src} target="_blank" rel="noreferrer" title="Open full size">
        <img src={src} alt={media.name ?? 'Question figure'} onError={fail} className="max-h-80 max-w-full rounded-lg border border-slate-200 bg-white object-contain" />
      </a>
    );
  if (media.kind === 'AUDIO') return <audio src={src} controls controlsList="nodownload" onError={fail} className="w-full max-w-md" preload="metadata" />;
  return <video src={src} controls controlsList="nodownload" onError={fail} className="max-h-80 w-full max-w-xl rounded-lg bg-black" preload="metadata" />;
}

/** Renders a question for answering (onChange) or reviewing (answerKey). */
export function QuestionView({ q, response, onChange, answerKey, onMediaError }: Props) {
  const readOnly = !onChange;
  const isChoice = !!q.options;
  return (
    <div className="space-y-4">
      {q.type === 'ASSERTION_REASON' ? (
        <div className="space-y-2">
          <div className="rounded-lg bg-slate-50 p-3"><span className="font-semibold">Assertion (A): </span><Markdown inline>{q.text}</Markdown></div>
          <div className="rounded-lg bg-slate-50 p-3"><span className="font-semibold">Reason (R): </span><Markdown inline>{q.reason ?? ''}</Markdown></div>
        </div>
      ) : q.type === 'FILL_BLANK' ? (
        <FillBlank q={q} response={response} onChange={onChange} answerKey={answerKey} />
      ) : (
        <Markdown className="text-[15px] leading-relaxed">{q.text}</Markdown>
      )}

      {q.media.length > 0 && (
        <div className="flex flex-wrap gap-3">
          {q.media.map((m) => <MediaView key={m.id} media={m} onError={onMediaError} />)}
        </div>
      )}

      {isChoice && (
        <fieldset>
          <legend className="sr-only">Options</legend>
          {q.selectionMode === 'MULTIPLE' && <p className="mb-2 text-xs font-medium text-slate-500">Select all that apply.</p>}
          <div className="space-y-2">
            {q.options!.map((o, i) => {
              const selected = !!response && 'selected' in response && response.selected.includes(o.key);
              const correct = answerKey?.correct?.includes(o.key);
              const toggle = () => {
                if (readOnly) return;
                const cur = response && 'selected' in response ? response.selected : [];
                const next = q.selectionMode === 'MULTIPLE' ? (selected ? cur.filter((k) => k !== o.key) : [...cur, o.key]) : [o.key];
                onChange!(next.length ? { selected: next } : null);
              };
              return (
                <label
                  key={o.key}
                  className={cn(
                    'flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition',
                    readOnly && 'cursor-default',
                    answerKey
                      ? correct
                        ? 'border-emerald-400 bg-emerald-50'
                        : selected
                          ? 'border-red-300 bg-red-50'
                          : 'border-slate-200'
                      : selected
                        ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500'
                        : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50',
                  )}
                >
                  <input
                    type={q.selectionMode === 'MULTIPLE' ? 'checkbox' : 'radio'}
                    name={`q-${q.id}`}
                    checked={selected}
                    onChange={toggle}
                    disabled={readOnly}
                    className="mt-1 h-4 w-4 text-brand-700 focus:ring-brand-500"
                  />
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-600">{LETTERS[i]}</span>
                  <span className="min-w-0 flex-1">
                    {o.text && <Markdown inline>{o.text}</Markdown>}
                    {o.mediaId && <MediaView media={{ id: o.mediaId, kind: 'IMAGE' }} onError={onMediaError} />}
                  </span>
                  {answerKey && (correct ? <Check className="h-5 w-5 shrink-0 text-emerald-600" aria-label="Correct answer" /> : selected ? <X className="h-5 w-5 shrink-0 text-red-600" aria-label="Your answer (incorrect)" /> : null)}
                </label>
              );
            })}
          </div>
        </fieldset>
      )}

      {q.type === 'NUMERICAL' && (
        <div className="max-w-xs">
          <label className="text-sm font-medium text-slate-700" htmlFor={`num-${q.id}`}>Your answer</label>
          <input
            id={`num-${q.id}`}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            disabled={readOnly}
            value={response && 'value' in response ? response.value : ''}
            onChange={(e) => {
              const v = e.target.value.replace(',', '.');
              if (v === '' || /^-?\d*\.?\d*$/.test(v)) onChange?.(v === '' ? null : { value: v }, { debounce: true });
            }}
            placeholder="Enter a number"
            className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-lg tabular-nums focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 disabled:bg-slate-50"
            maxLength={30}
          />
          {answerKey?.answer && (
            <p className="mt-2 text-sm text-emerald-700">
              Correct answer: {answerKey.answer.min === answerKey.answer.max ? answerKey.answer.min : `${answerKey.answer.min} to ${answerKey.answer.max}`}
            </p>
          )}
        </div>
      )}

      {q.type === 'MATCH_FOLLOWING' && <MatchView q={q} response={response} onChange={onChange} answerKey={answerKey} />}
    </div>
  );
}

function FillBlank({ q, response, onChange, answerKey }: Props) {
  const count = q.blanksCount ?? answerKey?.blanks?.length ?? 1;
  const values = response && 'blanks' in response ? response.blanks : Array.from({ length: count }, () => '');
  const setBlank = (i: number, v: string) => {
    const next = Array.from({ length: count }, (_, j) => (j === i ? v : values[j] ?? ''));
    onChange?.(next.some((x) => x.trim()) ? { blanks: next } : null, { debounce: true });
  };
  const input = (i: number) => (
    <span key={`b${i}`} className="mx-1 inline-flex flex-col align-middle">
      <input
        aria-label={`Blank ${i + 1}`}
        disabled={!onChange}
        value={values[i] ?? ''}
        onChange={(e) => setBlank(i, e.target.value)}
        maxLength={200}
        className="w-40 rounded-md border-b-2 border-brand-500 bg-brand-50 px-2 py-1 text-center focus:outline-none focus:ring-2 focus:ring-brand-200 disabled:bg-slate-50"
      />
      {answerKey?.blanks?.[i] && <span className="mt-0.5 text-center text-xs text-emerald-700">{answerKey.blanks[i].join(' / ')}</span>}
    </span>
  );
  const parts = q.text.split(/\{\{\s*(\d+)\s*\}\}/g);
  if (parts.length === 1) {
    return (
      <div className="space-y-3">
        <Markdown className="text-[15px] leading-relaxed">{q.text}</Markdown>
        <div>{input(0)}</div>
      </div>
    );
  }
  return (
    <div className="text-[15px] leading-loose">
      {parts.map((p, i) => (i % 2 === 1 ? input(Number(p) - 1) : p ? <Markdown key={i} inline className="inline">{p}</Markdown> : null))}
    </div>
  );
}

function MatchView({ q, response, onChange, answerKey }: Props) {
  const matches = response && 'matches' in response ? response.matches : {};
  const rightLabel = (id: string) => `${'PQRSTU'[(q.right ?? []).findIndex((r) => r.id === id)]}`;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase text-slate-500">Column I</p>
        {q.left!.map((l, i) => {
          const chosen = matches[l.id] ?? '';
          const correctId = answerKey?.matches?.[l.id];
          return (
            <div key={l.id} className={cn('flex flex-wrap items-center gap-2 rounded-lg border p-2', answerKey ? (chosen && chosen === correctId ? 'border-emerald-300 bg-emerald-50' : 'border-red-200 bg-red-50') : 'border-slate-200')}>
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-100 text-xs font-bold">{i + 1}</span>
              <span className="min-w-0 flex-1 text-sm">{l.text}</span>
              <select
                aria-label={`Match for ${l.text}`}
                disabled={!onChange}
                value={chosen}
                onChange={(e) => {
                  const next = { ...matches, [l.id]: e.target.value };
                  if (!e.target.value) delete next[l.id];
                  onChange?.(Object.keys(next).length ? { matches: next } : null);
                }}
                className="rounded-md border border-slate-300 px-2 py-1 text-sm"
              >
                <option value="">Select…</option>
                {q.right!.map((r) => (
                  <option key={r.id} value={r.id}>
                    {rightLabel(r.id)}. {r.text}
                  </option>
                ))}
              </select>
              {answerKey && correctId && <span className="w-full text-xs text-emerald-700">Correct: {rightLabel(correctId)}. {q.right!.find((r) => r.id === correctId)?.text}</span>}
            </div>
          );
        })}
      </div>
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase text-slate-500">Column II</p>
        {q.right!.map((r) => (
          <div key={r.id} className="flex items-center gap-2 rounded-lg border border-slate-200 p-2 text-sm">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-100 text-xs font-bold">{rightLabel(r.id)}</span>
            {r.text}
          </div>
        ))}
      </div>
    </div>
  );
}
