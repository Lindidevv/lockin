/** Web push without a message inside: the phone is woken up and asks for today's list itself, so nothing about it passes through Apple or Google. */

const HOSTS = [/^web\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];

/** Only the browsers' own push services, so that this can never be made to call anything else. */
export function isPushEndpoint(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !u.port && !u.username && HOSTS.some((h) => h.test(u.hostname));
  } catch {
    return false;
  }
}

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const json = (value: object) => b64(new TextEncoder().encode(JSON.stringify(value)));

export interface PushKeys {
  publicKey: string;
  privateKey: string;
}

/** Proves to the push service that this site is the one the student said yes to. */
export async function vapid(endpoint: string, site: string, { publicKey, privateKey }: PushKeys, now: number): Promise<string> {
  const point = unb64(publicKey);
  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', x: b64(point.slice(1, 33)), y: b64(point.slice(33, 65)), d: privateKey },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  const claim = `${json({ typ: 'JWT', alg: 'ES256' })}.${json({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: site })}`;
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(claim));
  return `vapid t=${claim}.${b64(new Uint8Array(signature))}, k=${publicKey}`;
}

/** "gone" means the student turned it off in the phone, or removed the app. */
export async function wake(endpoint: string, site: string, keys: PushKeys, now: number): Promise<'sent' | 'gone' | 'failed'> {
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      // After four hours it is not worth waking anyone up for.
      headers: { TTL: '14400', Urgency: 'normal', Topic: 'today', Authorization: await vapid(endpoint, site, keys, now) },
      signal: AbortSignal.timeout(8000),
    });
    return res.ok ? 'sent' : res.status === 404 || res.status === 410 ? 'gone' : 'failed';
  } catch {
    return 'failed';
  }
}
