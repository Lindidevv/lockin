import { existsSync, readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

const pngSize = (path: string) => {
  const b = readFileSync(path);
  return `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`;
};

describe('home screen app', () => {
  it('opens full screen on the cortex, with icons of the sizes it promises', () => {
    const m = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8'));
    expect(m).toMatchObject({ name: 'LockIn', start_url: '/app', scope: '/', display: 'standalone' });
    expect(m.icons.some((i: { purpose?: string }) => i.purpose === 'maskable')).toBe(true);
    for (const icon of m.icons) expect(pngSize(`public${icon.src}`)).toBe(icon.sizes);
  });

  it('gives iPhone its icon and lets the page reach the screen edges', () => {
    const html = readFileSync('index.html', 'utf8');
    expect(html).toContain('viewport-fit=cover');
    for (const [, href] of html.matchAll(/<link rel="(?:manifest|icon|apple-touch-icon)"[^>]*href="([^"]+)"/g)) {
      expect(existsSync(`public${href}`)).toBe(true);
    }
    expect(pngSize('public/apple-touch-icon.png')).toBe('180x180');
  });
});

type FetchEvent = { request: { mode: string; url: string }; respondWith: (r: Promise<unknown>) => void };

function worker(network: () => Promise<unknown>) {
  const handlers: Record<string, (e: FetchEvent) => void> = {};
  runInNewContext(readFileSync('public/sw.js', 'utf8'), {
    self: { addEventListener: (n: string, h: (e: FetchEvent) => void) => (handlers[n] = h) },
    fetch: network,
    caches: { match: async (key: string) => `cached ${key}` },
  });
  return async (mode: string, url: string) => {
    let answer: Promise<unknown> | undefined;
    handlers.fetch({ request: { mode, url }, respondWith: (r) => (answer = r) });
    return answer === undefined ? 'left alone' : await answer;
  };
}

describe('offline', () => {
  it('shows the offline page when a page cannot be reached', async () => {
    const visit = worker(() => Promise.reject(new TypeError('offline')));
    expect(await visit('navigate', 'https://x.test/app')).toBe('cached /offline');
  });

  it('always serves the live page when there is a connection', async () => {
    const visit = worker(async () => 'live');
    expect(await visit('navigate', 'https://x.test/app')).toBe('live');
  });

  it('never touches account data', async () => {
    const visit = worker(async () => 'live');
    expect(await visit('cors', 'https://x.test/api/radar')).toBe('left alone');
  });
});
