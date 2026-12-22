import { afterEach, describe, expect, it, vi } from 'vitest';
import { isPushEndpoint } from '../src/server/push';
import { localClock } from '../src/shared/clock';
import { startApi } from './helpers/api';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const PHONE = 'https://web.push.apple.com/abc';
const from64 = (s: string) => Uint8Array.from(Buffer.from(s, 'base64url'));

async function start(status = 201) {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const pushed: { url: string; headers: Record<string, string> }[] = [];
  vi.stubGlobal('fetch', async (url: string, init: any) => {
    pushed.push({ url, headers: init.headers });
    return new Response(null, { status });
  });
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 22, 9, 0), toFake: ['Date'] });
  const api = startApi({
    VAPID_PUBLIC_KEY: Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey)).toString('base64url'),
    VAPID_PRIVATE_KEY: (await crypto.subtle.exportKey('jwk', pair.privateKey)).d!,
    CRON_SECRET: 'tick',
  });
  const me = await api.signUp('ana');
  const send = async (secret = 'tick') => {
    const res = await api.request('https://lockin.test/api/reminders/send', { method: 'POST', headers: { Authorization: `Bearer ${secret}` } });
    return { status: res.status, ...((await res.json()) as any) };
  };
  const remind = (hour: number, tz = 'Europe/Belgrade', endpoint = PHONE) => me('PUT', '/api/reminders', { endpoint, hour, tz });
  return { api, me, send, remind, pushed, pair };
}

describe('the daily reminder', () => {
  it('comes once, at the hour chosen where the student lives, and is signed by this site', async () => {
    const { send, remind, pushed, pair } = await start();
    await remind(18);
    expect(await send()).toMatchObject({ sent: 0 });
    vi.setSystemTime(Date.UTC(2026, 11, 22, 17, 5)); // 18:05 in Belgrade
    expect(await send()).toMatchObject({ sent: 1 });
    expect(await send()).toMatchObject({ sent: 0 });
    expect(pushed.map((p) => p.url)).toEqual([PHONE]);
    const [, token] = /^vapid t=([^,]+), k=/.exec(pushed[0].headers.Authorization)!;
    const [head, claims, signature] = token.split('.');
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pair.publicKey, from64(signature), new TextEncoder().encode(`${head}.${claims}`))).toBe(true);
    expect(JSON.parse(Buffer.from(claims, 'base64url').toString())).toMatchObject({ aud: 'https://web.push.apple.com', sub: 'https://lockin.test' });
    vi.setSystemTime(Date.UTC(2026, 11, 23, 17, 5));
    expect(await send()).toMatchObject({ sent: 1 });
  });

  it('stays quiet when there is nothing to revise, and starts tomorrow when the hour has passed', async () => {
    const { api, send, remind } = await start();
    await remind(9);
    expect(await send()).toMatchObject({ sent: 0, nothing: 0 });
    // A new account comes with cards to try.
    vi.setSystemTime(Date.UTC(2026, 11, 23, 9, 0));
    expect(await send()).toMatchObject({ sent: 1 });
    await api.db.prepare('DELETE FROM cards').run();
    vi.setSystemTime(Date.UTC(2026, 11, 24, 9, 0));
    expect(await send()).toMatchObject({ sent: 0, nothing: 1 });
  });

  it('tries again within the hour when the push service failed, and not after that', async () => {
    const { send, remind, pushed } = await start(500);
    await remind(18);
    vi.setSystemTime(Date.UTC(2026, 11, 22, 17, 5));
    expect(await send()).toMatchObject({ sent: 0, failed: 1 });
    vi.setSystemTime(Date.UTC(2026, 11, 22, 17, 20));
    expect(await send()).toMatchObject({ failed: 1 });
    expect(pushed).toHaveLength(2);
    vi.setSystemTime(Date.UTC(2026, 11, 22, 20, 5));
    await send();
    vi.setSystemTime(Date.UTC(2026, 11, 22, 20, 20));
    await send();
    expect(pushed.length).toBeLessThanOrEqual(3);
  });

  it('forgets a device that is gone, or that the student turned off', async () => {
    const { me, send, remind } = await start(410);
    await remind(18);
    vi.setSystemTime(Date.UTC(2026, 11, 22, 17, 5));
    expect(await send()).toMatchObject({ gone: 1 });
    expect((await me('GET', '/api/reminders')).data.devices).toEqual([]);
    await remind(20);
    await me('DELETE', '/api/reminders', { endpoint: PHONE });
    expect((await me('GET', '/api/reminders')).data.devices).toEqual([]);
  });

  it('only calls push services, and only for the timer', async () => {
    const { send, remind } = await start();
    expect((await send('guess')).status).toBe(401);
    expect((await remind(9, 'Europe/Belgrade', 'https://evil.example/x')).status).toBe(400);
    expect((await remind(9, 'Mars/Base')).status).toBe(400);
    for (const bad of ['http://web.push.apple.com/a', 'https://web.push.apple.com.evil.com/a', 'https://evilnotify.windows.com/a', 'x']) expect(isPushEndpoint(bad)).toBe(false);
    expect(isPushEndpoint('https://wns2-par02p.notify.windows.com/w/?token=1')).toBe(true);
  });

  it('knows the hour and day somewhere else', () => {
    expect(localClock('Asia/Tokyo', Date.UTC(2026, 11, 22, 16, 30))).toEqual({ day: '2026-12-23', hour: 1, ahead: 9 * 3_600_000 });
  });
});
