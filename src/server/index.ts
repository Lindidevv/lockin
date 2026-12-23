import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { drizzle } from 'drizzle-orm/d1';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import * as schema from '../db/schema';
import { repo } from '../db/repo';
import { DOMAINS, PLAN_LIMITS, type DomainId, type PlanTier } from '../shared/brand';
import { interleave } from '../shared/graph';
import type { QuizAnswer, RadarSummary } from '../shared/types';
import {
  authenticateImportToken,
  createSession,
  getSessionUser,
  resolvePlanForEmail,
  revokeSession,
  toSafeUser,
  verifyTurnstile,
} from './auth';
import {
  decryptSecret,
  encryptSecret,
  hashPassword,
  randomId,
  randomToken,
  sha256Hex,
  verifyPassword,
} from './crypto';
import { mapQuizScoreToRating } from './fsrs';
import {
  extractYouTubeVideoId,
  generateQuizWithGemini,
  gradeRecallAnswer,
  reexplainLeechCard,
  sanitizeMarkdown,
  verifyAndSynthesizeFolderNotes,
  watchVideoWithGemini,
} from './gemini';
import { commitQuota, getDailyQuotaUsage, refundQuota, reserveQuota } from './quota';
import { MissedPoints } from './today-routes';
import { registerLearnRoutes } from './learn-routes';
import { watchAndRemember } from './videos';
import { seedStarterWorkspace } from './seed-starter';
import type { AppVariables, Env } from './types';

const DOMAIN_IDS = DOMAINS.map((d) => d.id) as [DomainId, ...DomainId[]];

/**
 * Waits for a video to be read. The person's open request keeps the work alive for as long as Gemini
 * needs. Work left behind after a reply is cancelled after 30 seconds, which is too short for a video.
 */
async function untilDone(c: { executionCtx: { waitUntil(p: Promise<unknown>): void } }, job: Promise<string | null>) {
  try {
    // If the person closes the page, this still gives the work a little longer to finish.
    c.executionCtx.waitUntil(job);
  } catch {
    // Outside a worker there is no context to hold on to.
  }
  return job;
}

/** Files whose name changes with their content never need asking about again. A missing file answers with the page itself, which must not be kept. */
function keepFor(path: string, file: Response): string | null {
  if (file.status !== 200 || (file.headers.get('Content-Type') ?? '').includes('text/html')) return null;
  if (path.startsWith('/assets/')) return 'public, max-age=31536000, immutable';
  return /^\/cortex[\w.-]*$/.test(path) ? 'public, max-age=86400, stale-while-revalidate=604800' : null;
}

export function createApp() {
  const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

  // Attach Drizzle DB & session user to every /api request
  app.use('/api/*', async (c, next) => {
    const db = drizzle(c.env.DB, { schema });
    c.set('db', db);

    const rawUser = await getSessionUser(db, c);
    c.set('rawUser', rawUser);
    c.set('user', rawUser ? toSafeUser(rawUser) : null);
    await next();
  });

  function requireUser(c: {
    get: <K extends keyof AppVariables>(k: K) => AppVariables[K];
  }) {
    const rawUser = c.get('rawUser');
    const user = c.get('user');
    if (!rawUser || !user) return null;
    return { rawUser, user };
  }

  async function resolveGeminiKey(
    env: Env,
    rawUser: typeof schema.users.$inferSelect,
  ): Promise<{ apiKey: string | undefined; usingByok: boolean; byokError?: string }> {
    if (rawUser.encryptedGeminiKey) {
      if (!env.BYOK_MASTER_KEY) {
        return {
          apiKey: undefined,
          usingByok: true,
          byokError: 'BYOK encryption master key is unavailable on the server.',
        };
      }
      try {
        const decrypted = await decryptSecret(rawUser.encryptedGeminiKey, env.BYOK_MASTER_KEY);
        if (decrypted.trim()) return { apiKey: decrypted.trim(), usingByok: true };
      } catch {
        return {
          apiKey: undefined,
          usingByok: true,
          byokError: 'Saved Gemini BYOK key could not be decrypted. Re-enter it in Settings.',
        };
      }
    }
    return { apiKey: env.GOOGLE_API_KEY?.trim() || undefined, usingByok: false };
  }

  // ---- Health & Auth Config ----
  app.get('/api/health', (c) =>
    c.json({ ok: true, app: c.env.APP_NAME ?? 'LOCKIN', timestamp: Date.now() }),
  );

  app.get('/api/auth/config', (c) =>
    c.json({
      turnstileSiteKey: c.env.TURNSTILE_SITE_KEY || null,
      googleOAuthEnabled: Boolean(c.env.GOOGLE_CLIENT_ID && c.env.GOOGLE_CLIENT_SECRET),
    }),
  );

  app.get('/api/auth/me', (c) => {
    return c.json({ user: c.get('user') });
  });

  const RegisterSchema = z.object({
    email: z.string().email().max(180),
    password: z.string().min(8).max(128),
    name: z.string().min(1).max(80),
    turnstileToken: z.string().optional(),
  });

  app.post('/api/auth/register', async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = RegisterSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid signup input' }, 400);
    }

    const humanOk = await verifyTurnstile(
      parsed.data.turnstileToken,
      c.env,
      c.req.header('CF-Connecting-IP'),
    );
    if (!humanOk) {
      return c.json({ error: 'Bot verification failed. Please complete the Turnstile check.' }, 403);
    }

    const db = c.get('db');
    const email = parsed.data.email.trim().toLowerCase();
    const existing = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(eq(schema.users.email, email))
      .limit(1);
    if (existing[0]) {
      return c.json({ error: 'An account with this email already exists.' }, 409);
    }

    const now = Date.now();
    const userId = randomId('usr');
    const passwordHash = await hashPassword(parsed.data.password);
    const plan = resolvePlanForEmail(email, c.env.ADMIN_EMAILS);

    const newUser = {
      id: userId,
      email,
      name: parsed.data.name.trim(),
      passwordHash,
      googleId: null,
      plan,
      encryptedGeminiKey: null,
      geminiKeyLast4: null,
      dailyNewCardCap: 20,
      decayThreshold: 0.75,
      theme: 'paper',
      createdAt: now,
      updatedAt: now,
    };

    await db.insert(schema.users).values(newUser);
    await seedStarterWorkspace(db, userId);
    await createSession(db, userId, c, now);

    return c.json({ user: toSafeUser(newUser) }, 201);
  });

  const LoginSchema = z.object({
    email: z.string().email(),
    password: z.string().min(1),
  });

  app.post('/api/auth/login', async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = LoginSchema.safeParse(body);
    if (!parsed.success) return c.json({ error: 'Invalid credentials' }, 400);

    const db = c.get('db');
    const email = parsed.data.email.trim().toLowerCase();
    const rows = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.email, email))
      .limit(1);
    const userRow = rows[0];
    if (!userRow || !userRow.passwordHash) {
      return c.json({ error: 'Invalid email or password' }, 401);
    }

    const ok = await verifyPassword(parsed.data.password, userRow.passwordHash);
    if (!ok) return c.json({ error: 'Invalid email or password' }, 401);

    await createSession(db, userRow.id, c);
    return c.json({ user: toSafeUser(userRow) });
  });

  app.post('/api/auth/logout', async (c) => {
    await revokeSession(c.get('db'), c);
    return c.json({ ok: true });
  });

  // ---- Google OAuth 2.0 (enabled automatically when GOOGLE_CLIENT_ID + SECRET are set) ----
  const OAUTH_STATE_COOKIE = 'lockin_oauth_state';

  app.get('/api/auth/google', (c) => {
    const clientId = c.env.GOOGLE_CLIENT_ID?.trim();
    const clientSecret = c.env.GOOGLE_CLIENT_SECRET?.trim();
    if (!clientId || !clientSecret) {
      return c.json({ error: 'Google OAuth is not configured on this server.' }, 503);
    }

    const origin = new URL(c.req.url).origin;
    const redirectUri = `${origin}/api/auth/google/callback`;
    const state = randomToken(24);
    const isHttps = c.req.url.startsWith('https://');
    setCookie(c, OAUTH_STATE_COOKIE, state, {
      httpOnly: true,
      secure: isHttps,
      sameSite: 'Lax',
      path: '/',
      maxAge: 600,
    });

    const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    authUrl.searchParams.set('client_id', clientId);
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('scope', 'openid email profile');
    authUrl.searchParams.set('state', state);
    authUrl.searchParams.set('prompt', 'select_account');
    return c.redirect(authUrl.toString(), 302);
  });

  app.get('/api/auth/google/callback', async (c) => {
    const clientId = c.env.GOOGLE_CLIENT_ID?.trim();
    const clientSecret = c.env.GOOGLE_CLIENT_SECRET?.trim();
    if (!clientId || !clientSecret) {
      return c.redirect('/login?oauth_error=not_configured', 302);
    }

    const expectedState = getCookie(c, OAUTH_STATE_COOKIE);
    deleteCookie(c, OAUTH_STATE_COOKIE, { path: '/' });
    const returnedState = c.req.query('state');
    const code = c.req.query('code');
    if (!expectedState || !returnedState || expectedState !== returnedState || !code) {
      return c.redirect('/login?oauth_error=invalid_state', 302);
    }

    try {
      const origin = new URL(c.req.url).origin;
      const redirectUri = `${origin}/api/auth/google/callback`;
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }),
      });
      if (!tokenRes.ok) {
        return c.redirect('/login?oauth_error=token_exchange_failed', 302);
      }
      const tokenJson = (await tokenRes.json()) as { access_token?: string };
      if (!tokenJson.access_token) {
        return c.redirect('/login?oauth_error=missing_token', 302);
      }

      const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      });
      if (!profileRes.ok) {
        return c.redirect('/login?oauth_error=profile_fetch_failed', 302);
      }
      const profile = (await profileRes.json()) as {
        sub?: string;
        email?: string;
        email_verified?: boolean;
        name?: string;
      };
      if (!profile.sub || !profile.email || !profile.email_verified) {
        return c.redirect('/login?oauth_error=unverified_email', 302);
      }

      const db = c.get('db');
      const email = profile.email.trim().toLowerCase();
      const now = Date.now();
      const existing = await db
        .select()
        .from(schema.users)
        .where(eq(schema.users.email, email))
        .limit(1);

      let userId: string;
      if (existing[0]) {
        userId = existing[0].id;
        if (!existing[0].googleId) {
          await db
            .update(schema.users)
            .set({ googleId: profile.sub, updatedAt: now })
            .where(eq(schema.users.id, userId));
        }
      } else {
        userId = randomId('usr');
        const plan = resolvePlanForEmail(email, c.env.ADMIN_EMAILS);
        await db.insert(schema.users).values({
          id: userId,
          email,
          name: (profile.name || email.split('@')[0] || 'Learner').slice(0, 80),
          passwordHash: null,
          googleId: profile.sub,
          plan,
          encryptedGeminiKey: null,
          geminiKeyLast4: null,
          dailyNewCardCap: 20,
          decayThreshold: 0.75,
          theme: 'paper',
          createdAt: now,
          updatedAt: now,
        });
        await seedStarterWorkspace(db, userId);
      }

      await createSession(db, userId, c, now);
      return c.redirect('/app', 302);
    } catch {
      return c.redirect('/login?oauth_error=callback_error', 302);
    }
  });

  // ---- Radar (Drill-First Home) ----
  app.get('/api/radar', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const db = c.get('db');
    const now = Date.now();

    const [folderList, activity, usage] = await Promise.all([
      repo.listFoldersWithHealth(db, auth.user.id, auth.user.decayThreshold, now),
      repo.getReviewActivityStats(db, auth.user.id, now),
      getDailyQuotaUsage(db, auth.user.id, now),
    ]);

    const dueTotal = folderList.reduce((sum, f) => sum + f.dueCards, 0);
    const pendingApprovalTotal = folderList.reduce((sum, f) => sum + f.pendingCards, 0);
    const foldersWithCards = folderList.filter((f) => f.totalCards > 0);
    const overallRetention =
      foldersWithCards.length > 0
        ? Math.round(
            foldersWithCards.reduce((sum, f) => sum + f.meanRetrievability, 0) /
              foldersWithCards.length,
          )
        : 100;

    const decayingFolders = [...folderList]
      .filter((f) => f.decayAlert)
      .sort((a, b) => a.meanRetrievability - b.meanRetrievability);

    const limits = PLAN_LIMITS[auth.user.plan];
    const summary: RadarSummary = {
      dueTotal,
      reviewedToday: activity.reviewedToday,
      streakDays: activity.streakDays,
      overallRetention,
      pendingApprovalTotal,
      decayingFolders,
      folders: folderList,
      quota: {
        plan: auth.user.plan,
        hasByokKey: auth.user.hasByokKey,
        videoWatchesUsed: usage.videoWatchesUsed,
        videoWatchesLimit: limits.videoWatchesPerDay,
        quizGensUsed: usage.quizGensUsed,
        quizGensLimit: limits.quizGensPerDay,
      },
    };
    return c.json(summary);
  });

  // ---- Folders & Dual-Layer Notes ----
  app.get('/api/folders', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const list = await repo.listFoldersWithHealth(
      c.get('db'),
      auth.user.id,
      auth.user.decayThreshold,
    );
    return c.json({ folders: list });
  });

  const FolderCreateSchema = z.object({
    name: z.string().min(1).max(100),
    domain: z.enum(DOMAIN_IDS).default('other'),
    description: z.string().max(400).optional(),
    category: z.string().trim().max(40).optional(),
    parentId: z.string().nullable().optional(),
  });

  app.post('/api/folders', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const parsed = FolderCreateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Invalid folder details' }, 400);

    const created = await repo.createFolder(c.get('db'), auth.user.id, parsed.data);
    return c.json({ folder: created }, 201);
  });

  app.get('/api/folders/:id', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const db = c.get('db');
    const folderId = c.req.param('id');

    const folderList = await repo.listFoldersWithHealth(db, auth.user.id, auth.user.decayThreshold);
    const folder = folderList.find((f) => f.id === folderId);
    if (!folder) return c.json({ error: 'Folder not found' }, 404);

    const [folderNotes, folderSources, folderCards, folderQuizzes] = await Promise.all([
      repo.listNotes(db, auth.user.id, folderId),
      repo.listSources(db, auth.user.id, folderId),
      repo.listCards(db, auth.user.id, { folderId, limit: 200 }),
      repo.listQuizSessions(db, auth.user.id, folderId),
    ]);

    return c.json({
      folder,
      notes: folderNotes,
      sources: folderSources,
      cards: folderCards,
      quizzes: folderQuizzes,
    });
  });

  app.delete('/api/folders/:id', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const ok = await repo.deleteFolder(c.get('db'), auth.user.id, c.req.param('id'));
    if (!ok) return c.json({ error: 'Folder not found' }, 404);
    return c.json({ ok: true });
  });

  app.put('/api/folders/:id/exam', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const parsed = z.object({ date: z.string().date().nullable() }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Pick a date.' }, 400);
    const examAt = parsed.data.date ? Date.parse(parsed.data.date) : null;
    const changed = await c.get('db').update(schema.folders).set({ examAt }).where(and(eq(schema.folders.userId, auth.user.id), eq(schema.folders.id, c.req.param('id')))).returning({ id: schema.folders.id });
    return changed.length ? c.json({ examAt }) : c.json({ error: 'Folder not found' }, 404);
  });

  const NoteUpsertSchema = z.object({
    title: z.string().min(1).max(160),
    contentMd: z.string().max(100_000),
    origin: z.enum(['', 'chatgpt', 'claude', 'gemini', 'video', 'other', 'file']).default(''),
  });

  app.get('/api/graph', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    return c.json(await repo.getGraph(c.get('db'), auth.user.id));
  });

  app.get('/api/notes/:id', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const note = await repo.getNote(c.get('db'), auth.user.id, c.req.param('id'));
    if (!note) return c.json({ error: 'Note not found' }, 404);
    return c.json({ note });
  });

  app.post('/api/folders/:id/notes', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const parsed = NoteUpsertSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Invalid note content' }, 400);

    const saved = await repo.upsertNote(c.get('db'), auth.user.id, {
      folderId: c.req.param('id'),
      authorType: ['', 'file'].includes(parsed.data.origin) ? 'user' : 'ai_summary',
      origin: parsed.data.origin || 'hand',
      title: parsed.data.title,
      contentMd: sanitizeMarkdown(parsed.data.contentMd),
    });
    if (!saved) return c.json({ error: 'Folder not found' }, 404);
    return c.json({ note: saved }, 201);
  });

  app.put('/api/notes/:id', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const parsed = NoteUpsertSchema.extend({ folderId: z.string().min(1) }).safeParse(
      await c.req.json().catch(() => null),
    );
    if (!parsed.success) return c.json({ error: 'Invalid note update' }, 400);

    const updated = await repo.upsertNote(c.get('db'), auth.user.id, {
      id: c.req.param('id'),
      folderId: parsed.data.folderId,
      authorType: 'user',
      title: parsed.data.title,
      contentMd: sanitizeMarkdown(parsed.data.contentMd),
    });
    if (!updated) return c.json({ error: 'Note not found' }, 404);
    return c.json({ note: updated });
  });

  app.delete('/api/notes/:id', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const ok = await repo.deleteNote(c.get('db'), auth.user.id, c.req.param('id'));
    if (!ok) return c.json({ error: 'Note not found' }, 404);
    return c.json({ ok: true });
  });

  app.post('/api/folders/:id/verify-notes', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const db = c.get('db');
    const folderId = c.req.param('id');
    const folder = await repo.getFolder(db, auth.user.id, folderId);
    if (!folder) return c.json({ error: 'Folder not found' }, 404);

    const { apiKey, usingByok } = await resolveGeminiKey(c.env, auth.rawUser);
    if (!apiKey) {
      return c.json(
        { error: 'Gemini API key is not configured. Add your key in Settings to run AI verification.' },
        400,
      );
    }

    const jobId = randomId('ver');
    const quota = await reserveQuota(db, {
      userId: auth.user.id,
      plan: auth.user.plan,
      action: 'note_verify',
      jobId,
      usingByok,
    });
    if (!quota.allowed) return c.json({ error: quota.reason }, 429);

    try {
      const [folderNotes, folderSources] = await Promise.all([
        repo.listNotes(db, auth.user.id, folderId),
        repo.listSources(db, auth.user.id, folderId),
      ]);
      const userNotesMd = folderNotes
        .filter((n) => n.authorType !== 'ai_verified')
        .map((n) => `# ${n.title}\n${n.contentMd}`)
        .join('\n\n---\n\n');
      const sourcesMd = folderSources
        .filter((s) => s.status === 'ready')
        .map((s) => `# ${s.title}\n${s.summaryMd}`)
        .join('\n\n---\n\n');

      const result = await verifyAndSynthesizeFolderNotes({
        apiKey,
        folderName: folder.name,
        domain: folder.domain,
        userNotesMd,
        sourcesMd,
      });

      const savedNote = await repo.upsertNote(db, auth.user.id, {
        folderId,
        authorType: 'ai_verified',
        origin: 'gemini',
        title: result.title,
        contentMd: result.verifiedNoteMd,
      });

      const createdCards = [];
      for (const sc of result.suggestedCards) {
        const card = await repo.createCard(db, auth.user.id, {
          folderId,
          cardType: sc.cardType,
          frontMd: sc.frontMd,
          backMd: sc.backMd,
          rubric: sc.rubric,
          status: 'pending_approval',
        });
        if (card) createdCards.push(card);
      }

      await commitQuota(db, auth.user.id, jobId);
      return c.json({
        note: savedNote,
        correctionsCount: result.correctionsCount,
        proposedCardsCount: createdCards.length,
      });
    } catch (err) {
      await refundQuota(db, auth.user.id, jobId);
      return c.json(
        { error: err instanceof Error ? err.message : 'AI note verification failed' },
        500,
      );
    }
  });

  // ---- Video Watcher & Sources ----
  const YouTubeIngestSchema = z.object({
    url: z.string().url().max(500),
    titleHint: z.string().max(160).optional(),
  });

  app.post('/api/folders/:id/sources/youtube', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const db = c.get('db');
    const folderId = c.req.param('id');
    const folder = await repo.getFolder(db, auth.user.id, folderId);
    if (!folder) return c.json({ error: 'Folder not found' }, 404);

    const parsed = YouTubeIngestSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Please paste a valid YouTube URL' }, 400);

    const videoId = extractYouTubeVideoId(parsed.data.url);
    if (!videoId) {
      return c.json(
        { error: 'Only public YouTube URLs are supported here. For other platforms, upload a clip or paste the transcript.' },
        400,
      );
    }

    const now = Date.now();
    const sourceId = randomId('src');

    // Global video_cache hit -> $0 cost, instant import!
    const cached = await db
      .select()
      .from(schema.videoCache)
      .where(eq(schema.videoCache.videoId, videoId))
      .limit(1);

    if (cached[0]) {
      const hit = cached[0];
      await db.insert(schema.sources).values({
        id: sourceId,
        userId: auth.user.id,
        folderId,
        kind: 'youtube',
        title: hit.title,
        url: parsed.data.url,
        videoId,
        channelName: hit.channelName,
        durationSec: hit.durationSec,
        status: 'ready',
        summaryMd: hit.summaryMd,
        keyMomentsJson: hit.keyMomentsJson,
        formulasOrCodeJson: hit.formulasOrCodeJson,
        transcriptExcerpt: '',
        createdAt: now,
        updatedAt: now,
      });

      await repo.upsertNote(
        db,
        auth.user.id,
        {
          folderId,
          authorType: 'ai_verified',
          title: `Video Notes — ${hit.title}`,
          origin: 'video',
          contentMd: hit.aiReferenceMd,
          sourceIds: [sourceId],
        },
        now,
      );

      const suggested = JSON.parse(hit.suggestedCardsJson || '[]') as Array<{
        cardType?: 'recall' | 'interview' | 'scenario';
        frontMd: string;
        backMd: string;
        rubric?: string[];
        sourceTimestampSec?: number | null;
      }>;
      for (const sc of suggested) {
        await repo.createCard(
          db,
          auth.user.id,
          {
            folderId,
            sourceId,
            sourceTimestampSec: sc.sourceTimestampSec ?? null,
            cardType: sc.cardType ?? 'recall',
            frontMd: sc.frontMd,
            backMd: sc.backMd,
            rubric: sc.rubric ?? [],
            status: 'pending_approval',
          },
          now,
        );
      }

      return c.json({ sourceId, status: 'ready', cached: true }, 201);
    }

    const { apiKey, usingByok } = await resolveGeminiKey(c.env, auth.rawUser);
    if (!apiKey) {
      return c.json(
        { error: 'Gemini API key is not configured. Add your own key in Settings to watch videos.' },
        400,
      );
    }

    const quota = await reserveQuota(db, {
      userId: auth.user.id,
      plan: auth.user.plan,
      action: 'video_watch',
      jobId: sourceId,
      usingByok,
      nowMs: now,
    });
    if (!quota.allowed) return c.json({ error: quota.reason }, 429);

    await db.insert(schema.sources).values({
      id: sourceId,
      userId: auth.user.id,
      folderId,
      kind: 'youtube',
      title: parsed.data.titleHint?.trim() || `Watching YouTube (${videoId})…`,
      url: parsed.data.url,
      videoId,
      status: 'watching',
      createdAt: now,
      updatedAt: now,
    });

    const jobPromise = (async () => {
      try {
        const analysis = await watchAndRemember(db, apiKey, videoId, folder);
        const doneAt = Date.now();

        await db
          .update(schema.sources)
          .set({
            title: analysis.title,
            channelName: analysis.channelName,
            status: 'ready',
            summaryMd: analysis.summaryMd,
            keyMomentsJson: JSON.stringify(analysis.keyMoments),
            formulasOrCodeJson: JSON.stringify(analysis.formulasOrCode),
            updatedAt: doneAt,
          })
          .where(and(eq(schema.sources.userId, auth.user.id), eq(schema.sources.id, sourceId)));

        await repo.upsertNote(
          db,
          auth.user.id,
          {
            folderId,
            authorType: 'ai_verified',
            title: `Video Notes — ${analysis.title}`,
            origin: 'video',
            contentMd: analysis.aiReferenceMd,
            sourceIds: [sourceId],
          },
          doneAt,
        );

        for (const sc of analysis.suggestedCards) {
          await repo.createCard(
            db,
            auth.user.id,
            {
              folderId,
              sourceId,
              sourceTimestampSec: sc.sourceTimestampSec ?? null,
              cardType: sc.cardType,
              frontMd: sc.frontMd,
              backMd: sc.backMd,
              rubric: sc.rubric,
              status: 'pending_approval',
            },
            doneAt,
          );
        }

        await commitQuota(db, auth.user.id, sourceId);
        return null;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Video analysis failed';
        await db
          .update(schema.sources)
          .set({ status: 'failed', errorMessage: msg, updatedAt: Date.now() })
          .where(and(eq(schema.sources.userId, auth.user.id), eq(schema.sources.id, sourceId)));
        await refundQuota(db, auth.user.id, sourceId);
        return msg;
      }
    })();

    const error = await untilDone(c, jobPromise);
    return c.json({ sourceId, status: error ? 'failed' : 'ready', error, cached: false }, 201);
  });

  const HttpUrlSchema = z
    .string()
    .url()
    .refine((u) => u.startsWith('https://') || u.startsWith('http://'), {
      message: 'URL must start with http:// or https://',
    });

  const TranscriptIngestSchema = z.object({
    title: z.string().min(1).max(160),
    url: HttpUrlSchema.optional().or(z.literal('')),
    transcript: z.string().min(30).max(80_000),
  });

  app.post('/api/folders/:id/sources/transcript', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const db = c.get('db');
    const folderId = c.req.param('id');
    const folder = await repo.getFolder(db, auth.user.id, folderId);
    if (!folder) return c.json({ error: 'Folder not found' }, 404);

    const parsed = TranscriptIngestSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Provide a title and at least 30 characters of transcript' }, 400);

    const { apiKey, usingByok } = await resolveGeminiKey(c.env, auth.rawUser);
    if (!apiKey) {
      return c.json({ error: 'Gemini API key is not configured.' }, 400);
    }

    const sourceId = randomId('src');
    const now = Date.now();
    const quota = await reserveQuota(db, {
      userId: auth.user.id,
      plan: auth.user.plan,
      action: 'video_watch',
      jobId: sourceId,
      usingByok,
      nowMs: now,
    });
    if (!quota.allowed) return c.json({ error: quota.reason }, 429);

    try {
      const analysis = await watchVideoWithGemini({
        apiKey,
        folderName: folder.name,
        domain: folder.domain,
        transcriptFallback: parsed.data.transcript,
        fallbackTitle: parsed.data.title,
      });

      await db.insert(schema.sources).values({
        id: sourceId,
        userId: auth.user.id,
        folderId,
        kind: 'transcript',
        title: analysis.title || parsed.data.title,
        url: parsed.data.url || null,
        channelName: analysis.channelName,
        status: 'ready',
        summaryMd: analysis.summaryMd,
        keyMomentsJson: JSON.stringify(analysis.keyMoments),
        formulasOrCodeJson: JSON.stringify(analysis.formulasOrCode),
        transcriptExcerpt: parsed.data.transcript.slice(0, 1200),
        createdAt: now,
        updatedAt: Date.now(),
      });

      await repo.upsertNote(db, auth.user.id, {
        folderId,
        authorType: 'ai_verified',
        title: `Transcript Breakdown — ${analysis.title || parsed.data.title}`,
        origin: 'video',
        contentMd: analysis.aiReferenceMd,
        sourceIds: [sourceId],
      });

      for (const sc of analysis.suggestedCards) {
        await repo.createCard(db, auth.user.id, {
          folderId,
          sourceId,
          sourceTimestampSec: sc.sourceTimestampSec ?? null,
          cardType: sc.cardType,
          frontMd: sc.frontMd,
          backMd: sc.backMd,
          rubric: sc.rubric,
          status: 'pending_approval',
        });
      }

      await commitQuota(db, auth.user.id, sourceId);
      return c.json({ sourceId, status: 'ready' }, 201);
    } catch (err) {
      await refundQuota(db, auth.user.id, sourceId);
      return c.json(
        { error: err instanceof Error ? err.message : 'Transcript analysis failed' },
        500,
      );
    }
  });

  app.post('/api/folders/:id/sources/upload', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const db = c.get('db');
    const folderId = c.req.param('id');
    const folder = await repo.getFolder(db, auth.user.id, folderId);
    if (!folder) return c.json({ error: 'Folder not found' }, 404);

    const form = await c.req.formData().catch(() => null);
    const file = form?.get('file');
    if (!file || typeof file === 'string') {
      return c.json({ error: 'Attach a video file (.mp4, .webm, .mov)' }, 400);
    }

    const maxBytes = PLAN_LIMITS[auth.user.plan].maxUploadMb * 1024 * 1024;
    if (file.size > maxBytes) {
      return c.json(
        { error: `Clip exceeds ${PLAN_LIMITS[auth.user.plan].maxUploadMb} MB limit for your plan.` },
        413,
      );
    }

    const { apiKey, usingByok } = await resolveGeminiKey(c.env, auth.rawUser);
    if (!apiKey) return c.json({ error: 'Gemini API key is not configured.' }, 400);

    const sourceId = randomId('src');
    const now = Date.now();
    const quota = await reserveQuota(db, {
      userId: auth.user.id,
      plan: auth.user.plan,
      action: 'video_watch',
      jobId: sourceId,
      usingByok,
      nowMs: now,
    });
    if (!quota.allowed) return c.json({ error: quota.reason }, 429);

    const r2Key = `uploads/${auth.user.id}/${sourceId}`;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mimeType = file.type || 'video/mp4';

    if (c.env.MEDIA_BUCKET) {
      await c.env.MEDIA_BUCKET.put(r2Key, bytes, { httpMetadata: { contentType: mimeType } });
    }

    await db.insert(schema.sources).values({
      id: sourceId,
      userId: auth.user.id,
      folderId,
      kind: 'upload',
      title: file.name || 'Uploaded Clip',
      r2Key: c.env.MEDIA_BUCKET ? r2Key : null,
      status: 'watching',
      createdAt: now,
      updatedAt: now,
    });

    const jobPromise = (async () => {
      try {
        const analysis = await watchVideoWithGemini({
          apiKey,
          folderName: folder.name,
          domain: folder.domain,
          uploadedClip: { bytes, mimeType, fileName: file.name || 'clip.mp4' },
        });
        const doneAt = Date.now();
        await db
          .update(schema.sources)
          .set({
            title: analysis.title || file.name,
            status: 'ready',
            summaryMd: analysis.summaryMd,
            keyMomentsJson: JSON.stringify(analysis.keyMoments),
            formulasOrCodeJson: JSON.stringify(analysis.formulasOrCode),
            updatedAt: doneAt,
          })
          .where(and(eq(schema.sources.userId, auth.user.id), eq(schema.sources.id, sourceId)));

        await repo.upsertNote(db, auth.user.id, {
          folderId,
          authorType: 'ai_verified',
          title: `Clip Notes — ${analysis.title || file.name}`,
          origin: 'video',
          contentMd: analysis.aiReferenceMd,
          sourceIds: [sourceId],
        });

        for (const sc of analysis.suggestedCards) {
          await repo.createCard(db, auth.user.id, {
            folderId,
            sourceId,
            sourceTimestampSec: sc.sourceTimestampSec ?? null,
            cardType: sc.cardType,
            frontMd: sc.frontMd,
            backMd: sc.backMd,
            rubric: sc.rubric,
            status: 'pending_approval',
          });
        }
        await commitQuota(db, auth.user.id, sourceId);
        return null;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Clip analysis failed';
        await db
          .update(schema.sources)
          .set({
            status: 'failed',
            errorMessage: msg,
            updatedAt: Date.now(),
          })
          .where(and(eq(schema.sources.userId, auth.user.id), eq(schema.sources.id, sourceId)));
        await refundQuota(db, auth.user.id, sourceId);
        return msg;
      } finally {
        if (c.env.MEDIA_BUCKET) {
          await c.env.MEDIA_BUCKET.delete(r2Key).catch(() => {});
        }
      }
    })();

    const error = await untilDone(c, jobPromise);
    return c.json({ sourceId, status: error ? 'failed' : 'ready', error }, 201);
  });

  app.get('/api/sources/:id', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const source = await repo.getSource(c.get('db'), auth.user.id, c.req.param('id'));
    if (!source) return c.json({ error: 'Source not found' }, 404);
    return c.json({ source });
  });

  // ---- Cards & Approval Gate ----
  const CardCreateSchema = z.object({
    cardType: z.enum(['recall', 'interview', 'scenario']).default('recall'),
    frontMd: z.string().min(3).max(2000),
    backMd: z.string().min(3).max(4000),
    rubric: z.array(z.string().max(200)).optional(),
  });

  app.post('/api/folders/:id/cards', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const parsed = CardCreateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Invalid card content' }, 400);

    const card = await repo.createCard(c.get('db'), auth.user.id, {
      folderId: c.req.param('id'),
      cardType: parsed.data.cardType,
      frontMd: sanitizeMarkdown(parsed.data.frontMd),
      backMd: sanitizeMarkdown(parsed.data.backMd),
      rubric: parsed.data.rubric ?? [],
      status: 'active',
    });
    if (!card) return c.json({ error: 'Folder not found' }, 404);
    return c.json({ card }, 201);
  });

  app.get('/api/folders/:id/retention-history', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const db = c.get('db');
    const folderId = c.req.param('id');
    const folder = await repo.getFolder(db, auth.user.id, folderId);
    if (!folder) return c.json({ error: 'Folder not found' }, 404);

    const history = await repo.getFolderRetentionHistory(db, auth.user.id, folderId, 14);
    const currentRetention = history[history.length - 1]?.retentionPct ?? 100;
    return c.json({
      history,
      currentRetention,
      decayThresholdPct: Math.round(auth.user.decayThreshold * 100),
    });
  });

  app.post('/api/cards/:id/reexplain', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const db = c.get('db');
    const cardId = c.req.param('id');
    const existing = await repo.getCard(db, auth.user.id, cardId);
    if (!existing) return c.json({ error: 'Card not found' }, 404);

    const { apiKey, byokError } = await resolveGeminiKey(c.env, auth.rawUser);
    if (byokError) return c.json({ error: byokError }, 400);

    try {
      const simplified = await reexplainLeechCard({
        apiKey,
        folderName: existing.folderName ?? 'Study Topic',
        frontMd: existing.frontMd,
        backMd: existing.backMd,
      });

      const enrichedBack = simplified.analogy
        ? `${simplified.backMd}\n\n> **Mental Model / Analogy:** ${simplified.analogy}`
        : simplified.backMd;

      const updated = await repo.updateCardContent(db, auth.user.id, cardId, {
        frontMd: simplified.frontMd,
        backMd: enrichedBack,
        rubric: simplified.rubric.length > 0 ? simplified.rubric : existing.rubric,
        resetLeech: true,
      });
      if (!updated) return c.json({ error: 'Card not found' }, 404);
      return c.json({ card: updated, analogy: simplified.analogy, usedAi: simplified.usedAi });
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : 'Re-explain failed' },
        500,
      );
    }
  });

  app.post('/api/cards/approve', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const body = await c.req.json().catch(() => null);
    const parsed = z.object({ cardIds: z.array(z.string()).min(1).max(50) }).safeParse(body);
    if (!parsed.success) return c.json({ error: 'Provide cardIds to approve' }, 400);

    const count = await repo.approveCards(c.get('db'), auth.user.id, parsed.data.cardIds);
    return c.json({ approvedCount: count });
  });

  app.delete('/api/cards/:id', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const ok = await repo.deleteCard(c.get('db'), auth.user.id, c.req.param('id'));
    if (!ok) return c.json({ error: 'Card not found' }, 404);
    return c.json({ ok: true });
  });

  // ---- Drill Arena (FSRS-5) ----
  app.get('/api/drill/queue', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const folderId = c.req.query('folderId') || undefined;
    const mix = c.req.query('mode') === 'mix';
    const includeAll = mix || c.req.query('mode') === 'cram';

    const all = await repo.listCards(c.get('db'), auth.user.id, {
      folderId,
      status: ['active', 'leech'],
      dueOnly: !includeAll,
      limit: mix ? 400 : 60,
    });

    // Respect dailyNewCardCap on brand-new cards (reps === 0). Mixed recall takes turns first, so one
    // big new topic cannot use up the cap for all the others.
    const weakest = all.sort((a, b) => a.retrievability - b.retrievability);
    let newSeen = 0;
    const queue = (mix ? interleave(weakest) : weakest).filter(
      (card) => card.reps > 0 || ++newSeen <= auth.user.dailyNewCardCap,
    );

    return c.json({ cards: (mix ? interleave(queue) : queue).slice(0, 25) });
  });

  app.post('/api/drill/grade', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const parsed = z
      .object({ cardId: z.string().min(1), userAnswer: z.string().max(4000) })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Invalid grading payload' }, 400);

    const card = await repo.getCard(c.get('db'), auth.user.id, parsed.data.cardId);
    if (!card) return c.json({ error: 'Card not found' }, 404);

    const { apiKey } = await resolveGeminiKey(c.env, auth.rawUser);
    const grade = await gradeRecallAnswer({
      apiKey,
      prompt: card.frontMd,
      modelAnswer: card.backMd,
      expectedKeyPoints: card.rubric,
      userAnswer: parsed.data.userAnswer,
    });
    return c.json({ grade });
  });

  app.post('/api/drill/review', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const parsed = z
      .object({
        cardId: z.string().min(1),
        rating: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
        userAnswerText: z.string().max(4000).optional(),
        aiScore: z.number().int().min(0).max(100).optional(),
        aiFeedback: z.string().max(1000).optional(),
        missed: MissedPoints,
        submission: z.string().max(64).optional(),
        durationMs: z.number().int().min(0).transform((ms) => Math.min(ms, 600_000)).optional(),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Invalid review submission' }, 400);

    const result = await repo.recordReview(c.get('db'), auth.user.id, parsed.data);
    if (!result) return c.json({ error: 'Card not found' }, 404);
    return c.json({ review: result });
  });

  // ---- Weekly & Automatic Decay Quizzes ----
  app.get('/api/quizzes', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const list = await repo.listQuizSessions(
      c.get('db'),
      auth.user.id,
      c.req.query('folderId') || undefined,
    );
    return c.json({ quizzes: list });
  });

  const QuizGenerateSchema = z.object({
    folderId: z.string().nullable().optional(),
    mode: z.enum(['recall', 'interview', 'hackathon']).default('recall'),
    triggerType: z.enum(['weekly', 'auto_decay', 'manual']).default('weekly'),
    questionCount: z.number().int().min(3).max(10).default(6),
  });

  app.post('/api/quizzes/generate', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const db = c.get('db');
    const parsed = QuizGenerateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Invalid quiz config' }, 400);

    let targetFolderId = parsed.data.folderId ?? null;
    let folderName = 'All Topics Mix';
    let domain = 'other';

    if (parsed.data.triggerType === 'auto_decay' && !targetFolderId) {
      const health = await repo.listFoldersWithHealth(db, auth.user.id, auth.user.decayThreshold);
      const worst = [...health]
        .filter((f) => f.totalCards > 0 || f.noteCount > 0)
        .sort((a, b) => a.meanRetrievability - b.meanRetrievability)[0];
      if (worst) {
        targetFolderId = worst.id;
        folderName = worst.name;
        domain = worst.domain;
      }
    } else if (targetFolderId) {
      const f = await repo.getFolder(db, auth.user.id, targetFolderId);
      if (!f) return c.json({ error: 'Folder not found' }, 404);
      folderName = f.name;
      domain = f.domain;
    }

    const { apiKey, usingByok } = await resolveGeminiKey(c.env, auth.rawUser);
    const quizId = randomId('qz');

    let quotaReserved = false;
    if (apiKey) {
      const quota = await reserveQuota(db, {
        userId: auth.user.id,
        plan: auth.user.plan,
        action: 'quiz_gen',
        jobId: quizId,
        usingByok,
      });
      if (!quota.allowed) return c.json({ error: quota.reason }, 429);
      quotaReserved = true;
    }

    try {
      const [folderNotes, folderSources, folderCards] = await Promise.all([
        targetFolderId ? repo.listNotes(db, auth.user.id, targetFolderId) : Promise.resolve([]),
        targetFolderId ? repo.listSources(db, auth.user.id, targetFolderId) : Promise.resolve([]),
        repo.listCards(db, auth.user.id, {
          folderId: targetFolderId ?? undefined,
          status: ['active', 'leech'],
          limit: 40,
        }),
      ]);

      const contextParts = [
        ...folderNotes.map((n) => `[${n.authorType.toUpperCase()} NOTE: ${n.title}]\n${n.contentMd}`),
        ...folderSources
          .filter((s) => s.status === 'ready')
          .map((s) => `[VIDEO: ${s.title}]\n${s.summaryMd}`),
        ...folderCards.map((card) => `[CARD]\nQ: ${card.frontMd}\nA: ${card.backMd}`),
      ].join('\n\n---\n\n');

      const generated = await generateQuizWithGemini({
        apiKey,
        folderName,
        domain,
        mode: parsed.data.mode,
        triggerType: parsed.data.triggerType,
        notesAndSourcesText: contextParts || `Topic: ${folderName}`,
        existingCards: folderCards,
        questionCount: parsed.data.questionCount,
      });

      const now = Date.now();
      await db.insert(schema.quizSessions).values({
        id: quizId,
        userId: auth.user.id,
        folderId: targetFolderId,
        triggerType: parsed.data.triggerType,
        mode: parsed.data.mode,
        title: generated.title,
        questionsJson: JSON.stringify(generated.questions),
        answersJson: '[]',
        scorePct: null,
        completedAt: null,
        createdAt: now,
      });

      if (quotaReserved) await commitQuota(db, auth.user.id, quizId);
      const session = await repo.getQuizSession(db, auth.user.id, quizId);
      return c.json({ quiz: session }, 201);
    } catch (err) {
      if (quotaReserved) await refundQuota(db, auth.user.id, quizId);
      return c.json(
        { error: err instanceof Error ? err.message : 'Quiz generation failed' },
        500,
      );
    }
  });

  app.get('/api/quizzes/:id', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const quiz = await repo.getQuizSession(c.get('db'), auth.user.id, c.req.param('id'));
    if (!quiz) return c.json({ error: 'Quiz not found' }, 404);
    return c.json({ quiz });
  });

  app.post('/api/quizzes/:id/submit', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const db = c.get('db');
    const quiz = await repo.getQuizSession(db, auth.user.id, c.req.param('id'));
    if (!quiz) return c.json({ error: 'Quiz not found' }, 404);
    if (quiz.completedAt !== null) {
      return c.json({ error: 'Quiz already submitted' }, 409);
    }

    const parsed = z
      .object({
        responses: z.array(
          z.object({
            questionId: z.string(),
            userAnswer: z.string().default(''),
            selectedOptionIndex: z.number().int().optional(),
          }),
        ),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Invalid quiz answers' }, 400);

    const { apiKey } = await resolveGeminiKey(c.env, auth.rawUser);
    const responseMap = new Map(parsed.data.responses.map((r) => [r.questionId, r]));
    const gradedAnswers: QuizAnswer[] = [];
    // Read all at once, because one after another a long quiz takes a minute.
    const written = new Map(
      await Promise.all(
        quiz.questions
          .filter((q) => !(q.type === 'mcq' && typeof q.correctOptionIndex === 'number'))
          .map(async (q) => {
            const grade = await gradeRecallAnswer({ apiKey, prompt: q.prompt, modelAnswer: q.modelAnswer, expectedKeyPoints: q.expectedKeyPoints, userAnswer: responseMap.get(q.id)?.userAnswer ?? '' });
            return [q.id, grade] as const;
          }),
      ),
    );

    for (const q of quiz.questions) {
      const resp = responseMap.get(q.id);
      if (q.type === 'mcq' && typeof q.correctOptionIndex === 'number') {
        const isCorrect = resp?.selectedOptionIndex === q.correctOptionIndex;
        const score = isCorrect ? 100 : 0;
        gradedAnswers.push({
          questionId: q.id,
          userAnswer:
            resp?.selectedOptionIndex !== undefined && q.options
              ? (q.options[resp.selectedOptionIndex] ?? '')
              : '',
          selectedOptionIndex: resp?.selectedOptionIndex,
          score,
          passed: isCorrect,
          feedback: isCorrect ? 'Exact hit.' : `Correct option: ${q.options?.[q.correctOptionIndex] ?? q.modelAnswer}`,
          missedPoints: isCorrect ? [] : q.expectedKeyPoints,
        });
        if (q.cardId) {
          await repo.recordReview(db, auth.user.id, {
            cardId: q.cardId,
            rating: mapQuizScoreToRating(score),
            aiScore: score,
          });
        }
      } else {
        const graded = written.get(q.id)!;
        gradedAnswers.push({
          questionId: q.id,
          userAnswer: resp?.userAnswer ?? '',
          score: graded.score,
          passed: graded.passed,
          feedback: graded.feedback,
          missedPoints: graded.missedPoints,
        });
        // Credit FSRS schedule so weekly/decay quizzes reduce daily backlog!
        if (q.cardId) {
          await repo.recordReview(db, auth.user.id, {
            cardId: q.cardId,
            rating: mapQuizScoreToRating(graded.score),
            userAnswerText: resp?.userAnswer ?? '',
            // Comparing words is no opinion, so it is not remembered as one.
            ...(!graded.unchecked && { aiScore: graded.score, aiFeedback: graded.feedback, missed: graded.missedPoints }),
          });
        }
      }
    }

    const scorePct =
      gradedAnswers.length > 0
        ? Math.round(gradedAnswers.reduce((s, a) => s + a.score, 0) / gradedAnswers.length)
        : 0;
    const now = Date.now();

    await db
      .update(schema.quizSessions)
      .set({
        answersJson: JSON.stringify(gradedAnswers),
        scorePct,
        completedAt: now,
      })
      .where(and(eq(schema.quizSessions.userId, auth.user.id), eq(schema.quizSessions.id, quiz.id)));

    if (quiz.folderId) {
      await db
        .update(schema.folders)
        .set({ lastReviewedAt: now, updatedAt: now })
        .where(and(eq(schema.folders.userId, auth.user.id), eq(schema.folders.id, quiz.folderId)));
    }

    const updated = await repo.getQuizSession(db, auth.user.id, quiz.id);
    return c.json({ quiz: updated });
  });

  // ---- Settings, AES-GCM BYOK & Import Tokens ----
  app.patch('/api/settings', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const parsed = z
      .object({
        name: z.string().min(1).max(80).optional(),
        dailyNewCardCap: z.number().int().min(5).max(100).optional(),
        decayThreshold: z.number().min(0.4).max(0.95).optional(),
        theme: z.enum(['paper', 'studio']).optional(),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Invalid settings' }, 400);

    const updated = await repo.updateUserPreferences(c.get('db'), auth.user.id, parsed.data);
    return c.json({ user: updated ? toSafeUser(updated) : auth.user });
  });

  app.put('/api/settings/byok', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const parsed = z
      .object({ geminiApiKey: z.string().min(20).max(200) })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Enter a valid Gemini API key' }, 400);
    if (!c.env.BYOK_MASTER_KEY) {
      return c.json({ error: 'Server BYOK encryption key is not configured.' }, 500);
    }

    const cleanKey = parsed.data.geminiApiKey.trim();
    const encrypted = await encryptSecret(cleanKey, c.env.BYOK_MASTER_KEY);
    const last4 = cleanKey.slice(-4);
    const updated = await repo.updateUserPreferences(c.get('db'), auth.user.id, {
      encryptedGeminiKey: encrypted,
      geminiKeyLast4: last4,
    });
    return c.json({ user: updated ? toSafeUser(updated) : auth.user });
  });

  app.delete('/api/settings/byok', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const updated = await repo.updateUserPreferences(c.get('db'), auth.user.id, {
      encryptedGeminiKey: null,
      geminiKeyLast4: null,
    });
    return c.json({ user: updated ? toSafeUser(updated) : auth.user });
  });

  app.get('/api/import-tokens', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const tokens = await repo.listImportTokens(c.get('db'), auth.user.id);
    return c.json({ tokens });
  });

  app.post('/api/import-tokens', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const parsed = z
      .object({ label: z.string().min(1).max(60).default('Obsidian CLI') })
      .safeParse(await c.req.json().catch(() => ({})));
    const label = parsed.success ? parsed.data.label : 'Obsidian CLI';

    const raw = `lkin_${randomToken(24)}`;
    const tokenHash = await sha256Hex(raw);
    const now = Date.now();
    const id = randomId('tok');
    await c.get('db').insert(schema.importTokens).values({
      id,
      userId: auth.user.id,
      tokenHash,
      label,
      prefix: raw.slice(0, 12),
      scopes: 'import,export',
      lastUsedAt: null,
      createdAt: now,
    });
    return c.json({ id, label, token: raw, prefix: raw.slice(0, 12) }, 201);
  });

  app.delete('/api/import-tokens/:id', async (c) => {
    const auth = requireUser(c);
    if (!auth) return c.json({ error: 'Unauthorized' }, 401);
    const ok = await repo.deleteImportToken(c.get('db'), auth.user.id, c.req.param('id'));
    if (!ok) return c.json({ error: 'Token not found' }, 404);
    return c.json({ ok: true });
  });

  // ---- Private Obsidian Cortex Importer (Token-Scoped strictly to token owner) ----
  const ImportBatchSchema = z.object({
    items: z
      .array(
        z.object({
          folderName: z.string().min(1).max(100),
          domain: z.enum(DOMAIN_IDS).default('other'),
          title: z.string().min(1).max(160),
          contentMd: z.string().min(1).max(80_000),
          authorType: z.enum(['user', 'ai_verified']).default('user'),
          contentHash: z.string().min(8).max(128),
          links: z.array(z.string().min(1).max(200)).max(200).optional(),
          /** No other page in this sync has the same topic and title, so an older copy can be replaced. */
          unique: z.boolean().default(false),
          cards: z
            .array(
              z.object({
                frontMd: z.string().min(3),
                backMd: z.string().min(3),
                cardType: z.enum(['recall', 'interview', 'scenario']).default('recall'),
              }),
            )
            .optional(),
        }),
      )
      .min(1)
      .max(50),
  });

  app.post('/api/import/obsidian', async (c) => {
    const db = c.get('db');
    // Allow either personal import Bearer token OR active browser session
    const tokenUser = await authenticateImportToken(db, c.req.header('Authorization'));
    const owner = tokenUser ?? c.get('rawUser');
    if (!owner) return c.json({ error: 'Unauthorized import token' }, 401);

    const parsed = ImportBatchSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid import payload' }, 400);
    }

    let importedNotes = 0;
    let skippedNotes = 0;
    let importedCards = 0;
    const folderCache = new Map<string, string>();

    for (const item of parsed.data.items) {
      let folderId = folderCache.get(item.folderName);
      if (!folderId) {
        const f = await repo.findOrCreateFolderByName(
          db,
          owner.id,
          item.folderName,
          item.domain,
          'Synced from personal Markdown cortex',
        );
        folderId = f.id;
        folderCache.set(item.folderName, folderId);
      }

      const existing = await repo.findNoteByHash(db, owner.id, folderId, item.contentHash);
      if (existing) {
        if (item.links) await repo.setNoteLinks(db, owner.id, existing.id, item.links);
        skippedNotes++;
        continue;
      }

      const older = item.unique ? await repo.findUntouchedVaultNote(db, owner.id, folderId, item.title) : null;
      await repo.upsertNote(db, owner.id, {
        id: older ?? undefined,
        folderId,
        authorType: item.authorType,
        title: item.title,
        contentMd: sanitizeMarkdown(item.contentMd),
        contentHash: item.contentHash,
        origin: 'vault',
        links: item.links,
      });
      if (older && item.links) await repo.setNoteLinks(db, owner.id, older, item.links);
      importedNotes++;

      if (item.cards) {
        for (const card of item.cards) {
          await repo.createCard(db, owner.id, {
            folderId,
            cardType: card.cardType,
            frontMd: sanitizeMarkdown(card.frontMd),
            backMd: sanitizeMarkdown(card.backMd),
            status: 'active',
          });
          importedCards++;
        }
      }
    }

    return c.json({
      ok: true,
      ownerEmail: owner.email,
      importedNotes,
      skippedNotes,
      importedCards,
    });
  });

  registerLearnRoutes(app, {
    requireUser,
    resolveGeminiKey,
    tokenOwner: (c) => authenticateImportToken(c.get('db'), c.req.header('Authorization'), 'export'),
  });

  // Fallback to Cloudflare Static Assets (SPA)
  app.all('*', async (c) => {
    if (c.env.ASSETS) {
      const file = await c.env.ASSETS.fetch(c.req.raw);
      const keep = keepFor(c.req.path, file);
      if (!keep) return file;
      const kept = new Response(file.body, file);
      kept.headers.set('Cache-Control', keep);
      return kept;
    }
    return c.text('LOCKIN API Worker running. Start Vite dev server for UI.', 200);
  });

  return app;
}

const app = createApp();
export default app;
