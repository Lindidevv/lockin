import type { DomainId } from '../../shared/brand';
import type { KnowledgeGraph } from '../../shared/graph';
import type { Library, TidyChoice, TidyPlan } from '../../shared/library';
import type { Proofed } from '../../shared/second-look';
import type { AnatomyDTO, AskDTO, GameDTO, LessonDTO, LessonListItem, PathDTO } from '../../shared/learn';
import type { Advice, Method } from '../../shared/path';
import type { TodayItem, TodayPlan } from '../../shared/today';
import type { WeakCard } from '../../shared/weak';
import type { StudyPlan } from '../../shared/bring';
import type {
  CardDTO,
  FolderWithHealth,
  NoteDTO,
  NoteOrigin,
  QuizSessionDTO,
  RadarSummary,
  RetentionHistoryPoint,
  SafeUser,
  SourceDTO,
} from '../../shared/types';

import { timed } from './timed';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: 'include',
    ...init,
    headers: {
      ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(init?.headers ?? {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new ApiError(data.error || `Request failed (${res.status})`, res.status);
  }
  return data;
}

/** Minutes ahead of UTC, so today starts at the student's own midnight. */
const tz = () => -new Date().getTimezoneOffset();

export interface RecallGrade {
  score: number;
  passed: boolean;
  recommendedRating: 1 | 2 | 3 | 4;
  feedback: string;
  missedPoints: string[];
  /** No AI read this one: only the words were compared. */
  unchecked?: boolean;
  /** Aimed at the biggest gap. Missing when no AI did the checking. */
  nextQuestion?: string;
}

export interface AskPayload {
  question: string;
  noteId?: string;
  /** The lesson, game or breakdown this one grew out of. The two stay joined. */
  fromId?: string;
}

export const api = {
  // Auth
  me: () => req<{ user: SafeUser | null }>('/api/auth/me'),
  authConfig: () =>
    req<{ turnstileSiteKey: string | null; googleOAuthEnabled: boolean }>('/api/auth/config'),
  register: (payload: {
    name: string;
    email: string;
    password: string;
    turnstileToken?: string;
  }) =>
    req<{ user: SafeUser }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  login: (payload: { email: string; password: string }) =>
    req<{ user: SafeUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  logout: () => req<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  // Radar & Folders
  radar: () => req<RadarSummary>('/api/radar'),
  listFolders: () => req<{ folders: FolderWithHealth[] }>('/api/folders'),
  createFolder: (payload: { name: string; domain: DomainId; category?: string; description?: string }) =>
    req<{ folder: FolderWithHealth }>('/api/folders', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getFolder: (id: string) =>
    req<{
      folder: FolderWithHealth;
      notes: NoteDTO[];
      sources: SourceDTO[];
      cards: CardDTO[];
      quizzes: QuizSessionDTO[];
    }>(`/api/folders/${encodeURIComponent(id)}`),
  deleteFolder: (id: string) =>
    req<{ ok: boolean }>(`/api/folders/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  folderRetentionHistory: (id: string) =>
    req<{
      history: RetentionHistoryPoint[];
      currentRetention: number;
      decayThresholdPct: number;
    }>(`/api/folders/${encodeURIComponent(id)}/retention-history`),

  // Notes
  createNote: (folderId: string, payload: { title: string; contentMd: string; origin?: NoteOrigin }) =>
    req<{ note: NoteDTO }>(`/api/folders/${encodeURIComponent(folderId)}/notes`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateNote: (noteId: string, payload: { folderId: string; title: string; contentMd: string }) =>
    req<{ note: NoteDTO }>(`/api/notes/${encodeURIComponent(noteId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteNote: (noteId: string) =>
    req<{ ok: boolean }>(`/api/notes/${encodeURIComponent(noteId)}`, { method: 'DELETE' }),
  verifyFolderNotes: (folderId: string) =>
    timed('verify', req<{ note: NoteDTO; correctionsCount: number; proposedCardsCount: number }>(
      `/api/folders/${encodeURIComponent(folderId)}/verify-notes`,
      { method: 'POST' },
    )),

  getNote: (noteId: string) => req<{ note: NoteDTO }>(`/api/notes/${encodeURIComponent(noteId)}`),
  suggestCards: (noteId: string) =>
    timed('recall', req<{ proposed: number }>(`/api/notes/${encodeURIComponent(noteId)}/cards`, { method: 'POST' })),
  graph: () => req<KnowledgeGraph>('/api/graph'),

  // Lessons and games
  createLesson: (payload: AskPayload) =>
    timed('lesson', req<{ lesson: LessonDTO }>('/api/lessons', { method: 'POST', body: JSON.stringify(payload) })),
  createAnatomy: (payload: AskPayload) =>
    timed('anatomy', req<{ anatomy: AnatomyDTO }>('/api/anatomies', { method: 'POST', body: JSON.stringify(payload) })),
  createGame: (payload: AskPayload) =>
    timed('game', req<{ game: GameDTO }>('/api/games', { method: 'POST', body: JSON.stringify(payload) })),
  listLessons: () => req<{ lessons: LessonListItem[] }>('/api/lessons'),
  getLesson: (id: string) =>
    req<{ lesson?: LessonDTO; game?: GameDTO; anatomy?: AnatomyDTO; path?: PathDTO }>(`/api/lessons/${encodeURIComponent(id)}`),
  deleteLesson: (id: string) =>
    req<{ ok: boolean }>(`/api/lessons/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  keepLesson: (id: string, payload: { folderId: string; cards: { frontMd: string; backMd: string }[] }) =>
    req<{ note: NoteDTO; cards: number }>(`/api/lessons/${encodeURIComponent(id)}/keep`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  explainLesson: (id: string, answer: string) =>
    timed('grade', req<{ grade: RecallGrade }>(`/api/lessons/${encodeURIComponent(id)}/explain`, {
      method: 'POST',
      body: JSON.stringify({ answer }),
    })),
  explainTopic: (folderId: string, answer: string) =>
    timed('grade', req<{ grade: RecallGrade; missed: { id: string; frontMd: string; backMd: string }[]; checked: number }>(
      `/api/folders/${encodeURIComponent(folderId)}/explain`,
      { method: 'POST', body: JSON.stringify({ answer }) },
    )),

  // Video & Transcript Sources
  addYouTubeSource: (folderId: string, payload: { url: string; titleHint?: string }) =>
    timed('watch', req<{ sourceId: string; status: string; error?: string | null; cached: boolean }>(
      `/api/folders/${encodeURIComponent(folderId)}/sources/youtube`,
      { method: 'POST', body: JSON.stringify(payload) },
    )),
  addTranscriptSource: (
    folderId: string,
    payload: { title: string; url?: string; transcript: string },
  ) =>
    timed('watch', req<{ sourceId: string; status: string }>(
      `/api/folders/${encodeURIComponent(folderId)}/sources/transcript`,
      { method: 'POST', body: JSON.stringify(payload) },
    )),
  uploadVideoClip: (folderId: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return timed(
      'upload',
      req<{ sourceId: string; status: string; error?: string | null }>(`/api/folders/${encodeURIComponent(folderId)}/sources/upload`, { method: 'POST', body: form }),
    );
  },

  // Cards & Drill
  createCard: (
    folderId: string,
    payload: {
      cardType: 'recall' | 'interview' | 'scenario';
      frontMd: string;
      backMd: string;
      rubric?: string[];
    },
  ) =>
    req<{ card: CardDTO }>(`/api/folders/${encodeURIComponent(folderId)}/cards`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  approveCards: (cardIds: string[]) =>
    req<{ approvedCount: number }>('/api/cards/approve', {
      method: 'POST',
      body: JSON.stringify({ cardIds }),
    }),
  deleteCard: (cardId: string) =>
    req<{ ok: boolean }>(`/api/cards/${encodeURIComponent(cardId)}`, { method: 'DELETE' }),
  reexplainCard: (cardId: string) =>
    timed('reexplain', req<{ card: CardDTO; analogy: string; usedAi: boolean }>(
      `/api/cards/${encodeURIComponent(cardId)}/reexplain`,
      { method: 'POST' },
    )),
  // Guided lessons
  adviseMethods: (payload: { question: string; noteId?: string }) =>
    timed('advise', req<{ advice: Advice }>('/api/learn/advise', { method: 'POST', body: JSON.stringify(payload) })),
  /** `one` puts everything together as one topic. Otherwise it is split into topics to pick from. */
  bring: (text: string, files: File[], one = false) => {
    const form = new FormData();
    if (one) form.append('as', 'one');
    form.append('text', text);
    for (const f of files) form.append('files', f);
    return timed('bring', req<{ plan: StudyPlan }>('/api/learn/bring', { method: 'POST', body: form }));
  },
  listPlans: () => req<{ plans: StudyPlan[] }>('/api/plans'),
  deletePlan: (id: string) => req<{ ok: boolean }>(`/api/plans/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  /** Speech, written down. */
  hear: (audio: Blob) => timed('speech', req<{ text: string }>('/api/speech', { method: 'POST', body: audio, headers: { 'Content-Type': audio.type } })),
  createPath: (payload: { question: string; noteId?: string; methods: Method[]; advice: Advice; more?: string[]; unread?: string[] }) =>
    req<{ path: PathDTO }>('/api/paths', { method: 'POST', body: JSON.stringify(payload) }),
  findVideos: (id: string) => timed('videos', req<{ path: PathDTO }>(`/api/paths/${encodeURIComponent(id)}/videos`, { method: 'POST' })),
  watchVideo: (id: string, videoId: string, title?: string) =>
    timed('watch', req<{ path: PathDTO }>(`/api/paths/${encodeURIComponent(id)}/watch`, { method: 'POST', body: JSON.stringify({ videoId, title }) })),
  pathRecall: (id: string) => timed('recall', req<{ items: TodayItem[]; proofed?: Proofed }>(`/api/paths/${encodeURIComponent(id)}/recall`, { method: 'POST' })),

  // Questions asked inside a lesson
  asks: (lessonId: string) => req<{ asks: AskDTO[] }>(`/api/lessons/${encodeURIComponent(lessonId)}/asks`),
  ask: (lessonId: string, question: string) => timed('ask', req<{ ask: AskDTO }>(`/api/lessons/${encodeURIComponent(lessonId)}/ask`, { method: 'POST', body: JSON.stringify({ question }) })),
  keepAsk: (id: string) => req<{ ok: boolean }>(`/api/asks/${encodeURIComponent(id)}/keep`, { method: 'POST' }),

  // Finding and filing
  library: (q: string, all: boolean) => req<Library>(`/api/library?q=${encodeURIComponent(q)}${all ? '&all=1' : ''}`),
  revise: (what: { noteIds: string[]; cardIds: string[] }) => req<{ items: TodayItem[] }>('/api/revise', { method: 'POST', body: JSON.stringify(what) }),
  moveNote: (noteId: string, to: { folderId: string } | { topic: string; category: string }) =>
    req<{ saved: { noteId: string; folderId: string; folderName: string } }>(`/api/notes/${encodeURIComponent(noteId)}/move`, { method: 'PUT', body: JSON.stringify(to) }),
  setCategory: (folderId: string, category: string) => req<{ category: string }>(`/api/folders/${encodeURIComponent(folderId)}/category`, { method: 'PUT', body: JSON.stringify({ category }) }),
  tidy: () => timed('tidy', req<TidyPlan>('/api/tidy', { method: 'POST' })),
  applyTidy: (plan: TidyChoice) =>
    req<{ topics: number; notes: number }>('/api/tidy/apply', { method: 'POST', body: JSON.stringify(plan) }),

  // Today's revision
  today: () => req<TodayPlan>(`/api/today?tz=${tz()}`),
  prepareToday: (more: boolean) => req<{ written: number }>(`/api/today/prepare?tz=${tz()}${more ? '&more=1' : ''}`, { method: 'POST' }),
  todayItems: (more: boolean) => req<{ items: TodayItem[] }>(`/api/today/items?tz=${tz()}${more ? '&more=1' : ''}`),
  gradeToday: (id: string, format: 'teach' | 'picture', answer: string) =>
    timed('grade', req<{ grade: RecallGrade }>('/api/today/grade', { method: 'POST', body: JSON.stringify({ id, format, answer }) })),
  reminders: () => req<{ key: string | null; devices: { endpoint: string; hour: number }[] }>('/api/reminders'),
  saveReminder: (r: { endpoint: string; hour: number; tz: string }) => req<{ ok: true }>('/api/reminders', { method: 'PUT', body: JSON.stringify(r) }),
  deleteReminder: (endpoint: string) => req<{ ok: true }>('/api/reminders', { method: 'DELETE', body: JSON.stringify({ endpoint }) }),
  weak: () => req<{ spots: WeakCard[]; items: TodayItem[] }>('/api/weak'),
  setExam: (folderId: string, date: string | null) => req<{ examAt: number | null }>(`/api/folders/${folderId}/exam`, { method: 'PUT', body: JSON.stringify({ date }) }),
  reviewToday: (payload: { id: string; rating: 1 | 2 | 3 | 4; format?: TodayItem['format']; userAnswerText?: string; aiScore?: number; aiFeedback?: string; missed?: string[]; durationMs?: number; submission?: string }) =>
    req<{ review: { cardId: string; nextDueAt: number } }>('/api/today/review', { method: 'POST', keepalive: true, body: JSON.stringify(payload) }),

  drillQueue: (opts?: { folderId?: string; cram?: boolean; mix?: boolean }) => {
    const qs = new URLSearchParams();
    if (opts?.folderId) qs.set('folderId', opts.folderId);
    if (opts?.cram) qs.set('mode', 'cram');
    else if (opts?.mix) qs.set('mode', 'mix');
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return req<{ cards: CardDTO[] }>(`/api/drill/queue${suffix}`);
  },
  gradeDrill: (cardId: string, userAnswer: string) =>
    timed('grade', req<{ grade: RecallGrade }>('/api/drill/grade', {
      method: 'POST',
      body: JSON.stringify({ cardId, userAnswer }),
    })),
  submitReview: (payload: {
    cardId: string;
    rating: 1 | 2 | 3 | 4;
    userAnswerText?: string;
    aiScore?: number;
    aiFeedback?: string;
    missed?: string[];
    durationMs?: number;
    /** The same for every try at saving one answer, so it is never counted twice. */
    submission?: string;
  }) =>
    req<{
      review: {
        cardId: string;
        nextDueAt: number;
        scheduledDays: number;
        stability: number;
        isLeech: boolean;
        retrievabilityAfter: number;
      };
    }>('/api/drill/review', {
      method: 'POST',
      keepalive: true,
      body: JSON.stringify(payload),
    }),

  // Quizzes
  listQuizzes: (folderId?: string) =>
    req<{ quizzes: QuizSessionDTO[] }>(
      folderId ? `/api/quizzes?folderId=${encodeURIComponent(folderId)}` : '/api/quizzes',
    ),
  generateQuiz: (payload: {
    folderId?: string | null;
    mode: 'recall' | 'interview' | 'hackathon';
    triggerType: 'weekly' | 'auto_decay' | 'manual';
    questionCount?: number;
  }) =>
    timed('quiz', req<{ quiz: QuizSessionDTO }>('/api/quizzes/generate', {
      method: 'POST',
      body: JSON.stringify(payload),
    })),
  getQuiz: (id: string) => req<{ quiz: QuizSessionDTO }>(`/api/quizzes/${encodeURIComponent(id)}`),
  submitQuiz: (
    id: string,
    responses: Array<{ questionId: string; userAnswer: string; selectedOptionIndex?: number }>,
  ) =>
    req<{ quiz: QuizSessionDTO }>(`/api/quizzes/${encodeURIComponent(id)}/submit`, {
      method: 'POST',
      body: JSON.stringify({ responses }),
    }),

  // Settings & Tokens
  updateSettings: (
    patch: Partial<{
      name: string;
      dailyNewCardCap: number;
      decayThreshold: number;
      theme: 'paper' | 'studio';
    }>,
  ) =>
    req<{ user: SafeUser }>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  saveByokKey: (geminiApiKey: string) =>
    req<{ user: SafeUser }>('/api/settings/byok', {
      method: 'PUT',
      body: JSON.stringify({ geminiApiKey }),
    }),
  deleteByokKey: () => req<{ user: SafeUser }>('/api/settings/byok', { method: 'DELETE' }),
  listImportTokens: () =>
    req<{
      tokens: Array<{
        id: string;
        label: string;
        prefix: string;
        lastUsedAt: number | null;
        createdAt: number;
      }>;
    }>('/api/import-tokens'),
  createImportToken: (label: string) =>
    req<{ id: string; label: string; token: string; prefix: string }>('/api/import-tokens', {
      method: 'POST',
      body: JSON.stringify({ label }),
    }),
  deleteImportToken: (id: string) =>
    req<{ ok: boolean }>(`/api/import-tokens/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};
