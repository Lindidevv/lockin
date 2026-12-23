import { z } from 'zod';
import { DOMAIN_IDS } from './brand';

export const METHODS = ['text', 'video', 'pieces', 'game', 'recall'] as const;
export type Method = (typeof METHODS)[number];

/** What each way of learning is called, and the study technique behind it. */
export const METHOD_INFO: Record<Method, { label: string; technique: string }> = {
  text: { label: 'Read it', technique: 'Guess first, then explain why' },
  video: { label: 'Watch it', technique: 'Words and pictures together' },
  pieces: { label: 'Take it to pieces', technique: 'See the parts, then rebuild it' },
  game: { label: 'Play it', technique: 'Pull causes, predict effects' },
  recall: { label: 'Get tested on it', technique: 'Active recall' },
};

const Rated = z.object({ method: z.enum(METHODS), fit: z.number().min(0).max(100), why: z.string().trim().min(3).max(300) });
export const AdviceSchema = z.object({
  title: z.string().trim().min(1).max(140),
  /** Every way of learning, best first. */
  methods: z.array(Rated).length(METHODS.length),
  best: z.array(z.enum(METHODS)).min(1),
  order: z.array(z.enum(METHODS)),
  videoQuery: z.string().max(200),
  topic: z.string().max(60),
  category: z.string().max(40).catch(''),
  domain: z.enum(DOMAIN_IDS).catch('other'),
  related: z.array(z.string().max(300)).max(6),
  /** Set when the student brought a YouTube link. */
  videoId: z.string().regex(/^[\w-]{11}$/).optional(),
  by: z.enum(['ai', 'rules']),
});
export type Advice = z.infer<typeof AdviceSchema>;

export const PathVideoSchema = z.object({
  videoId: z.string().regex(/^[\w-]{11}$/),
  title: z.string().trim().min(1).max(200),
  channel: z.string().max(120).default(''),
  /** As YouTube writes it, such as 12:41. */
  length: z.string().max(12).default(''),
  why: z.string().max(300).default(''),
});
export type PathVideo = z.infer<typeof PathVideoSchema>;

const MomentSchema = z.object({ second: z.number().int().min(0), label: z.string(), concept: z.string().default(''), visual: z.string().default('') });
export type Moment = z.infer<typeof MomentSchema>;

export const PathSchema = z.object({
  title: z.string(),
  why: z.string().default(''),
  methods: z.array(z.enum(METHODS)).min(1),
  videoQuery: z.string().default(''),
  videoId: z.string().optional(),
  /** The note the student was reading when they asked. */
  noteId: z.string().optional(),
  /** True when YouTube would not answer the site, so the PC helper is asked to search instead. */
  searchBlocked: z.boolean().default(false),
  videos: z.array(PathVideoSchema).default([]),
  /** What was brought for it but not read, or not to its end. */
  unread: z.array(z.string()).default([]).catch([]),
  watched: z.object({ videoId: z.string(), summary: z.string().default(''), moments: z.array(MomentSchema) }).optional().catch(undefined),
  /** Why no video could be watched the last time. Empty once one was. */
  videoProblem: z.string().optional().catch(undefined),
  /** The lesson, breakdown and game made for this path, and "done" once its recall cards exist. */
  made: z.record(z.string()).default({}),
});
export type PathBody = z.infer<typeof PathSchema>;

/** The order things are learned in: any video the student brought first, being tested always last. */
export function inOrder(chosen: Method[], order: Method[], ownVideo = false): Method[] {
  const place = (m: Method) => {
    if (m === 'recall') return 99;
    if (m === 'video' && ownVideo) return -1;
    const at = order.indexOf(m);
    return at === -1 ? 20 + METHODS.indexOf(m) : at;
  };
  return [...new Set(chosen)].sort((a, b) => place(a) - place(b));
}

const SIGNS: { method: Method; when: RegExp; why: string }[] = [
  { method: 'game', when: /\b(why|cause[sd]?|affect|effect|inflation|market|econom|supply|demand|rate|feedback|balance|cycle|pse|ndikon)\b/i, why: 'One thing pushes another here, so moving the causes yourself makes it click.' },
  { method: 'video', when: /\b(how to|tie|draw|play|cook|dance|exercise|technique|pronounc\w*|repair|install|si të)\b/i, why: 'This is something you do, and seeing it done beats reading about it.' },
  { method: 'pieces', when: /\b(work|works|engine|machine|system|structure|parts?|inside|cell|heart|brain|protocol|architecture|network|computer|funksionon)\b/i, why: 'It is made of parts that work together, so seeing each part do its job helps most.' },
];
const USUAL: Record<Method, { fit: number; why: string }> = {
  recall: { fit: 70, why: 'Pulling it from memory is what makes it last, whatever the subject.' },
  text: { fit: 65, why: 'A short explanation gives you the words to think about it with.' },
  pieces: { fit: 55, why: 'Useful if you want to see what each part of it does.' },
  video: { fit: 50, why: 'A good video can show what words describe slowly.' },
  game: { fit: 45, why: 'Worth it if you want to feel how the causes fit together.' },
};

/** A plain guess from the wording, for when the AI cannot be asked. */
export function guessAdvice(question: string): Advice {
  const fits = METHODS.map((method) => {
    const sign = SIGNS.findIndex((s) => s.method === method && s.when.test(question));
    return sign >= 0 ? { method, fit: 90 - sign * 2, why: SIGNS[sign].why } : { method, ...USUAL[method] };
  }).sort((a, b) => b.fit - a.fit);
  const best = [...new Set<Method>([fits[0].method, 'text', 'recall'])];
  return {
    title: question.slice(0, 140),
    methods: fits,
    best,
    order: ['text', 'video', 'pieces', 'game', 'recall'],
    videoQuery: `${question.slice(0, 150)} explained`,
    topic: '',
    category: '',
    domain: 'other',
    related: [],
    by: 'rules',
  };
}

const Loose = z.object({
  title: z.string().trim().min(1).catch(''),
  methods: z.array(z.unknown()).catch([]),
  best: z.array(z.unknown()).catch([]),
  order: z.array(z.unknown()).catch([]),
  videoQuery: z.string().catch(''),
});
const isMethod = (m: unknown): m is Method => METHODS.includes(m as Method);

/** Keeps what the model got right and fills the rest with the plain guess. */
export function settleAdvice(raw: unknown, question: string): Advice {
  const guess = guessAdvice(question);
  const read = Loose.safeParse(raw);
  if (!read.success) return guess;
  const rated = new Map<Method, z.infer<typeof Rated>>();
  for (const m of read.data.methods) {
    const one = Rated.safeParse(m);
    if (one.success && !rated.has(one.data.method)) rated.set(one.data.method, one.data);
  }
  if (rated.size === 0) return guess;
  const lowest = Math.min(...[...rated.values()].map((m) => m.fit));
  const rest = guess.methods.filter((m) => !rated.has(m.method)).map((m) => ({ ...m, fit: Math.max(0, Math.min(m.fit, lowest - 1)) }));
  const methods = [...[...rated.values()].sort((a, b) => b.fit - a.fit), ...rest];
  const best = [...new Set(read.data.best.filter(isMethod))];
  return {
    ...guess,
    title: (read.data.title || question).slice(0, 140),
    methods,
    best: best.length > 0 ? best : [methods[0].method, ...(methods[0].method === 'recall' ? [] : (['recall'] as const))],
    order: read.data.order.filter(isMethod),
    videoQuery: (read.data.videoQuery || guess.videoQuery).slice(0, 200),
    by: 'ai',
  };
}

export const youtubeAt = (videoId: string, second: number) => `https://www.youtube.com/watch?v=${videoId}&t=${second}s`;
export const clock = (second: number) => `${Math.floor(second / 60)}:${String(second % 60).padStart(2, '0')}`;

/** The path as a note: the hub its lesson, breakdown and game hang from. */
export function pathAsNote(p: PathBody): string {
  const videos = p.videos.map((v) => `- [${v.title.replace(/[[\]]/g, '')}](https://www.youtube.com/watch?v=${v.videoId})${v.why ? `. ${v.why}` : ''}`);
  const moments = p.watched?.moments.map((m) => `- [${clock(m.second)}](${youtubeAt(p.watched!.videoId, m.second)}) **${m.label}**. ${m.concept}`) ?? [];
  return [
    p.why || `Everything made to learn ${p.title}.`,
    `## How I learned it\n\n${p.methods.map((m) => `- ${METHOD_INFO[m].label}: ${METHOD_INFO[m].technique.toLowerCase()}`).join('\n')}`,
    p.watched?.summary && `## What the video says\n\n${p.watched.summary}`,
    videos.length > 0 && `## Videos\n\n${videos.join('\n')}`,
    moments.length > 0 && `## Moments worth seeing\n\n${moments.join('\n')}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}
