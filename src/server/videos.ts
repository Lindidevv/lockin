import { eq } from 'drizzle-orm';
import { videoCache } from '../db/schema';
import type { Moment, PathVideo } from '../shared/path';
import { GEMINI_MODEL, watchVideoWithGemini, type VideoAnalysisOutput } from './gemini';
import type { AppDatabase } from './types';

/** Cuts one JSON object out of a page, however many braces its strings contain. */
function jsonAt(page: string, start: number): unknown {
  let depth = 0;
  let quoted = false;
  for (let i = start; i < page.length; i++) {
    const ch = page[i];
    if (quoted) {
      if (ch === '\\') i++;
      else if (ch === '"') quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return JSON.parse(page.slice(start, i + 1));
  }
  return null;
}

interface Renderer {
  videoId?: string;
  title?: { runs?: { text?: string }[] };
  ownerText?: { runs?: { text?: string }[] };
  lengthText?: { simpleText?: string };
}

/** The videos on a YouTube results page. Empty when the page is something else, such as a consent screen. */
export function parseSearch(page: string): PathVideo[] {
  const mark = page.indexOf('ytInitialData = {');
  if (mark === -1) return [];
  let data: unknown;
  try {
    data = jsonAt(page, page.indexOf('{', mark));
  } catch {
    return [];
  }
  const found = new Map<string, PathVideo>();
  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    const v = (node as { videoRenderer?: Renderer }).videoRenderer;
    const title = v?.title?.runs?.map((r) => r.text ?? '').join('').trim();
    // Live streams have no length, and are no use for finding a moment again.
    if (v?.videoId && title && v.lengthText?.simpleText && !found.has(v.videoId)) {
      found.set(v.videoId, { videoId: v.videoId, title: title.slice(0, 200), channel: (v.ownerText?.runs?.[0]?.text ?? '').slice(0, 120), length: v.lengthText.simpleText, why: '' });
    }
    for (const child of Object.values(node)) walk(child);
  };
  walk(data);
  return [...found.values()];
}

/** Searches YouTube the way a browser would. Null when YouTube will not answer. */
export async function searchYouTube(query: string): Promise<PathVideo[] | null> {
  try {
    const res = await fetch(`https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=en`, {
      headers: { 'Accept-Language': 'en-US,en;q=0.9', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' },
      signal: AbortSignal.timeout(12_000),
    });
    const found = res.ok ? parseSearch(await res.text()) : [];
    return found.length > 0 ? found.slice(0, 12) : null;
  } catch {
    return null;
  }
}

export async function videoTitle(videoId: string): Promise<{ title: string; channel: string } | null> {
  try {
    const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}`, { signal: AbortSignal.timeout(6_000) });
    if (!res.ok) return null;
    const data = (await res.json()) as { title?: string; author_name?: string };
    return data.title ? { title: data.title.slice(0, 200), channel: (data.author_name ?? '').slice(0, 120) } : null;
  } catch {
    return null;
  }
}

const minutes = (length: string) => length.split(':').reduce((sum, part) => sum * 60 + Number(part), 0) / 60;
/** Without AI, the first results of a sensible length are a fair choice. */
export const sensible = (found: PathVideo[]) => {
  const fit = found.filter((v) => !v.length || (minutes(v.length) >= 2 && minutes(v.length) <= 25));
  return (fit.length > 0 ? fit : found).slice(0, 3);
};

export async function cachedVideo(db: AppDatabase, videoId: string) {
  return (await db.select().from(videoCache).where(eq(videoCache.videoId, videoId)).limit(1))[0] ?? null;
}

/** Has Gemini watch a public video, and remembers the result so nobody pays for it twice. */
export async function watchAndRemember(db: AppDatabase, apiKey: string, videoId: string, folder: { name: string; domain: string }): Promise<VideoAnalysisOutput> {
  const analysis = await watchVideoWithGemini({ apiKey, folderName: folder.name, domain: folder.domain, youtubeUrl: `https://www.youtube.com/watch?v=${videoId}` });
  await db
    .insert(videoCache)
    .values({
      videoId,
      title: analysis.title,
      channelName: analysis.channelName,
      durationSec: null,
      model: GEMINI_MODEL,
      summaryMd: analysis.summaryMd,
      aiReferenceMd: analysis.aiReferenceMd,
      keyMomentsJson: JSON.stringify(analysis.keyMoments),
      formulasOrCodeJson: JSON.stringify(analysis.formulasOrCode),
      suggestedCardsJson: JSON.stringify(analysis.suggestedCards),
      cachedAt: Date.now(),
    })
    .onConflictDoNothing();
  return analysis;
}

/** Key moments in the shape a path keeps, in the order they happen. None can come after the video ends. */
export function asMoments(raw: unknown, length = ''): Moment[] {
  if (!Array.isArray(raw)) return [];
  const end = length ? minutes(length) * 60 : Infinity;
  return (raw as { timestampSec?: number; label?: string; concept?: string; visualDetail?: string }[])
    .filter((m) => Number.isFinite(m?.timestampSec) && m.label)
    .map((m) => ({ second: Math.max(0, Math.round(m.timestampSec!)), label: m.label!, concept: m.concept ?? '', visual: m.visualDetail ?? '' }))
    .filter((m) => m.second < end)
    .sort((a, b) => a.second - b.second)
    .filter((m, i, all) => i === 0 || m.second !== all[i - 1].second)
    .slice(0, 8);
}
