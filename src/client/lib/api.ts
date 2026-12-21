import type { DomainId } from '../../shared/brand';
import type {
  CardDTO,
  FolderWithHealth,
  NoteDTO,
  QuizSessionDTO,
  RadarSummary,
  RetentionHistoryPoint,
  SafeUser,
  SourceDTO,
} from '../../shared/types';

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
  createFolder: (payload: { name: string; domain: DomainId; description?: string }) =>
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
  createNote: (folderId: string, payload: { title: string; contentMd: string }) =>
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
    req<{ note: NoteDTO; correctionsCount: number; proposedCardsCount: number }>(
      `/api/folders/${encodeURIComponent(folderId)}/verify-notes`,
      { method: 'POST' },
    ),

  // Video & Transcript Sources
  addYouTubeSource: (folderId: string, payload: { url: string; titleHint?: string }) =>
    req<{ sourceId: string; status: string; cached: boolean }>(
      `/api/folders/${encodeURIComponent(folderId)}/sources/youtube`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  addTranscriptSource: (
    folderId: string,
    payload: { title: string; url?: string; transcript: string },
  ) =>
    req<{ sourceId: string; status: string }>(
      `/api/folders/${encodeURIComponent(folderId)}/sources/transcript`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  uploadVideoClip: (folderId: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return req<{ sourceId: string; status: string }>(
      `/api/folders/${encodeURIComponent(folderId)}/sources/upload`,
      { method: 'POST', body: form },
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
    req<{ card: CardDTO; analogy: string; usedAi: boolean }>(
      `/api/cards/${encodeURIComponent(cardId)}/reexplain`,
      { method: 'POST' },
    ),
  drillQueue: (opts?: { folderId?: string; cram?: boolean }) => {
    const qs = new URLSearchParams();
    if (opts?.folderId) qs.set('folderId', opts.folderId);
    if (opts?.cram) qs.set('mode', 'cram');
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return req<{ cards: CardDTO[] }>(`/api/drill/queue${suffix}`);
  },
  gradeDrill: (cardId: string, userAnswer: string) =>
    req<{
      grade: {
        score: number;
        passed: boolean;
        recommendedRating: 1 | 2 | 3 | 4;
        feedback: string;
        missedPoints: string[];
      };
    }>('/api/drill/grade', {
      method: 'POST',
      body: JSON.stringify({ cardId, userAnswer }),
    }),
  submitReview: (payload: {
    cardId: string;
    rating: 1 | 2 | 3 | 4;
    userAnswerText?: string;
    aiScore?: number;
    aiFeedback?: string;
    durationMs?: number;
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
    req<{ quiz: QuizSessionDTO }>('/api/quizzes/generate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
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
