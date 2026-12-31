import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { EmptyState, ErrorState, SkeletonCards } from '@/components/ui';

interface Category {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  icon: string | null;
  examCount: number;
  children: { id: string; name: string; slug: string; examCount: number }[];
}

export default function Categories() {
  const q = useQuery({ queryKey: ['categories'], queryFn: async () => (await api.get<Category[]>('/categories')).data });
  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <h1 className="mb-6 text-2xl font-bold">Exam categories</h1>
      {q.isLoading ? (
        <SkeletonCards count={4} />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !q.data?.length ? (
        <EmptyState title="No categories yet." />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {q.data.map((c) => (
            <section key={c.id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <Link to={`/exams?category=${c.slug}`} className="flex items-center gap-3">
                <span className="text-3xl" aria-hidden>{c.icon ?? '📚'}</span>
                <div>
                  <h2 className="text-lg font-semibold hover:text-brand-700">{c.name}</h2>
                  <p className="text-sm text-slate-500">{c.examCount} exam{c.examCount === 1 ? '' : 's'}{c.description ? ` · ${c.description}` : ''}</p>
                </div>
              </Link>
              {c.children.length > 0 && (
                <ul className="mt-4 grid gap-2 sm:grid-cols-2">
                  {c.children.map((s) => (
                    <li key={s.id}>
                      <Link to={`/exams?category=${s.slug}`} className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-sm hover:border-brand-200 hover:bg-brand-50">
                        <span>{s.name}</span>
                        <span className="text-slate-400">{s.examCount}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
