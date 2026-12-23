import { createApp } from '../../src/server/index';
import type { Env } from '../../src/server/types';
import { createTestD1 } from './mock-d1';

/** The fact check that follows everything made, answered with nothing to correct. Undefined for any other request. */
export const nothingToCorrect = (init?: RequestInit) =>
  String(init?.body).includes('You check study material') ? Response.json({ candidates: [{ content: { parts: [{ text: '{"fixes":[]}' }] } }] }) : undefined;

/** A running API with an in-memory database, and people who can sign up to it. */
export function startApi(extra: Partial<Env> = {}) {
  const app = createApp();
  const env = {
    DB: createTestD1(),
    APP_NAME: 'LOCKIN',
    BYOK_MASTER_KEY: 'test-master-key-32-bytes-minimum-ok',
    ADMIN_EMAILS: '',
    ...extra,
  } as Env;

  async function signUp(name: string) {
    const res = await app.request(
      '/api/auth/register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email: `${name}@lockin.test`, password: 'Password123!' }),
      },
      env,
    );
    const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0];
    return async function call<T = any>(method: string, path: string, body?: unknown): Promise<{ status: number; data: T }> {
      const r = await app.request(
        path,
        {
          method,
          headers: { 'Content-Type': 'application/json', Cookie: cookie },
          body: body === undefined ? undefined : JSON.stringify(body),
        },
        env,
      );
      return { status: r.status, data: (await r.json()) as T };
    };
  }
  return { signUp, db: env.DB, request: (path: string, init?: RequestInit) => app.request(path, init, env) };
}
