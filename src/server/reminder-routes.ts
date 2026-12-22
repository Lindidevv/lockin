import { and, asc, eq, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { pushSubs } from '../db/schema';
import { localClock } from '../shared/clock';
import { sha256Hex } from './crypto';
import type { Ctx, LearnApp } from './learn-routes';
import { isPushEndpoint, wake, type PushKeys } from './push';
import type { AppDatabase, AppVariables } from './types';

interface Deps {
  requireUser: (c: Ctx) => { user: NonNullable<AppVariables['user']> } | null;
  /** How many things are left to bring back today. */
  waiting: (db: AppDatabase, userId: string, now: number, ahead: number) => Promise<number>;
}

const Wanted = z.object({ endpoint: z.string().max(1000).refine(isPushEndpoint), hour: z.number().int().min(0).max(23), tz: z.string().max(60) });
/** Each one takes up to thirteen queries, and one request may make fifty. */
const PER_RUN = 3;
/** A phone or tablet more is fine, but not without end. */
const MAX_DEVICES = 5;

const keysOf = (c: Ctx): PushKeys | null => (c.env.VAPID_PUBLIC_KEY && c.env.VAPID_PRIVATE_KEY ? { publicKey: c.env.VAPID_PUBLIC_KEY, privateKey: c.env.VAPID_PRIVATE_KEY } : null);

/** One notification a day, at the hour the student chose, and only when something is waiting. */
export function registerReminderRoutes(app: LearnApp, { requireUser, waiting }: Deps) {
  app.get('/api/reminders', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const devices = await c.get('db').select({ endpoint: pushSubs.endpoint, hour: pushSubs.hour }).from(pushSubs).where(eq(pushSubs.userId, auth.user.id));
    return c.json({ key: keysOf(c)?.publicKey ?? null, devices });
  });

  app.put('/api/reminders', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const wanted = Wanted.safeParse(await c.req.json().catch(() => null));
    const clock = wanted.success ? localClock(wanted.data.tz, Date.now()) : null;
    if (!wanted.success || !clock) return c.json({ error: 'This browser cannot get reminders.' }, 400);
    const { endpoint, hour, tz } = wanted.data;
    const db = c.get('db');
    const others = await db.select({ e: pushSubs.endpoint }).from(pushSubs).where(and(eq(pushSubs.userId, auth.user.id), ne(pushSubs.endpoint, endpoint))).orderBy(asc(pushSubs.createdAt));
    for (const { e } of others.slice(0, Math.max(0, others.length + 1 - MAX_DEVICES))) await db.delete(pushSubs).where(eq(pushSubs.endpoint, e));
    // An hour that has already passed starts tomorrow.
    const row = { userId: auth.user.id, hour, tz, ...(clock.hour >= hour && { lastDay: clock.day }) };
    await db.insert(pushSubs).values({ endpoint, createdAt: Date.now(), ...row }).onConflictDoUpdate({ target: pushSubs.endpoint, set: row });
    return c.json({ ok: true });
  });

  app.delete('/api/reminders', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const gone = z.object({ endpoint: z.string().max(1000) }).safeParse(await c.req.json().catch(() => null));
    if (!gone.success) return c.json({ error: 'Which device?' }, 400);
    await c.get('db').delete(pushSubs).where(and(eq(pushSubs.userId, auth.user.id), eq(pushSubs.endpoint, gone.data.endpoint)));
    return c.json({ ok: true });
  });

  /** Called every 15 minutes by the small Worker in workers/reminders. */
  app.post('/api/reminders/send', async (c) => {
    const given = c.req.header('Authorization')?.replace(/^Bearer /, '') ?? '';
    if (!c.env.CRON_SECRET || (await sha256Hex(given)) !== (await sha256Hex(c.env.CRON_SECRET))) return c.json({ error: 'Unauthorized' }, 401);
    const keys = keysOf(c);
    if (!keys) return c.json({ error: 'Reminders are not set up.' }, 503);
    const now = Date.now();
    const db = c.get('db');
    const site = new URL(c.req.url).origin;
    const all = await db.select().from(pushSubs).orderBy(asc(pushSubs.lastDay)).limit(2000);
    const due = all.flatMap((s) => {
      const clock = localClock(s.tz, now);
      return clock && clock.hour >= s.hour && s.lastDay !== clock.day ? [{ ...s, clock }] : [];
    });
    const report = { sent: 0, nothing: 0, gone: 0, failed: 0, left: Math.max(0, due.length - PER_RUN) };
    for (const s of due.slice(0, PER_RUN)) {
      // Marked first, and only once, so that two runs at the same time cannot both send it.
      const mine = await db
        .update(pushSubs)
        .set({ lastDay: s.clock.day })
        .where(and(eq(pushSubs.endpoint, s.endpoint), sql`${pushSubs.lastDay} <> ${s.clock.day}`))
        .returning({ e: pushSubs.endpoint });
      if (mine.length === 0) continue;
      let result: Awaited<ReturnType<typeof wake>> | 'nothing';
      try {
        result = (await waiting(db, s.userId, now, s.clock.ahead)) === 0 ? 'nothing' : await wake(s.endpoint, site, keys, now);
      } catch {
        result = 'failed';
      }
      report[result]++;
      // Tried again on the next run, but not all day: a reminder in the night helps nobody.
      if (result === 'failed' && s.clock.hour <= s.hour + 1) await db.update(pushSubs).set({ lastDay: s.lastDay }).where(eq(pushSubs.endpoint, s.endpoint));
      if (result === 'gone') await db.delete(pushSubs).where(eq(pushSubs.endpoint, s.endpoint));
    }
    return c.json(report);
  });
}
