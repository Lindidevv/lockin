#!/usr/bin/env node
/**
 * Copies what you learned in LockIn into your Obsidian vault, under wiki/outputs/LockIn/<topic>/.
 *
 * It only ever writes in that folder. It never writes over a page you edited, never brings back a
 * page you deleted, and never opens the private folders listed in tools/skip-dirs.mjs. A page you
 * rename or move is found again by the id inside it, and stays where you put it.
 *
 *   node tools/sync-to-vault.mjs --dry-run     show what would be written
 *   node tools/sync-to-vault.mjs               write it
 *   node tools/sync-to-vault.mjs --install     do that every hour (Windows Task Scheduler)
 *
 * Settings come from .env.vault in this project, which git ignores:
 *   LOCKIN_URL=https://...   LOCKIN_TOKEN=lkin_...   LOCKIN_VAULT=D:\path\to\vault
 */
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SKIP_DIRS } from './skip-dirs.mjs';

const HOME = 'wiki/outputs/LockIn';
const KIND = { lesson: 'Lessons', anatomy: 'Taken to pieces', game: 'Games', path: 'Guided lessons', note: 'Notes' };
const sha = (text) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);
const day = (ms) => new Date(ms).toISOString().slice(0, 10);
const quoted = (text) => JSON.stringify(String(text));

/** A name Windows, Obsidian links and Syncthing all accept. It can never climb out of its folder. */
function fileName(text) {
  const clean = String(text ?? '')
    .replace(/[\\/:*?"<>|#^[\]\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .slice(0, 90)
    .replace(/^[. ]+|[. ]+$/g, '');
  if (!clean) return 'Untitled';
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(clean) ? `${clean} page` : clean;
}

/** The vault pages a link may point at: name in lower case, to name and place. Nothing in them is read here. */
function vaultPages(vault) {
  const pages = [];
  const walk = (dir, depth) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name) && !e.name.startsWith('.') && depth < 12) walk(path.join(dir, e.name), depth + 1);
      } else if (e.name.endsWith('.md') && !e.name.includes('.sync-conflict')) {
        pages.push({ name: e.name.slice(0, -3), file: path.join(dir, e.name) });
      }
    }
  };
  walk(vault, 0);
  return pages;
}

function page({ type, created, updated, id, tags, body }) {
  const text = `${body.trim()}\n`;
  const head = [
    `type: ${type}`,
    'status: active',
    `created: ${day(created)}`,
    `updated: ${day(updated)}`,
    'sources: [LockIn]',
    `tags: [${tags.join(', ')}]`,
    `lockin_id: ${quoted(id)}`,
  ].join('\n');
  return `---\n${head}\nlockin_hash: ${sha(`${head}\n${text}`)}\n---\n\n${text}`;
}

/** Whether a file is one this tool wrote and nobody has touched, read from the file alone. */
function readOwn(text) {
  const m = text.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---\n\n([\s\S]*)$/);
  const id = m?.[1].match(/^lockin_id: (.+)$/m)?.[1];
  if (!id) return null;
  try {
    const head = m[1].replace(/\nlockin_hash: \w+$/m, '');
    return { id: JSON.parse(id), clean: m[1].match(/^lockin_hash: (\w+)$/m)?.[1] === sha(`${head}\n${m[2]}`) };
  } catch {
    return null;
  }
}

function readState(file) {
  try {
    const s = JSON.parse(fs.readFileSync(file, 'utf8'));
    return s && typeof s === 'object' && !Array.isArray(s) ? s : {};
  } catch {
    return {};
  }
}

export function syncToVault({ items, vault, stateFile, dryRun = false }) {
  if (!vault || !fs.existsSync(vault)) throw new Error(`No vault at ${vault}`);
  const home = path.join(vault, ...HOME.split('/'));
  const everything = readState(stateFile);
  const state = { ...(everything[path.resolve(vault)] ?? {}) };
  const pages = vaultPages(vault);
  const names = new Map(pages.map((p) => [p.name.toLowerCase(), p.name]));
  const report = { written: [], moved: [], unchanged: 0, yours: [], deleted: [] };
  const abs = (rel) => path.join(home, ...rel.split('/'));
  const exists = (rel) => fs.existsSync(abs(rel));

  // A page that is not where it was may have been renamed or moved. It is found by the id inside it, and
  // so is every page when the record itself was lost. One moved out of the folder is yours from then on.
  const lost = new Set(Object.keys(state).filter((id) => state[id]?.path && !exists(state[id].path)));
  const known = new Set(Object.values(state).map((s) => s?.path?.toLowerCase()));
  const inside = fs.existsSync(home) ? fs.readdirSync(home, { recursive: true }).map((f) => path.join(home, String(f))) : [];
  for (const file of [...inside, ...(lost.size ? pages.map((p) => p.file) : [])]) {
    const rel = path.relative(home, file).split(path.sep).join('/');
    if (!rel.endsWith('.md') || rel.includes('.sync-conflict') || known.has(rel.toLowerCase())) continue;
    const text = fs.readFileSync(file, 'utf8');
    const own = readOwn(text);
    if (!own) continue;
    if (lost.delete(own.id)) state[own.id] = { ...state[own.id], path: rel, placed: true };
    else if (!state[own.id]) state[own.id] = { path: rel, hash: own.clean ? sha(text) : 'edited' };
  }

  const status = (id) => {
    const prev = state[id];
    if (!prev?.path) return 'new';
    if (!exists(prev.path)) return 'deleted';
    if (prev.path.startsWith('../')) return 'yours';
    const text = fs.readFileSync(abs(prev.path), 'utf8');
    // A page can be newer than the record when a run was cut off. Its own hash still proves nobody edited it.
    return sha(text) === prev.hash || readOwn(text)?.clean ? 'ours' : 'yours';
  };
  const remember = () => {
    fs.mkdirSync(path.dirname(stateFile), { recursive: true });
    fs.writeFileSync(`${stateFile}.new`, JSON.stringify({ ...everything, [path.resolve(vault)]: state }, null, 1));
    fs.renameSync(`${stateFile}.new`, stateFile);
  };

  // Settle where every page lives first, so pages can link to each other.
  const taken = new Set(Object.values(state).map((s) => s?.path?.toLowerCase()));
  const free = (folder, title) => {
    for (let n = 1; ; n++) {
      const rel = `${folder}${title}${n > 1 ? ` (${n})` : ''}.md`;
      if (!taken.has(rel.toLowerCase()) && !exists(rel)) {
        taken.add(rel.toLowerCase());
        return rel;
      }
    }
  };
  const sorted = [...items].sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
  const placed = [];
  for (const item of sorted) {
    const topic = fileName(item.topic);
    const was = status(item.id);
    const prev = state[item.id]?.path;
    if (was === 'deleted') {
      report.deleted.push(prev);
      continue;
    }
    // A page keeps its path unless its topic changed, so links you made to it stay good.
    const stays = prev && (was === 'yours' || state[item.id].placed || prev.split('/')[0].toLowerCase() === topic.toLowerCase());
    placed.push({ item, topic, was, rel: stays ? prev : free(`${topic}/`, fileName(item.title)) });
  }
  const link = (rel, label) => `[[${path.posix.join(HOME, rel.slice(0, -3))}|${fileName(label)}]]`;
  const byTitle = new Map(placed.map((p) => [p.item.title.toLowerCase(), p]));

  function put(id, rel, text) {
    const was = status(id);
    if (was === 'yours') return void report.yours.push(state[id].path);
    if (was === 'deleted') return void report.deleted.push(state[id].path);
    const prev = state[id]?.path;
    if (was === 'ours' && prev === rel && sha(fs.readFileSync(abs(rel), 'utf8')) === sha(text)) return void report.unchanged++;
    (prev && prev !== rel ? report.moved : report.written).push(rel);
    if (dryRun) return;
    fs.mkdirSync(path.dirname(abs(rel)), { recursive: true });
    if (prev && prev !== rel) fs.renameSync(abs(prev), abs(rel));
    fs.writeFileSync(abs(rel), text);
    state[id] = { ...state[id], path: rel, hash: sha(text) };
    remember();
  }

  const topics = new Map();
  for (const p of placed) {
    const key = p.topic.toLowerCase();
    if (!topics.has(key)) topics.set(key, { name: p.topic, pages: [] });
    topics.get(key).pages.push(p);
  }
  // A topic you emptied keeps its page, but the page must stop listing what left.
  for (const id of Object.keys(state).filter((k) => k.startsWith('topic:') && status(k) !== 'deleted')) {
    const key = id.slice('topic:'.length);
    if (!topics.has(key)) topics.set(key, { name: state[id].path.split('/')[0], pages: [] });
  }
  for (const [key, t] of topics) {
    const id = `topic:${key}`;
    t.rel = state[id]?.path ?? free(`${t.name}/`, `${t.name} (LockIn)`);
  }

  for (const { item, topic, rel } of placed) {
    const joined = new Set();
    for (const title of item.links ?? []) {
      const here = byTitle.get(String(title).toLowerCase());
      if (here && here.item.id !== item.id) joined.add(link(here.rel, here.item.title));
      else if (!here && names.has(String(title).toLowerCase())) joined.add(`[[${names.get(String(title).toLowerCase())}]]`);
    }
    const t = topics.get(topic.toLowerCase());
    const body = [
      `# ${item.title}`,
      item.contentMd,
      `## Connected to\n\n${[link(t.rel, t.name), ...joined].map((l) => `- ${l}`).join('\n')}`,
    ].join('\n\n');
    put(item.id, rel, page({ type: 'output', created: item.createdAt, updated: item.updatedAt, id: item.id, tags: ['lockin', item.kind, item.domain].map((x) => String(x).replace(/[^\w-]/g, '')), body }));
  }

  const span = (list) => {
    const of = list.length ? list.map((p) => p.item) : sorted;
    return { created: Math.min(...of.map((i) => i.createdAt)), updated: Math.max(...of.map((i) => i.updatedAt)) };
  };
  for (const [key, t] of sorted.length ? topics : []) {
    const groups = Object.entries(KIND).flatMap(([kind, label]) => {
      const list = t.pages.filter((p) => p.item.kind === kind);
      return list.length ? [`## ${label}\n\n${list.map((p) => `- ${link(p.rel, p.item.title)}`).join('\n')}`] : [];
    });
    const hub = `[[${HOME}/LockIn|LockIn]]`;
    put(`topic:${key}`, t.rel, page({ type: 'output', ...span(t.pages), id: `topic:${key}`, tags: ['lockin', 'topic'], body: [`# ${t.name}`, `Learned in ${hub}.`, ...(groups.length ? groups : ['Nothing is filed here now.'])].join('\n\n') }));
  }
  if (topics.size && sorted.length) {
    const list = [...topics.values()].filter((t) => t.pages.length).sort((a, b) => a.name.localeCompare(b.name)).map((t) => `- ${link(t.rel, t.name)}: ${t.pages.length}`);
    const rel = state.hub?.path ?? free('', 'LockIn');
    put('hub', rel, page({ type: 'output', ...span(placed), id: 'hub', tags: ['lockin'], body: `# LockIn\n\nWhat I have learned in LockIn, by topic. Part of [[index]].\n\n${list.join('\n')}` }));
  }

  if (!dryRun) remember();
  return report;
}

export async function fetchLearned(url, token) {
  const items = [];
  for (let offset = 0; offset !== null; ) {
    const res = await fetch(`${url.replace(/\/$/, '')}/api/export/learned?offset=${offset}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(res.status === 401 ? 'LockIn did not accept the token. Make a new one in Settings.' : `LockIn answered ${res.status}`);
    const data = await res.json();
    if (!Array.isArray(data?.items)) throw new Error('LockIn sent something unexpected');
    items.push(...data.items);
    offset = typeof data.next === 'number' && data.next > offset ? data.next : null;
  }
  return items;
}

function install(script) {
  const run = `conhost.exe --headless "${process.execPath}" "${script}"`;
  execFileSync('schtasks', ['/Create', '/TN', 'LockIn vault sync', '/SC', 'HOURLY', '/TR', run, '/F'], { stdio: 'inherit' });
}

async function main() {
  const script = fileURLToPath(import.meta.url);
  const settings = path.join(path.dirname(script), '..', '.env.vault');
  if (fs.existsSync(settings)) process.loadEnvFile(settings);
  const { LOCKIN_URL: url, LOCKIN_TOKEN: token, LOCKIN_VAULT: vault } = process.env;
  if (!url || !token || !vault) throw new Error('Put LOCKIN_URL, LOCKIN_TOKEN and LOCKIN_VAULT in .env.vault first');
  if (process.argv.includes('--install')) return install(script);
  const dryRun = process.argv.includes('--dry-run');
  const r = syncToVault({ items: await fetchLearned(url, token), vault, stateFile: path.join(os.homedir(), '.lockin', 'vault-sync.json'), dryRun });
  console.log(`${dryRun ? 'Would write' : 'Wrote'} ${r.written.length}, moved ${r.moved.length}, unchanged ${r.unchanged}, left alone because you edited them ${r.yours.length}, not brought back ${r.deleted.length}`);
  for (const f of [...r.written, ...r.moved]) console.log(`  ${f}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
