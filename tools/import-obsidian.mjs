#!/usr/bin/env node
/**
 * LOCKIN Private Obsidian Cortex Importer
 *
 * Strictly READ-ONLY on local disk. Keeps every [[wikilink]] as a connection between notes, skips sync-conflict duplicates
 * and private system dirs, computes SHA-256 hashes for idempotent delta-only sync, and
 * uploads notes strictly into the authenticated token owner's LOCKIN account.
 *
 * Usage:
 *   node tools/import-obsidian.mjs --vault "D:\Obsidian\Lind Brain" --dry-run
 *   node tools/import-obsidian.mjs --url "https://lockin.yourdomain.com" --token "lkin_..." --vault "D:\Obsidian\Lind Brain" --extra "C:\Users\PC1\Desktop\claude\trading-brain\brain-memory"
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

function parseArgs(argv) {
  const out = { extra: [], dryRun: false, maxFiles: 5000 };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') out.dryRun = true;
    else if (a === '--url') out.url = argv[++i];
    else if (a === '--token') out.token = argv[++i];
    else if (a === '--vault') out.vault = argv[++i];
    else if (a === '--extra') out.extra.push(argv[++i]);
    else if (a === '--max') out.maxFiles = Number(argv[++i]) || 5000;
  }
  return out;
}

const SKIP_DIRS = new Set([
  '.obsidian',
  '.git',
  '.trash',
  'node_modules',
  'tmp',
  'templates',
  'raw',
  '000 - Claude Context',
  '100 - Me',
  '200 - Nomara (Work)',
  '800 - Behamics (Work)',
  '383-tregu-f1-pipeline-source',
]);

function inferFolderAndDomain(relPath, isExtraTrading) {
  if (isExtraTrading) {
    return { folderName: 'Trading Brain — Strategies & Theses', domain: 'trading' };
  }
  const parts = relPath.split(path.sep);
  const top = parts.length > 1 ? parts[0] : 'Personal Cortex';
  const lower = relPath.toLowerCase();
  // Whole words only, so "marketing" is not the stock market and "topics" is not computer science.
  const says = (...words) => words.some((w) => new RegExp(`(^|[^a-z0-9])${w}($|[^a-z0-9])`).test(lower));

  if (says('stocks?', 'markets?', 'trading')) {
    return { folderName: 'Stocks & Trading Playbook', domain: 'trading' };
  }
  if (lower.includes('ai knowledge') || lower.includes('wiki/concepts') || lower.includes('wiki\\concepts')) {
    return { folderName: 'AI Engineering & Agentic Systems', domain: 'ai' };
  }
  if (lower.includes('wiki/sources') || lower.includes('wiki\\sources')) {
    return { folderName: 'YouTube & Research Sources', domain: 'ai' };
  }
  if (says('vibe coding', 'business(es)?', 'economy')) {
    return { folderName: 'Tech, Business & Economy', domain: 'economy' };
  }
  if (says('cs', 'sql', 'mysql', 'java', 'javascript', 'algo', 'algorithms?')) {
    return { folderName: 'Computer Science Core', domain: 'cs' };
  }
  const cleanedTop = top.replace(/^\d+\s*-\s*/, '').trim() || 'Personal Cortex';
  if (cleanedTop === 'wiki') return { folderName: 'Personal Wiki', domain: 'other' };
  return { folderName: cleanedTop, domain: 'other' };
}

/** Files that repeat a topic and title cannot be told apart later, so only the others may be updated in place. */
function markUnique(items) {
  const key = (i) => `${i.folderName}\n${i.title}`;
  const seen = new Map();
  for (const i of items) seen.set(key(i), (seen.get(key(i)) || 0) + 1);
  for (const i of items) i.unique = seen.get(key(i)) === 1;
}

function resolveWikilinks(md) {
  // Convert [[path/to/Page|Display Label]] -> **Display Label**, [[Page]] -> **Page**
  return md.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target, alias) => {
    const label = (alias || target.split('/').pop() || target).trim();
    return `**${label}**`;
  });
}

/** The pages a note links to, by name. Maps called "_summary" are named after their folder. */
function linksIn(md) {
  const names = new Set();
  for (const m of md.matchAll(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g)) {
    const name = pageName(m[1].trim());
    if (name) names.add(name.slice(0, 200));
  }
  return [...names].slice(0, 200);
}

function pageName(target) {
  const parts = target.replace(/\.md$/i, '').split(/[\\/]/).filter(Boolean);
  const last = parts.pop() ?? '';
  return last === '_summary' && parts.length > 0 ? `${parts.pop()}, overview` : last;
}

const skipped = new Set();

function walkMarkdown(rootDir, baseDir = rootDir, acc = []) {
  if (!fs.existsSync(rootDir)) return acc;
  for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) {
        skipped.add(entry.name);
        continue;
      }
      // Skip auto-generated commit rollups inside wiki/sources/commits
      if (entry.name === 'commits') continue;
      walkMarkdown(path.join(rootDir, entry.name), baseDir, acc);
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      if (entry.name.includes('.sync-conflict-')) continue;
      if (/^Untitled(\s+\d+)?\.md$/i.test(entry.name)) continue;
      const full = path.join(rootDir, entry.name);
      const rel = path.relative(baseDir, full);
      acc.push({ full, rel });
    }
  }
  return acc;
}

async function main() {
  const args = parseArgs(process.argv);
  if (!args.vault && args.extra.length === 0) {
    console.error('Usage: node tools/import-obsidian.mjs --vault "D:\\Obsidian\\Lind Brain" [--url https://...] [--token lkin_...] [--dry-run]');
    process.exit(1);
  }

  const collected = [];
  if (args.vault) {
    for (const f of walkMarkdown(args.vault)) {
      collected.push({ ...f, isExtraTrading: false });
    }
  }
  for (const extraDir of args.extra) {
    for (const f of walkMarkdown(extraDir)) {
      collected.push({ ...f, isExtraTrading: true });
    }
  }

  const items = [];
  for (const file of collected.slice(0, args.maxFiles)) {
    const raw = fs.readFileSync(file.full, 'utf8').trim();
    if (raw.length < 40) continue;
    const cleaned = resolveWikilinks(raw).slice(0, 60_000);
    const title = pageName(file.rel).slice(0, 140);
    const { folderName, domain } = inferFolderAndDomain(file.rel, file.isExtraTrading);
    const contentHash = crypto.createHash('sha256').update(`${title}\n${cleaned}`).digest('hex');
    const authorType = file.rel.startsWith(`wiki${path.sep}`) ? 'ai_verified' : 'user';
    items.push({ folderName, domain, title, contentMd: cleaned, authorType, contentHash, links: linksIn(raw) });
  }

  markUnique(items);

  const folderCounts = {};
  for (const item of items) {
    folderCounts[item.folderName] = (folderCounts[item.folderName] || 0) + 1;
  }

  console.log(`Scanned ${collected.length} markdown files -> prepared ${items.length} notes across ${Object.keys(folderCounts).length} folders:`);
  for (const [k, v] of Object.entries(folderCounts)) {
    console.log(`  - ${k}: ${v} notes`);
  }

  if (skipped.size > 0) {
    console.log(`Left out on purpose (SKIP_DIRS in this file): ${[...skipped].join(', ')}`);
  }
  console.log(`Links between notes: ${items.reduce((n, i) => n + i.links.length, 0)}`);

  if (args.dryRun) {
    console.log('\nDry run complete (no network writes made).');
    return;
  }

  if (!args.url || !args.token) {
    console.error('Missing --url or --token for live sync (or pass --dry-run to preview).');
    process.exit(1);
  }

  const endpoint = `${args.url.replace(/\/$/, '')}/api/import/obsidian`;
  let totalImported = 0;
  let totalSkipped = 0;

  // Small batches: a free Cloudflare worker may run only 50 database queries per request.
  const BATCH = 5;
  for (let i = 0; i < items.length; i += BATCH) {
    const batch = items.slice(i, i + BATCH);
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${args.token}`,
      },
      body: JSON.stringify({ items: batch }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.error(`Batch ${i / BATCH + 1} failed (${res.status}):`, data.error || data);
      process.exit(1);
    }
    totalImported += data.importedNotes || 0;
    totalSkipped += data.skippedNotes || 0;
  }

  console.log(`\nSync complete -> imported ${totalImported} new or changed notes, skipped ${totalSkipped} unchanged notes.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
