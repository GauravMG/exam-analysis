import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDateTime } from '@/lib/format';
import { Alert, Button, Card, Checkbox, ErrorState, Spinner } from '@/components/ui';
import { Markdown } from '@/components/Markdown';
import { PaletteLegend } from '@/pages/exam/Palette';
import { passingText, useExamDetail } from './ExamDetail';

export default function Instructions() {
  const { slug = '' } = useParams();
  const { me } = useAuth();
  const nav = useNavigate();
  const q = useExamDetail(slug);
  const [agree, setAgree] = useState(false);
  const start = useMutation({
    mutationFn: async (examId: string) => (await api.post<{ attemptId: string; resumed: boolean }>(`/exams/${examId}/attempts`, { acceptInstructions: true })).data,
    onSuccess: (r) => nav(`/attempt/${r.attemptId}`),
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <div className="mx-auto max-w-3xl px-4 py-10"><ErrorState error={q.error} onRetry={() => q.refetch()} /></div>;
  const e = q.data!;
  const v = e.viewer;
  const minutesLeftInWindow = e.endAt ? Math.floor((new Date(e.endAt).getTime() - Date.now()) / 60000) : null;
  const cutOff = e.endBehavior === 'CUT_OFF_AT_END' && minutesLeftInWindow !== null && minutesLeftInWindow < e.durationMinutes;

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <Link to={`/exams/${e.slug}`} className="text-sm text-brand-700 hover:underline">← Back to exam details</Link>
      <h1 className="mt-2 text-2xl font-bold">{e.name} – Instructions</h1>
      <p className="text-sm text-slate-500">{e.totalQuestions} questions · {e.durationMinutes} minutes · Maximum marks {e.maxMarks} · Passing {passingText(e.passing)}</p>
      <div className="mt-6 space-y-6">
        <Card title="General instructions">
          <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-700">
            <li>The clock is managed by the server. It starts when you click <strong>Start Exam</strong> and keeps running even if you close the browser or lose your connection.</li>
            <li>You will be warned when {e.timerWarnings.join(' and ')} minutes remain. When the timer reaches zero your exam is <strong>submitted automatically</strong>.</li>
            <li>Your answers are saved automatically after every change. You can move between questions and sections freely and <strong>change your answers at any time before submitting</strong>.</li>
            <li>After you submit, your answers are locked and cannot be changed.</li>
            <li>If your internet disconnects, keep answering – answers are stored on this device and synchronised when you reconnect. Answers that cannot reach the server before the time ends will not be counted.</li>
            <li>Opening the exam in another tab or device will move the exam to that window.</li>
            {e.security.detectTabSwitch && <li>Switching tabs or windows is recorded{e.security.maxTabSwitches ? ` – the exam is submitted automatically after ${e.security.maxTabSwitches} switches` : ''}.</li>}
            {e.security.fullScreen === 'PROMPT' && <li>The exam runs in full-screen mode. Leaving full screen is recorded.</li>}
            {e.security.blockCopyPaste && <li>Copy, paste and right-click are disabled during the exam.</li>}
            {e.marking && (
              <li>
                Marking scheme: {e.marking.schemes.join(', ')} (correct/wrong).{' '}
                {e.marking.negativeMarkingEnabled ? 'Wrong answers carry negative marks.' : 'There is no negative marking.'} Unattempted questions score {e.marking.unattemptedMarks}.
                {e.marking.partialMarking && ' Partial marks are awarded for partially correct multi-answer questions.'} Questions marked for review that have an answer are evaluated.
              </li>
            )}
          </ol>
          <div className="mt-4">
            <h3 className="mb-2 text-sm font-semibold">Question palette</h3>
            <PaletteLegend />
          </div>
        </Card>
        {e.instructions && (
          <Card title="Exam-specific instructions">
            <Markdown>{e.instructions}</Markdown>
          </Card>
        )}
        <Card title="Sections">
          <ul className="divide-y divide-slate-100 text-sm">
            {e.sections.map((s) => (
              <li key={s.name} className="flex justify-between py-2">
                <span>{s.name}</span>
                <span className="text-slate-500">{s.questions} questions · {s.marks} marks</span>
              </li>
            ))}
          </ul>
        </Card>
        {cutOff && (
          <Alert tone="amber" title="Limited time">
            This exam closes at {fmtDateTime(e.endAt)}. If you start now you will have about {Math.max(0, minutesLeftInWindow!)} minutes instead of {e.durationMinutes}.
          </Alert>
        )}
        <Card>
          {!me ? (
            <div className="flex flex-col items-center gap-3 text-center">
              <p className="text-sm text-slate-600">Please log in or register to start this exam.</p>
              <div className="flex gap-2">
                <Button to={`/login?returnUrl=${encodeURIComponent(`/exams/${e.slug}/instructions`)}`}>Log in</Button>
                <Button to="/register" variant="secondary">Register</Button>
              </div>
            </div>
          ) : v?.inProgressAttemptId ? (
            <div className="flex flex-col items-center gap-3">
              <p className="text-sm">You have an exam in progress.</p>
              <Button variant="success" size="lg" onClick={() => nav(`/attempt/${v.inProgressAttemptId}`)}>Resume Exam</Button>
            </div>
          ) : !v?.canStart ? (
            <Alert tone="amber">{v?.reason ?? 'This exam cannot be started right now.'}</Alert>
          ) : (
            <div className="space-y-4">
              <Checkbox checked={agree} onChange={setAgree} label="I have read and understood the instructions. I agree to attempt this exam honestly." />
              <Button size="lg" disabled={!agree} loading={start.isPending} onClick={() => start.mutate(e.id)}>
                Start Exam
              </Button>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
