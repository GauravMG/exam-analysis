import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Alert, Badge, Button, Card, ErrorState, PageHeader, Spinner, Toggle } from '@/components/ui';
import { Markdown } from '@/components/Markdown';
import { QuestionView, type AnswerKey } from '@/pages/exam/QuestionView';
import { PaletteButton } from '@/pages/exam/Palette';
import type { CandidateQuestion, Response } from '@/pages/exam/types';

interface Preview {
  exam: { id: string; name: string; durationMinutes: number; instructions: string | null };
  sections: { key: string; name: string; instructions: string | null }[];
  totals: { questions: number; maxMarks: number };
  questions: (CandidateQuestion & { code: string; answerKey: AnswerKey; explanation: string | null })[];
}

/** Candidate-view preview of the working copy; answers are local only and never saved. */
export default function ExamPreview() {
  const { id = '' } = useParams();
  const q = useQuery({ queryKey: ['preview', id], queryFn: async () => (await api.get<Preview>(`/admin/exams/${id}/preview`)).data });
  const [i, setI] = useState(0);
  const [showKey, setShowKey] = useState(false);
  const [responses, setResponses] = useState<Record<string, Response>>({});
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} />;
  const p = q.data!;
  const cur = p.questions[i];
  return (
    <div>
      <PageHeader back={<Link to={`/admin/exams/${id}`} className="text-sm text-brand-700 hover:underline">← Back to editor</Link>} title={`Preview: ${p.exam.name}`} subtitle={`${p.totals.questions} questions · ${p.totals.maxMarks} marks · ${p.exam.durationMinutes} min (working copy)`} actions={<Toggle label="Show answer key" checked={showKey} onChange={setShowKey} />} />
      <Alert tone="blue" className="mb-4">This is a preview of the current working copy. Nothing you select here is saved.</Alert>
      {!cur ? (
        <Card><p className="text-sm text-slate-500">No questions yet.</p></Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
          <Card title={<span>Question {cur.number} <Badge>{cur.code}</Badge> <span className="text-sm font-normal text-slate-500">{p.sections.find((s) => s.key === cur.sectionKey)?.name} · +{cur.marks}/−{cur.negativeMarks}</span></span>}>
            {cur.passage && <div className="mb-4 rounded-lg bg-slate-50 p-3"><p className="mb-1 text-sm font-semibold">{cur.passage.title ?? 'Passage'}</p><Markdown>{cur.passage.body}</Markdown></div>}
            <QuestionView q={cur} response={responses[cur.id] ?? null} onChange={(r) => setResponses({ ...responses, [cur.id]: r })} answerKey={showKey ? cur.answerKey : undefined} />
            {showKey && cur.explanation && <div className="mt-4 rounded-lg bg-brand-50 p-3 text-sm"><p className="font-semibold">Explanation</p><Markdown>{cur.explanation}</Markdown></div>}
            <div className="mt-6 flex justify-between">
              <Button variant="secondary" disabled={i === 0} onClick={() => setI(i - 1)}>Previous</Button>
              <Button disabled={i === p.questions.length - 1} onClick={() => setI(i + 1)}>Next</Button>
            </div>
          </Card>
          <Card title="Palette">
            {p.sections.map((s) => (
              <div key={s.key} className="mb-3">
                <p className="mb-1 text-xs font-semibold uppercase text-slate-500">{s.name}</p>
                <div className="grid grid-cols-5 gap-2">
                  {p.questions.map((x, idx) => (x.sectionKey === s.key ? <PaletteButton key={x.id} n={x.number} state={responses[x.id] ? 'ANSWERED' : idx === i ? 'NOT_ANSWERED' : 'NOT_VISITED'} current={idx === i} onClick={() => setI(idx)} /> : null))}
                </div>
              </div>
            ))}
          </Card>
        </div>
      )}
    </div>
  );
}
