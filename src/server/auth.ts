import { and, eq, gt } from 'drizzle-orm';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { Context } from 'hono';
import { importTokens, sessions, users } from '../db/schema';
import type { PlanTier } from '../shared/brand';
import type { SafeUser } from '../shared/types';
import { randomId, randomToken, sha256Hex } from './crypto';
import type { AppDatabase, Env } from './types';

export const SESSION_COOKIE = 'lockin_session';
const SESSION_TTL_MS = 30 * 86_400_000;

export function toSafeUser(row: typeof users.$inferSelect): SafeUser {
  const plan: PlanTier =
    row.plan === 'admin' || row.plan === 'pro' ? row.plan : 'free';
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    plan,
    hasByokKey: Boolean(row.encryptedGeminiKey),
    geminiKeyLast4: row.geminiKeyLast4 ?? null,
    dailyNewCardCap: row.dailyNewCardCap,
    decayThreshold: row.decayThreshold,
    theme: row.theme === 'studio' ? 'studio' : 'paper',
    createdAt: row.createdAt,
  };
}

export function resolvePlanForEmail(email: string, adminEmailsRaw?: string): PlanTier {
  if (!adminEmailsRaw) return 'free';
  const normalized = email.trim().toLowerCase();
  const list = adminEmailsRaw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(normalized) ? 'admin' : 'free';
}

export async function createSession(
  db: AppDatabase,
  userId: string,
  c: Context,
  nowMs = Date.now(),
): Promise<string> {
  const rawToken = randomToken(32);
  const tokenHash = await sha256Hex(rawToken);
  const expiresAt = nowMs + SESSION_TTL_MS;

  await db.insert(sessions).values({
    id: randomId('ses'),
    userId,
    tokenHash,
    expiresAt,
    createdAt: nowMs,
  });

  const isHttps = c.req.url.startsWith('https://');
  setCookie(c, SESSION_COOKIE, rawToken, {
    httpOnly: true,
    secure: isHttps,
    sameSite: 'Lax',
    path: '/',
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });

  return rawToken;
}

export async function getSessionUser(
  db: AppDatabase,
  c: Context,
  nowMs = Date.now(),
): Promise<typeof users.$inferSelect | null> {
  const rawToken = getCookie(c, SESSION_COOKIE);
  if (!rawToken) return null;

  const tokenHash = await sha256Hex(rawToken);
  const found = await db
    .select({
      session: sessions,
      user: users,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, nowMs)))
    .limit(1);

  return found[0]?.user ?? null;
}

export async function revokeSession(db: AppDatabase, c: Context): Promise<void> {
  const rawToken = getCookie(c, SESSION_COOKIE);
  if (rawToken) {
    const tokenHash = await sha256Hex(rawToken);
    await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
  }
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
}

export async function authenticateImportToken(
  db: AppDatabase,
  authHeader: string | undefined,
  scope: 'import' | 'export' = 'import',
  nowMs = Date.now(),
): Promise<typeof users.$inferSelect | null> {
  if (!authHeader || !authHeader.startsWith('Bearer lkin_')) return null;
  const rawToken = authHeader.slice('Bearer '.length).trim();
  const tokenHash = await sha256Hex(rawToken);

  const found = await db
    .select({ token: importTokens, user: users })
    .from(importTokens)
    .innerJoin(users, eq(importTokens.userId, users.id))
    .where(eq(importTokens.tokenHash, tokenHash))
    .limit(1);

  if (!found[0]?.token.scopes.split(',').includes(scope)) return null;

  await db
    .update(importTokens)
    .set({ lastUsedAt: nowMs })
    .where(eq(importTokens.id, found[0].token.id));

  return found[0].user;
}

export async function verifyTurnstile(
  token: string | undefined,
  env: Env,
  remoteIp?: string,
): Promise<boolean> {
  // If TURNSTILE_SECRET_KEY is not configured (e.g. local dev / test), allow cleanly.
  if (!env.TURNSTILE_SECRET_KEY) return true;
  if (!token) return false;

  const body = new URLSearchParams({
    secret: env.TURNSTILE_SECRET_KEY,
    response: token,
  });
  if (remoteIp) body.set('remoteip', remoteIp);

  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body,
  });
  if (!res.ok) return false;
  const data = (await res.json()) as { success?: boolean };
  return Boolean(data.success);
}
