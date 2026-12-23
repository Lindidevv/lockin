import { z } from 'zod';

/** What can be handed over in one go. */
export const BRING_FILES = 8;
export const BRING_LINKS = 5;
export const BRING_TEXT = 60_000;
/** Pictures taken out of documents travel beside the files. */
export const BRING_PICTURES = 10;
/** What Gemini reads as it is. Everything else is turned into text before it is sent. */
export const BRING_TYPES = [
  'application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/heic', 'image/heif', 'text/plain', 'text/markdown', 'text/csv',
  'audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/ogg', 'audio/flac', 'audio/aac', 'video/mp4', 'video/quicktime', 'video/webm',
];

const BY_ENDING: Record<string, string> = {
  md: 'text/markdown', markdown: 'text/markdown', txt: 'text/plain', csv: 'text/csv', pdf: 'application/pdf',
  heic: 'image/heic', heif: 'image/heif', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', aac: 'audio/aac', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
};
/** Some systems leave the type of a file empty, so its name decides then. Null when it cannot be read. */
export function readableType(file: { name: string; type: string }): string | null {
  const type = BRING_TYPES.includes(file.type) ? file.type : BY_ENDING[file.name.split('.').pop()?.toLowerCase() ?? ''];
  return type ?? null;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export const unescapeXml = (s: string) =>
  s.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(amp|lt|gt|quot|apos|nbsp));/gi, (all, dec?: string, hex?: string, name?: string) => {
    if (name) return ENTITIES[name.toLowerCase()];
    const code = dec ? Number(dec) : parseInt(hex!, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });
/** The words of a web page, without its menus and scripts. */
export function pageText(html: string, most: number): { title: string; text: string } {
  const clean = (s: string) => unescapeXml(s.replace(/<[^>]+>/g, ' ')).replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
  const body = html.replace(/<(script|style|nav|header|footer|aside|form|svg|noscript|title)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
  return { title: clean(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').slice(0, 200), text: clean(body.replace(/<\/(p|div|li|h\d|tr|section|br)>|<br\s*\/?>/gi, '\n')).slice(0, most) };
}

const LINK = /https?:\/\/[^\s<>"')\]]+/g;
export const linksIn = (text: string): string[] => [...new Set((text.match(LINK) ?? []).map((l) => l.replace(/[.,;:!?]+$/, '')))];
export const isVideo = (link: string) => /^https?:\/\/(\w+\.)?(youtube\.com|youtu\.be)\//i.test(link);
/** A short question, with at most one video in it, needs no reading first. */
export function needsReading(text: string, files: number): boolean {
  const links = linksIn(text);
  return files > 0 || text.trim().length > 500 || links.length > 1 || links.some((l) => !isVideo(l));
}

export const TopicSchema = z.object({ title: z.string(), why: z.string().default(''), noteId: z.string(), video: z.string().optional(), /** Other videos brought for it, not watched by themselves. */ more: z.array(z.string()).optional() });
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
