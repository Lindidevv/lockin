import { z } from 'zod';
import type { GameSpec } from './game';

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

export interface LessonSource {
  id: string;
  title: string;
  folderId: string;
  folderName: string;
}

export type LessonBody = z.infer<typeof LessonSchema> & { sources: LessonSource[] };
export type LessonDTO = LessonBody & { id: string; question: string; createdAt: number };
export interface GameDTO {
  id: string;
  question: string;
  createdAt: number;
  spec: GameSpec;
  sources: LessonSource[];
}
export interface LessonListItem {
  id: string;
  kind: 'lesson' | 'game';
  title: string;
  createdAt: number;
}

/** Vault pages open with a block of settings that is noise to a reader and to the tutor. */
export function withoutFrontmatter(md: string): string {
  return md.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/, '').trimStart();
}
