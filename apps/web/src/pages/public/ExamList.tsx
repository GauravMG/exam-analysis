import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { SlidersHorizontal, X } from 'lucide-react';
import { api, qs } from '@/lib/api';
import { Button, EmptyState, ErrorState, Pagination, Select, SkeletonCards, cn } from '@/components/ui';
import { ExamCard, type ExamCardData } from './shared';

interface Cat {
  id: string;
  name: string;
  slug: string;
  children: { id: string; name: string; slug: string }[];
}

const FILTERS = ['q', 'category', 'subject', 'isFree', 'difficulty', 'duration', 'availability', 'examType', 'language', 'sort', 'page'] as const;

export default function ExamList() {
  const [params, setParams] = useSearchParams();
  const [drawer, setDrawer] = useState(false);
  const f = Object.fromEntries(FILTERS.map((k) => [k, params.get(k) ?? ''])) as Record<(typeof FILTERS)[number], string>;
  const set = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    if (k !== 'page') p.delete('page');
    setParams(p);
  };
  const cats = useQuery({ queryKey: ['categories'], queryFn: async () => (await api.get<Cat[]>('/categories')).data });
  const subjects = useQuery({ queryKey: ['subjects'], queryFn: async () => (await api.get<{ id: string; name: string }[]>('/subjects')).data });
  const list = useQuery({ queryKey: ['exams', f], queryFn: async () => api.get<ExamCardData[]>(`/exams${qs({ ...f, pageSize: 12 })}`), placeholderData: keepPreviousData });
  const activeCount = FILTERS.filter((k) => !['q', 'sort', 'page'].includes(k) && f[k]).length;

  const filterPanel = (
    <div className="space-y-4">
      <FilterSelect label="Category" value={f.category} onChange={(v) => set('category', v)}>
        <option value="">All categories</option>
        {cats.data?.map((c) => (
          <optgroup key={c.id} label={c.name}>
            <option value={c.slug}>All {c.name}</option>
            {c.children.map((s) => <option key={s.id} value={s.slug}>{s.name}</option>)}
          </optgroup>
        ))}
      </FilterSelect>
      <FilterSelect label="Subject" value={f.subject} onChange={(v) => set('subject', v)}>
        <option value="">Any subject</option>
        {subjects.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </FilterSelect>
      <FilterSelect label="Price" value={f.isFree} onChange={(v) => set('isFree', v)}>
        <option value="">Free & paid</option>
        <option value="true">Free</option>
        <option value="false">Paid</option>
      </FilterSelect>
      <FilterSelect label="Status" value={f.availability} onChange={(v) => set('availability', v)}>
        <option value="">Any status</option>
        <option value="open">Open now</option>
        <option value="upcoming">Upcoming</option>
        <option value="closed">Closed</option>
      </FilterSelect>
      <FilterSelect label="Difficulty" value={f.difficulty} onChange={(v) => set('difficulty', v)}>
        <option value="">Any difficulty</option>
        <option value="EASY">Easy</option>
        <option value="MEDIUM">Medium</option>
        <option value="HARD">Hard</option>
        <option value="MIXED">Mixed</option>
      </FilterSelect>
      <FilterSelect label="Duration" value={f.duration} onChange={(v) => set('duration', v)}>
        <option value="">Any duration</option>
        <option value="short">Up to 30 min</option>
        <option value="medium">31–60 min</option>
        <option value="long">61–120 min</option>
        <option value="xlong">Over 120 min</option>
      </FilterSelect>
      <FilterSelect label="Exam type" value={f.examType} onChange={(v) => set('examType', v)}>
        <option value="">Any type</option>
        <option value="MOCK_TEST">Mock test</option>
        <option value="PRACTICE_TEST">Practice test</option>
        <option value="PREVIOUS_YEAR">Previous year</option>
        <option value="SECTIONAL_TEST">Sectional test</option>
        <option value="QUIZ">Quiz</option>
      </FilterSelect>
      {activeCount > 0 && (
        <Button variant="ghost" size="sm" onClick={() => setParams(new URLSearchParams(f.q ? { q: f.q } : {}))}>
          Clear all filters
        </Button>
      )}
    </div>
  );

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Exams & mock tests</h1>
          <p className="text-sm text-slate-500">
            {list.data?.meta ? `${list.data.meta.total} exam${list.data.meta.total === 1 ? '' : 's'}` : 'Loading…'}
            {f.q && <> for “{f.q}” <button className="ml-1 text-brand-700 hover:underline" onClick={() => set('q', '')}>clear</button></>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" className="lg:hidden" onClick={() => setDrawer(true)} icon={<SlidersHorizontal className="h-4 w-4" />}>
            Filters {activeCount > 0 && `(${activeCount})`}
          </Button>
          <label className="flex items-center gap-2 text-sm text-slate-600">
            Sort
            <Select value={f.sort || 'newest'} onChange={(e) => set('sort', e.target.value)} className="w-44">
              <option value="newest">Newest</option>
              <option value="popular">Most popular</option>
              <option value="name">Name A–Z</option>
              <option value="duration_asc">Duration ↑</option>
              <option value="duration_desc">Duration ↓</option>
              <option value="price_asc">Price ↑</option>
              <option value="price_desc">Price ↓</option>
            </Select>
          </label>
        </div>
      </div>
      <div className="flex gap-6">
        <aside className="hidden w-60 shrink-0 lg:block">
          <div className="sticky top-20 rounded-xl border border-slate-200 bg-white p-4">{filterPanel}</div>
        </aside>
        <div className={cn('fixed inset-0 z-40 bg-slate-900/40 lg:hidden', drawer ? 'block' : 'hidden')} onClick={() => setDrawer(false)}>
          <div className="absolute bottom-0 left-0 right-0 max-h-[85vh] overflow-y-auto rounded-t-2xl bg-white p-5" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-semibold">Filters</h2>
              <button onClick={() => setDrawer(false)} aria-label="Close filters"><X className="h-5 w-5" /></button>
            </div>
            {filterPanel}
            <Button className="mt-4 w-full" onClick={() => setDrawer(false)}>Show results</Button>
          </div>
        </div>
        <div className="min-w-0 flex-1">
          {list.isLoading ? (
            <SkeletonCards />
          ) : list.error ? (
            <ErrorState error={list.error} onRetry={() => list.refetch()} />
          ) : !list.data?.data.length ? (
            <EmptyState title="No exams match your filters." description="Try removing some filters or searching for something else." action={<Button variant="secondary" onClick={() => setParams(new URLSearchParams())}>Clear filters</Button>} />
          ) : (
            <>
              <div className={cn('grid gap-4 sm:grid-cols-2 xl:grid-cols-3', list.isFetching && 'opacity-60')}>{list.data.data.map((e) => <ExamCard key={e.id} exam={e} />)}</div>
              <Pagination meta={list.data.meta} onPage={(p) => set('page', String(p))} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function FilterSelect({ label, value, onChange, children }: { label: string; value: string; onChange: (v: string) => void; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</span>
      <Select value={value} onChange={(e) => onChange(e.target.value)}>
        {children}
      </Select>
    </label>
  );
}
