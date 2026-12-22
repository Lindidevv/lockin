import { afterEach, describe, expect, it, vi } from 'vitest';
import { startApi } from './helpers/api';

afterEach(() => vi.unstubAllGlobals());
async function start() {
  const asked: any[] = [];
  vi.stubGlobal('fetch', async (_: string, init?: RequestInit) => {
    asked.push(JSON.parse(String(init?.body)));
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ text: ' A cell splits in two. ' }) }] } }] });
  });
  const api = startApi({ GOOGLE_API_KEY: 'k' });
  await api.signUp('ana');
  const login = await api.request('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'ana@lockin.test', password: 'Password123!' }) });
  const Cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
  const say = (type: string, bytes = 2_000, headers: Record<string, string> = { Cookie }) => api.request('/api/speech', { method: 'POST', headers: { ...headers, 'Content-Type': type }, body: new Uint8Array(bytes) });
  return { asked, say };
}

describe('speaking an answer', () => {
  it('writes down what was said', async () => {
    const { asked, say } = await start();
    const res = await say('audio/webm;codecs=opus');
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ text: 'A cell splits in two.' });
    expect(asked[0].contents[0].parts[0].inlineData.mimeType).toBe('audio/webm');
  });
  it('sends nothing on that is not a short recording from somebody logged in', async () => {
    const { asked, say } = await start();
    expect((await say('text/html')).status).toBe(415);
    expect((await say('audio/mp4', 5_000_000)).status).toBe(413);
    expect((await say('audio/mp4', 2_000, {})).status).toBe(401);
    expect(asked).toEqual([]);
  });
});
