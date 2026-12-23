import { z } from 'zod';
import type { AnatomySpec } from './anatomy';
import { DOMAIN_IDS } from './brand';
import type { GameSpec } from './game';
import type { PathBody } from './path';
import type { Checked, Proofed } from './second-look';

const ProposedCard = z.object({ frontMd: z.string().min(3).max(2000), backMd: z.string().min(3).max(4000) });
export const ProposedCards = z.object({ cards: z.array(ProposedCard).max(12) });

export const LessonSchema = z.object({
  title: z.string().min(3).max(140),
  guess: z.object({ question: z.string().min(5), answer: z.string().min(2) }),
  parts: z
    .array(
      z.object({
        heading: z.string().min(2).max(120),
        body: z.string().min(5),
        why: z.string().default(''),
        /** Shown after the student has tried. Empty in lessons made before it existed. */
        whyAnswer: z.string().default(''),
        cites: z.array(z.number().int()).default([]),
      }),
    )
    .min(1)
    .max(6),
  analogy: z.string().default(''),
  explainPrompt: z.string().min(5),
  keyPoints: z.array(z.string().min(3)).min(1).max(8),
  cards: z.array(ProposedCard).max(8).default([]),
  missing: z.string().default(''),
});

/** Where something new belongs among what is already known. Numbers point into the list that was sent. */
export const PlaceSchema = z
  .object({
    topic: z.string().trim().max(60).catch(''),
    category: z.string().trim().max(40).catch(''),
    domain: z.enum(DOMAIN_IDS).catch('other'),
    related: z.array(z.number().int()).catch([]),
    /** The student's notes it drew on. Left out when the model did not say. */
    used: z.array(z.number().int()).optional().catch(undefined),
  })
  .catch({ topic: '', category: '', domain: 'other', related: [] });
export type Place = z.infer<typeof PlaceSchema>;

/** The note a lesson, game or breakdown was saved as, by itself, when it was made. */
export const SavedSchema = z.object({
  noteId: z.string(),
  folderId: z.string(),
  folderName: z.string(),
  related: z.array(z.string()).default([]),
});
export type Saved = z.infer<typeof SavedSchema>;

export interface LessonSource {
  id: string;
  title: string;
  folderId: string;
  folderName: string;
}

export type LessonBody = z.infer<typeof LessonSchema> & { sources: LessonSource[] };
interface Made {
  id: string;
  question: string;
  createdAt: number;
  saved?: Saved;
  checked?: Checked;
  proofed?: Proofed;
}
export type LessonDTO = LessonBody & Made;
export interface GameDTO extends Made {
  spec: GameSpec;
  sources: LessonSource[];
}
export interface AnatomyDTO extends Made {
  spec: AnatomySpec;
  sources: LessonSource[];
}
/** Several of them in one lesson, with videos and questions. */
export interface PathDTO extends Made, PathBody {
  /** Seconds of the watched video that have a picture. */
  frames: number[];
}
/** A question asked while learning, and its answer. */
export interface AskDTO {
  id: string;
  question: string;
  answer: string;
  /** Offered when the answer is worth remembering. */
  card?: { front: string; back: string };
  kept: boolean;
  createdAt: number;
}
/** What the tutor makes in one go. A path is put together from these. */
export type PieceKind = 'lesson' | 'game' | 'anatomy';
export type LearnKind = PieceKind | 'path';
/** One learned thing on its way to the vault. */
export interface LearnedExport {
  id: string;
  kind: LearnKind | 'note';
  title: string;
  topic: string;
  domain: string;
  contentMd: string;
  /** Titles of the notes it is joined to. */
  links: string[];
  createdAt: number;
  updatedAt: number;
}
export interface LessonListItem {
  id: string;
  kind: LearnKind;
  title: string;
  createdAt: number;
}

/** Vault pages open with a block of settings that is noise to a reader and to the tutor. */
export function withoutFrontmatter(md: string): string {
  return md.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/, '').trimStart();
}
