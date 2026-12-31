export type QType = 'SINGLE_CHOICE' | 'MULTIPLE_CHOICE' | 'TRUE_FALSE' | 'NUMERICAL' | 'FILL_BLANK' | 'MATCH_FOLLOWING' | 'ASSERTION_REASON' | 'COMPREHENSION' | 'IMAGE_BASED' | 'AUDIO_VIDEO';

export interface MediaRef {
  id: string;
  kind: 'IMAGE' | 'AUDIO' | 'VIDEO';
  mimeType?: string;
  name?: string;
}

export type Response = { selected: string[] } | { value: string } | { blanks: string[] } | { matches: Record<string, string> } | null;

export interface QuestionState {
  visited: boolean;
  markedForReview: boolean;
  response: Response;
  seq: number;
}

export interface CandidateQuestion {
  id: string;
  number: number;
  sectionKey: string;
  type: QType;
  marks: number;
  negativeMarks: number;
  partialAllowed: boolean;
  text: string;
  media: MediaRef[];
  selectionMode?: 'SINGLE' | 'MULTIPLE';
  options?: { key: string; text: string; mediaId: string | null }[];
  reason?: string;
  passage?: { code: string; title: string | null; body: string };
  blanksCount?: number;
  left?: { id: string; text: string }[];
  right?: { id: string; text: string }[];
  state: QuestionState;
}

export interface AttemptPayload {
  attempt: {
    id: string;
    status: 'IN_PROGRESS' | 'SUBMITTED' | 'AUTO_SUBMITTED' | 'INVALIDATED';
    attemptNumber: number;
    startedAt: string;
    deadlineAt: string;
    submittedAt: string | null;
    submitType: string | null;
    serverNow: string;
    exam: { id: string; name: string; slug: string; code: string; durationMinutes: number; instructions: string | null };
  };
  settings: {
    timerWarnings: number[];
    autosaveIntervalSeconds: number;
    saveGraceSeconds: number;
    negativeMarkingEnabled: boolean;
    security: { fullScreen: 'OFF' | 'PROMPT'; detectTabSwitch: boolean; maxTabSwitches: number | null; blockCopyPaste: boolean };
    navigationMode: string;
  };
  sections: { key: string; name: string; instructions: string | null; subjectName: string | null }[];
  questions: CandidateQuestion[];
}

export type PaletteState = 'NOT_VISITED' | 'NOT_ANSWERED' | 'ANSWERED' | 'MARKED' | 'ANSWERED_MARKED';

export function paletteState(s: Pick<QuestionState, 'visited' | 'markedForReview' | 'response'>): PaletteState {
  const answered = s.response !== null && s.response !== undefined;
  if (s.markedForReview) return answered ? 'ANSWERED_MARKED' : 'MARKED';
  if (answered) return 'ANSWERED';
  return s.visited ? 'NOT_ANSWERED' : 'NOT_VISITED';
}

/** Mirrors server normalisation so empty answers count as unanswered. */
export function normalize(type: QType, r: Response): Response {
  if (!r) return null;
  if ('selected' in r) return r.selected.length ? { selected: [...r.selected].sort() } : null;
  if ('value' in r) return r.value.trim() === '' ? null : { value: r.value.trim() };
  if ('blanks' in r) return r.blanks.some((b) => b.trim() !== '') ? r : null;
  if ('matches' in r) {
    const m = Object.fromEntries(Object.entries(r.matches).filter(([, v]) => v));
    return Object.keys(m).length ? { matches: m } : null;
  }
  void type;
  return r;
}

export const LETTERS = 'ABCDEF';
