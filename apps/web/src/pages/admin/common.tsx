import { useState, type ReactNode } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Search } from 'lucide-react';
import { api, errorMessage, qs, type PageMeta } from '@/lib/api';
import { Input, Select } from '@/components/ui';

/** Paginated list query with filter state. */
export function useList<T>(key: string, url: string, initial: Record<string, string> = {}) {
  const [params, setParams] = useState<Record<string, string>>({ page: '1', ...initial });
  const q = useQuery({
    queryKey: [key, url, params],
    queryFn: async () => api.get<T[]>(`${url}${qs(params)}`),
    placeholderData: keepPreviousData,
  });
  const set = (k: string, v: string) => setParams((p) => ({ ...p, [k]: v, ...(k === 'page' ? {} : { page: '1' }) }));
  return { ...q, rows: q.data?.data, meta: q.data?.meta as PageMeta | undefined, summary: q.data?.summary as Record<string, unknown> | undefined, params, set, setParams };
}

/** Mutation with success toast + error toast + invalidation. */
export function useAction<TVars = void, TRes = unknown>(fn: (v: TVars) => Promise<TRes>, opts: { success?: string | ((r: TRes) => string); invalidate?: string[]; onSuccess?: (r: TRes) => void } = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r) => {
      if (opts.success) toast.success(typeof opts.success === 'function' ? opts.success(r) : opts.success);
      for (const k of opts.invalidate ?? []) qc.invalidateQueries({ queryKey: [k] });
      opts.onSuccess?.(r);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

export function FilterBar({ children }: { children: ReactNode }) {
  return <div className="mb-4 flex flex-wrap items-end gap-2">{children}</div>;
}

export function SearchBox({ value, onChange, placeholder = 'Search…' }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  const [v, setV] = useState(value);
  return (
    <form className="relative w-full max-w-xs" onSubmit={(e) => { e.preventDefault(); onChange(v.trim()); }} role="search">
      <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" aria-hidden />
      <Input value={v} onChange={(e) => setV(e.target.value)} onBlur={() => v.trim() !== value && onChange(v.trim())} placeholder={placeholder} className="pl-9" aria-label={placeholder} />
    </form>
  );
}

export function FilterSelect({ value, onChange, options, label }: { value: string; onChange: (v: string) => void; options: [string, string][]; label: string }) {
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} className="w-auto min-w-[150px]">
      <option value="">{label}: all</option>
      {options.map(([v, l]) => (
        <option key={v} value={v}>{l}</option>
      ))}
    </Select>
  );
}

export const numOrNull = (v: string) => (v === '' ? null : Number(v));
