import { afterEach, expect, it, vi } from 'vitest';
import { callGeminiJson } from '../src/server/gemini';

afterEach(() => vi.unstubAllGlobals());

const used = (quotaId: string) => new Response(JSON.stringify({ error: { details: [{ violations: [{ quotaId }] }] } }), { status: 429 });

it('says to wait a minute when only the limit per minute was reached', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => used('GenerateRequestsPerMinutePerProjectPerModel-FreeTier')));
  await expect(callGeminiJson('key-minute', 'x', [{ text: 'x' }])).rejects.toThrow(/in a minute/);
});

it('says the day is used up when it is', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => used('GenerateRequestsPerDayPerProjectPerModel-FreeTier')));
  await expect(callGeminiJson('key-day', 'x', [{ text: 'x' }])).rejects.toThrow(/Today’s free requests/);
});

it('answers quickly from any model that still has requests left', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url.includes('gemini-3-flash-preview')
        ? Response.json({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }] })
        : used('GenerateRequestsPerDayPerProjectPerModel-FreeTier'),
    ),
  );
  await expect(callGeminiJson('key-last', 'x', [{ text: 'x' }], { quick: true })).resolves.toEqual({ ok: true });
});
