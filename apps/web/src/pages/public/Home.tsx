import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, ClipboardCheck, Search, UserPlus } from 'lucide-react';
import { api } from '@/lib/api';
import { useSiteSettings } from '@/lib/auth';
import { Button, EmptyState, ErrorState, SkeletonCards } from '@/components/ui';
import { ExamCard, type ExamCardData } from './shared';

interface Category {
  id: string;
  name: string;
  slug: string;
  icon: string | null;
  examCount: number;
  children: { id: string; name: string; slug: string; examCount: number }[];
}

export default function Home() {
  const { data: site } = useSiteSettings();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const cats = useQuery({ queryKey: ['categories'], queryFn: async () => (await api.get<Category[]>('/categories')).data });
  const featured = useQuery({ queryKey: ['exams', 'featured'], queryFn: async () => (await api.get<ExamCardData[]>('/exams?featured=true&pageSize=6&availability=open')).data });
  const latest = useQuery({ queryKey: ['exams', 'latest'], queryFn: async () => (await api.get<ExamCardData[]>('/exams?pageSize=6&sort=newest')).data });

  return (
    <div>
      <section className="bg-gradient-to-br from-brand-800 via-brand-700 to-indigo-700 text-white">
        <div className="mx-auto max-w-7xl px-4 py-16 md:py-24">
          <h1 className="max-w-3xl text-3xl font-bold tracking-tight md:text-5xl">Prepare for SSC, Banking, Railway & UPSC with realistic mock tests</h1>
          <p className="mt-4 max-w-2xl text-lg text-brand-100">{site?.['site.tagline'] ?? 'Practice smarter with realistic mock tests and detailed analysis.'}</p>
          <form
            className="mt-8 flex max-w-xl gap-2"
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              nav(`/exams?q=${encodeURIComponent(q.trim())}`);
            }}
          >
            <label className="relative flex-1">
              <span className="sr-only">Search exams</span>
              <Search className="pointer-events-none absolute left-3 top-3 h-5 w-5 text-slate-400" aria-hidden />
              <input value={q} onChange={(e) => setQ(e.target.value)} maxLength={100} placeholder="Search e.g. SSC CGL, IBPS PO…" className="w-full rounded-lg py-3 pl-10 pr-3 text-slate-900 focus:outline-none focus:ring-2 focus:ring-white" />
            </label>
            <Button type="submit" size="lg" variant="secondary">Search</Button>
          </form>
          <div className="mt-6 flex flex-wrap gap-3">
            <Button to="/exams" size="lg" variant="secondary">Browse all exams</Button>
            <Button to="/register" size="lg" className="bg-white/10 hover:bg-white/20">Create free account</Button>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-12">
        <h2 className="mb-4 text-xl font-bold">Exam categories</h2>
        {cats.isLoading ? (
          <SkeletonCards count={4} />
        ) : cats.error ? (
          <ErrorState error={cats.error} onRetry={() => cats.refetch()} />
        ) : !cats.data?.length ? (
          <EmptyState title="No categories yet" />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {cats.data.map((c) => (
              <Link key={c.id} to={`/exams?category=${c.slug}`} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-brand-300 hover:shadow-md">
                <div className="text-3xl" aria-hidden>{c.icon ?? '📚'}</div>
                <h3 className="mt-2 font-semibold">{c.name}</h3>
                <p className="text-sm text-slate-500">{c.examCount} exam{c.examCount === 1 ? '' : 's'}</p>
                <p className="mt-2 line-clamp-2 text-xs text-slate-500">{c.children.map((s) => s.name).join(' · ')}</p>
              </Link>
            ))}
          </div>
        )}
      </section>

      {!!featured.data?.length && (
        <section className="mx-auto max-w-7xl px-4 pb-12">
          <h2 className="mb-4 text-xl font-bold">Featured mock tests</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{featured.data.map((e) => <ExamCard key={e.id} exam={e} />)}</div>
        </section>
      )}

      <section className="mx-auto max-w-7xl px-4 pb-12">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-xl font-bold">Latest exams</h2>
          <Link to="/exams" className="text-sm font-medium text-brand-700 hover:underline">View all →</Link>
        </div>
        {latest.isLoading ? (
          <SkeletonCards />
        ) : latest.error ? (
          <ErrorState error={latest.error} onRetry={() => latest.refetch()} />
        ) : !latest.data?.length ? (
          <EmptyState title="New exams are coming soon." />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{latest.data.map((e) => <ExamCard key={e.id} exam={e} />)}</div>
        )}
      </section>

      <section className="border-t border-slate-200 bg-white">
        <div className="mx-auto grid max-w-7xl gap-6 px-4 py-12 md:grid-cols-3">
          {[
            { icon: UserPlus, title: '1. Register for free', text: 'Create your account with your email and mobile number, then set your password from the link we email you.' },
            { icon: ClipboardCheck, title: '2. Attempt mock tests', text: 'A real exam interface with a server-synced timer, question palette, mark-for-review and automatic saving.' },
            { icon: BarChart3, title: '3. Analyse & improve', text: 'Get section-wise scores, question-wise review with explanations, and certificates for top performances.' },
          ].map(({ icon: Icon, title, text }) => (
            <div key={title} className="flex gap-3">
              <Icon className="h-8 w-8 shrink-0 text-brand-700" aria-hidden />
              <div>
                <h3 className="font-semibold">{title}</h3>
                <p className="text-sm text-slate-600">{text}</p>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
