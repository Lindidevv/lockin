#!/usr/bin/env node
/**
 * Does the two things the LockIn site cannot do by itself, from your own PC:
 *   - takes sharp screenshots of the video moments in your lessons
 *   - searches YouTube, with agent-reach, for lessons where YouTube would not answer the site
 *
 *   node tools/study-helper.mjs               do what is waiting, once
 *   node tools/study-helper.mjs --install     do that every 10 minutes (Windows Task Scheduler)
 *
 * Needs yt-dlp, ffmpeg and agent-reach. LOCKIN_URL and LOCKIN_TOKEN come from .env.vault, the same
 * as for sync-to-vault. YTDLP can name another yt-dlp there.
 */
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const ID = /(?:v=|youtu\.be\/|shorts\/)([\w-]{11})(?![\w-])/;

export function toVideos(items) {
  return (Array.isArray(items) ? items : []).flatMap((i) => {
    const videoId = i?.url?.match?.(ID)?.[1];
    return videoId && i.title ? [{ videoId, title: String(i.title).slice(0, 200), channel: String(i.author ?? '').slice(0, 120) }] : [];
  });
}

/** `search` and `capture` throw when YouTube refuses, so that work waits. Null means this moment has no picture to take. */
export async function helpOut({ call, search, capture }) {
  const { searches = [], frames = [] } = await call('GET', '/api/helper/work');
  const report = { searched: 0, captured: 0, failed: 0, later: 0 };
  for (const [i, s] of searches.entries()) {
    let videos;
    try {
      videos = await search(s.query);
    } catch {
      report.later += searches.length - i;
      break;
    }
    await call('POST', `/api/helper/videos/${encodeURIComponent(s.pathId)}`, { videos });
    report.searched++;
  }
  const refused = new Set();
  for (const f of frames) {
    let jpeg;
    try {
      if (refused.has(f.videoId)) throw new Error('refused');
      jpeg = await capture(f.videoId, f.second);
    } catch {
      refused.add(f.videoId);
      report.later++;
      continue;
    }
    await call('PUT', `/api/helper/frames/${f.videoId}/${f.second}`, jpeg ? { jpeg } : { failed: true });
    report[jpeg ? 'captured' : 'failed']++;
  }
  return report;
}

async function search(query) {
  // A query can never be read as an option, or by a shell.
  const { stdout } = await run('agent-reach', ['youtube', 'search', query.replace(/^-+/, ''), '--limit', '8'], { timeout: 90_000, windowsHide: true }).catch((err) => {
    if (err.code === 'ENOENT') console.error('agent-reach is not installed, so lessons without videos keep waiting.');
    return { stdout: err.stdout ?? '' };
  });
  const result = JSON.parse(stdout);
  if (!result.ok) throw new Error(result.error?.code ?? 'search failed');
  return toVideos(result.items);
}

const GONE = /video unavailable|private video|has been removed|members-only|confirm your age|exceeds max-filesize|larger than max-filesize/i;

/**
 * Takes pictures of moments. Each video is downloaded once, because YouTube stalls when asked for
 * single frames, and everything is deleted by `clean`.
 */
function camera(ytdlp) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lockin-'));
  const files = new Map();
  /** The path of the video, or null when nobody can ever download it. Throws when it may work later. */
  async function download(videoId) {
    const where = path.join(dir, videoId);
    const args = ['-q', '--no-warnings', '--no-playlist', '--max-filesize', '600M', '-f', 'bv*[height<=720][ext=mp4]/bv*[height<=720]/b[height<=720]', '-o', `${where}.%(ext)s`, `https://www.youtube.com/watch?v=${videoId}`];
    try {
      const { stdout } = await run(ytdlp, args, { timeout: 480_000, windowsHide: true });
      if (GONE.test(stdout)) return null;
    } catch (err) {
      if (GONE.test(err.stderr ?? '')) return null;
      throw err;
    }
    const name = fs.readdirSync(dir).find((f) => f.startsWith(`${videoId}.`) && !f.endsWith('.part'));
    return name ? path.join(dir, name) : null;
  }
  return {
    /** Three stills around the moment. The largest file has the most drawn on it, and is never a blank fade. */
    async capture(videoId, second) {
      if (!files.has(videoId)) files.set(videoId, await download(videoId));
      const video = files.get(videoId);
      if (!video) return null;
      const shots = [];
      for (const at of [second + 1, second + 3, second + 6]) {
        const file = path.join(dir, `${videoId}-${at}.jpg`);
        await run('ffmpeg', ['-loglevel', 'error', '-y', '-ss', String(at), '-i', video, '-frames:v', '1', '-vf', 'scale=960:-2,format=yuvj420p', '-q:v', '5', file], { timeout: 60_000, windowsHide: true });
        if (fs.existsSync(file)) shots.push(fs.readFileSync(file));
      }
      const best = shots.filter((s) => s.length > 0 && s.length < 290_000).sort((a, b) => b.length - a.length)[0];
      return best ? best.toString('base64') : null;
    },
    clean: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

async function main() {
  const script = fileURLToPath(import.meta.url);
  const settings = path.join(path.dirname(script), '..', '.env.vault');
  if (fs.existsSync(settings)) process.loadEnvFile(settings);
  const { LOCKIN_URL: site, LOCKIN_TOKEN: token } = process.env;
  if (!site || !token) throw new Error('Put LOCKIN_URL and LOCKIN_TOKEN in .env.vault first');
  if (process.argv.includes('--install')) {
    execFileSync('schtasks', ['/Create', '/TN', 'LockIn study helper', '/SC', 'MINUTE', '/MO', '10', '/TR', `conhost.exe --headless "${process.execPath}" "${script}"`, '/F'], { stdio: 'inherit' });
    return;
  }
  // The copy in ~/.local/bin is the one that updates itself; another on the PATH may be older.
  const own = path.join(os.homedir(), '.local', 'bin', 'yt-dlp.exe');
  const ytdlp = process.env.YTDLP || (fs.existsSync(own) ? own : 'yt-dlp');
  for (const [name, flag] of [[ytdlp, '--version'], ['ffmpeg', '-version']]) {
    await run(name, [flag], { timeout: 60_000, windowsHide: true }).catch(() => {
      throw new Error(`${name} does not run on this PC. Install it first.`);
    });
  }
  const call = async (method, where, body) => {
    const res = await fetch(`${site.replace(/\/$/, '')}${where}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    if (!res.ok) throw new Error(res.status === 401 ? 'LockIn did not accept the token. Make a new one in Settings.' : `LockIn answered ${res.status}`);
    return res.json();
  };
  const { capture, clean } = camera(ytdlp);
  try {
    const r = await helpOut({ call, search, capture });
    console.log(`Searched ${r.searched}, captured ${r.captured}, no picture ${r.failed}, left for later ${r.later}`);
  } finally {
    clean();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
