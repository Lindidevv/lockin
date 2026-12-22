import { z } from 'zod';

/** What can be handed over in one go. */
export const BRING_FILES = 8;
export const BRING_LINKS = 5;
export const BRING_TEXT = 60_000;
export const BRING_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/heic', 'image/heif', 'text/plain', 'text/markdown', 'text/csv'];
export const BRING_ACCEPT = [...BRING_TYPES, '.md', '.txt', '.csv', '.pdf'].join(',');

const BY_ENDING: Record<string, string> = { md: 'text/markdown', markdown: 'text/markdown', txt: 'text/plain', csv: 'text/csv', pdf: 'application/pdf', heic: 'image/heic', heif: 'image/heif', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
/** Some systems leave the type of a file empty, so its name decides then. Null when it cannot be read. */
export function readableType(file: { name: string; type: string }): string | null {
  const type = BRING_TYPES.includes(file.type) ? file.type : BY_ENDING[file.name.split('.').pop()?.toLowerCase() ?? ''];
  return type ?? null;
}

const LINK = /https?:\/\/[^\s<>"')\]]+/g;
export const linksIn = (text: string): string[] => [...new Set((text.match(LINK) ?? []).map((l) => l.replace(/[.,;:!?]+$/, '')))];
/** A short question, with at most one video in it, needs no reading first. */
export function needsReading(text: string, files: number): boolean {
  const links = linksIn(text);
  return files > 0 || text.trim().length > 500 || links.length > 1 || links.some((l) => !/youtu\.?be/i.test(l));
}

export const TopicSchema = z.object({ title: z.string(), why: z.string().default(''), noteId: z.string(), video: z.string().optional() });
export type PlanTopic = z.infer<typeof TopicSchema>;

export interface StudyPlan {
  id: string;
  title: string;
  createdAt: number;
  topics: (PlanTopic & { lessonId?: string })[];
  /** Which topic to begin with, counted from 0. */
  start: number;
  /** What was not read, or not to its end, each as a sentence. */
  unread: string[];
}
/** What to ask for when a topic is picked. A video it came from is watched first. */
export const askFor = (t: PlanTopic) => (t.video ? `${t.title} https://youtu.be/${t.video}` : t.title);
