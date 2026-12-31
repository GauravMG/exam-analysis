import { Bookmark, Check } from 'lucide-react';
import { cn } from '@/components/ui';
import type { PaletteState } from './types';

const STYLE: Record<PaletteState, string> = {
  NOT_VISITED: 'bg-slate-100 text-slate-700 border-slate-300',
  NOT_ANSWERED: 'bg-red-500 text-white border-red-600',
  ANSWERED: 'bg-emerald-600 text-white border-emerald-700',
  MARKED: 'bg-violet-600 text-white border-violet-700 rounded-full',
  ANSWERED_MARKED: 'bg-violet-600 text-white border-violet-700 rounded-full',
};

export const STATE_LABEL: Record<PaletteState, string> = {
  NOT_VISITED: 'Not visited',
  NOT_ANSWERED: 'Not answered',
  ANSWERED: 'Answered',
  MARKED: 'Marked for review',
  ANSWERED_MARKED: 'Answered & marked for review (will be evaluated)',
};

export function PaletteButton({ n, state, current, onClick, size = 'md' }: { n: number; state: PaletteState; current?: boolean; onClick?: () => void; size?: 'sm' | 'md' }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Question ${n}: ${STATE_LABEL[state]}`}
      aria-current={current ? 'step' : undefined}
      className={cn(
        'relative flex items-center justify-center rounded-md border text-sm font-semibold transition',
        size === 'md' ? 'h-10 w-10' : 'h-7 w-7 text-xs',
        STYLE[state],
        current && 'ring-2 ring-brand-600 ring-offset-2',
        !onClick && 'cursor-default',
      )}
    >
      {n}
      {state === 'ANSWERED_MARKED' && (
        <span className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-emerald-500 ring-2 ring-white">
          <Check className="h-3 w-3" aria-hidden />
        </span>
      )}
      {state === 'MARKED' && <Bookmark className="absolute -right-1 -top-1 h-3.5 w-3.5 fill-violet-300 text-violet-800" aria-hidden />}
    </button>
  );
}

export function PaletteLegend({ counts, compact }: { counts?: Partial<Record<PaletteState, number>>; compact?: boolean }) {
  const order: PaletteState[] = ['ANSWERED', 'NOT_ANSWERED', 'NOT_VISITED', 'MARKED', 'ANSWERED_MARKED'];
  return (
    <ul className={cn('grid grid-cols-1 gap-2 text-xs text-slate-600', !compact && 'sm:grid-cols-2')}>
      {order.map((s) => (
        <li key={s} className="flex items-center gap-2">
          <PaletteButton n={counts?.[s] ?? 0} state={s} size="sm" />
          <span>{STATE_LABEL[s]}</span>
        </li>
      ))}
    </ul>
  );
}
