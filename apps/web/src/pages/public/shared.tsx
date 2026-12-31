import { Link } from 'react-router-dom';
import { Award, Clock, FileQuestion, MinusCircle } from 'lucide-react';
import { Badge, type Tone } from '@/components/ui';
import { fmtDate, fmtMoney, titleCase } from '@/lib/format';

export interface ExamCardData {
  id: string;
  name: string;
  slug: string;
  code: string;
  description: string | null;
  category: { id: string; name: string; slug: string; parent: { name: string; slug: string } | null };
  examType: string;
  language: string;
  difficulty: string;
  isFree: boolean;
  price: number;
  currency: string;
  durationMinutes: number;
  totalQuestions: number;
  maxMarks: number;
  negativeMarking: boolean;
  maxAttempts: number | null;
  startAt: string | null;
  endAt: string | null;
  availability: 'OPEN' | 'UPCOMING' | 'CLOSED' | 'UNAVAILABLE';
  isFeatured: boolean;
  certificate: boolean;
  tags: string[];
  attemptCount: number;
}

export const availabilityTone: Record<string, Tone> = { OPEN: 'green', UPCOMING: 'blue', CLOSED: 'gray', UNAVAILABLE: 'gray' };
export const availabilityLabel: Record<string, string> = { OPEN: 'Open', UPCOMING: 'Upcoming', CLOSED: 'Closed', UNAVAILABLE: 'Unavailable' };

export function PriceBadge({ isFree, price, currency }: { isFree: boolean; price: number; currency: string }) {
  return isFree ? <Badge tone="green">Free</Badge> : <Badge tone="purple">{fmtMoney(price, currency)}</Badge>;
}

export function ExamCard({ exam }: { exam: ExamCardData }) {
  return (
    <article className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:shadow-md">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
        <span className="font-medium text-slate-500">{exam.category.parent ? `${exam.category.parent.name} › ${exam.category.name}` : exam.category.name}</span>
        <Badge tone={availabilityTone[exam.availability]}>{availabilityLabel[exam.availability]}</Badge>
        {exam.isFeatured && <Badge tone="amber">Featured</Badge>}
      </div>
      <h3 className="text-base font-semibold leading-snug text-slate-900">
        <Link to={`/exams/${exam.slug}`} className="hover:text-brand-700">
          {exam.name}
        </Link>
      </h3>
      <ul className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-sm text-slate-600">
        <li className="flex items-center gap-1.5"><FileQuestion className="h-4 w-4 text-slate-400" aria-hidden /> {exam.totalQuestions} Questions</li>
        <li className="flex items-center gap-1.5"><Clock className="h-4 w-4 text-slate-400" aria-hidden /> {exam.durationMinutes} Minutes</li>
        <li className="flex items-center gap-1.5"><MinusCircle className="h-4 w-4 text-slate-400" aria-hidden /> Negative: {exam.negativeMarking ? 'Yes' : 'No'}</li>
        {exam.certificate && <li className="flex items-center gap-1.5"><Award className="h-4 w-4 text-slate-400" aria-hidden /> Certificate</li>}
      </ul>
      <div className="mt-3 flex flex-wrap gap-1.5">
        <Badge>{titleCase(exam.difficulty)}</Badge>
        <Badge>{titleCase(exam.examType)}</Badge>
        {exam.availability === 'UPCOMING' && exam.startAt && <Badge tone="blue">Opens {fmtDate(exam.startAt)}</Badge>}
      </div>
      <div className="mt-auto flex items-center justify-between pt-4">
        <PriceBadge isFree={exam.isFree} price={exam.price} currency={exam.currency} />
        <Link to={`/exams/${exam.slug}`} className="rounded-lg bg-brand-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-800">
          {exam.availability === 'OPEN' ? 'Start Exam' : 'View Details'}
        </Link>
      </div>
    </article>
  );
}
