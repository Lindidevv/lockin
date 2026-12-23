import type { DomainId, PlanTier } from './brand';

export interface SafeUser {
  id: string;
  email: string;
  name: string;
  plan: PlanTier;
  hasByokKey: boolean;
  geminiKeyLast4: string | null;
  dailyNewCardCap: number;
  decayThreshold: number;
  theme: 'paper' | 'studio';
  createdAt: number;
}

export interface KeyMoment {
  timestampSec: number;
  label: string;
  concept: string;
  visualDetail: string;
}

export interface FormulaOrCode {
  title: string;
  kind: 'code' | 'formula' | 'pattern' | 'diagram';
  language?: string;
  content: string;
  timestampSec?: number;
}

export interface FolderWithHealth {
  id: string;
  parentId: string | null;
  name: string;
  domain: DomainId;
  category: string;
  description: string;
  /** The day of the exam, at midnight UTC. */
  examAt?: number | null;
  lastReviewedAt: number | null;
  createdAt: number;
  updatedAt: number;
  noteCount: number;
  sourceCount: number;
  totalCards: number;
  dueCards: number;
  pendingCards: number;
  meanRetrievability: number; // 0..100
  decayAlert: boolean;
  daysSinceReview: number | null;
}

export type NoteAuthor = 'user' | 'ai_verified' | 'ai_summary';
export const NOTE_ORIGINS = ['', 'hand', 'chatgpt', 'claude', 'gemini', 'video', 'other', 'file', 'lesson', 'vault'] as const;
export type NoteOrigin = (typeof NOTE_ORIGINS)[number];

export interface NoteDTO {
  id: string;
  folderId: string;
  authorType: NoteAuthor;
  /** Where the text came from. Empty when it was typed here. */
  origin: NoteOrigin;
  title: string;
  contentMd: string;
  sourceIds: string[];
  updatedAt: number;
}

export interface SourceDTO {
  id: string;
  folderId: string;
  kind: 'youtube' | 'upload' | 'obsidian' | 'transcript';
  title: string;
  url: string | null;
  videoId: string | null;
  channelName: string | null;
  durationSec: number | null;
  status: 'queued' | 'watching' | 'ready' | 'failed';
  summaryMd: string;
  keyMoments: KeyMoment[];
  formulasOrCode: FormulaOrCode[];
  transcriptExcerpt: string;
  errorMessage: string | null;
  createdAt: number;
}

export interface CardDTO {
  id: string;
  folderId: string;
  folderName?: string;
  folderDomain?: DomainId;
  sourceId: string | null;
  sourceUrl?: string | null;
  sourceTitle?: string | null;
  sourceTimestampSec: number | null;
  cardType: 'recall' | 'interview' | 'scenario';
  frontMd: string;
  backMd: string;
  rubric: string[];
  status: 'pending_approval' | 'active' | 'leech' | 'suspended';
  dueAt: number;
  stability: number;
  difficulty: number;
  reps: number;
  lapses: number;
  fsrsState: number;
  retrievability: number; // 0..100
  lastReviewAt: number | null;
  /** Other ways to ask it, as stored. Only lists carry it. */
  variantsJson?: string;
}

export interface QuizQuestion {
  id: string;
  cardId?: string;
  type: 'recall' | 'interview' | 'scenario' | 'mcq';
  prompt: string;
  options?: string[];
  correctOptionIndex?: number;
  expectedKeyPoints: string[];
  modelAnswer: string;
  sourceRef?: string;
}

export interface QuizAnswer {
  questionId: string;
  userAnswer: string;
  selectedOptionIndex?: number;
  score: number; // 0..100
  passed: boolean;
  feedback: string;
  missedPoints: string[];
}

export interface QuizSessionDTO {
  id: string;
  folderId: string | null;
  folderName?: string;
  triggerType: 'weekly' | 'auto_decay' | 'manual';
  mode: 'recall' | 'interview' | 'hackathon';
  title: string;
  questions: QuizQuestion[];
  answers: QuizAnswer[];
  scorePct: number | null;
  completedAt: number | null;
  createdAt: number;
}

export interface RetentionHistoryPoint {
  date: string;
  retentionPct: number;
  reviews: number;
}

export interface RadarSummary {
  dueTotal: number;
  reviewedToday: number;
  streakDays: number;
  overallRetention: number;
  pendingApprovalTotal: number;
  decayingFolders: FolderWithHealth[];
  folders: FolderWithHealth[];
  quota: {
    plan: PlanTier;
    hasByokKey: boolean;
    videoWatchesUsed: number;
    videoWatchesLimit: number;
    quizGensUsed: number;
    quizGensLimit: number;
  };
}
