import { describe, expect, it } from 'vitest';
import { drizzle } from 'drizzle-orm/d1';
import * as schema from '../src/db/schema';
import { createApp } from '../src/server/index';
import { commitQuota, refundQuota, reserveQuota } from '../src/server/quota';
import type { Env } from '../src/server/types';
import { createTestD1 } from './helpers/mock-d1';

function makeEnv(db: D1Database): Env {
  return {
    DB: db,
    APP_NAME: 'LOCKIN',
    BYOK_MASTER_KEY: 'test-master-key-32-bytes-minimum-ok',
    ADMIN_EMAILS: 'admin@lockin.test',
  };
}

function cookieFrom(res: Response): string {
  const sc = res.headers.get('set-cookie') || '';
  return sc.split(';')[0];
}

describe('LOCKIN API integration: tenant isolation, quota ledger, BYOK, quizzes & Obsidian import', () => {
  it('enforces strict tenant isolation between User A and User B across every resource', async () => {
    const d1 = createTestD1();
    const env = makeEnv(d1);
    const app = createApp();

    // Register User A (admin via ADMIN_EMAILS) and User B (free consumer)
    const regA = await app.request(
      '/api/auth/register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Lind',
          email: 'admin@lockin.test',
          password: 'Password123!',
        }),
      },
      env,
    );
    expect(regA.status).toBe(201);
    const dataA = (await regA.json()) as { user: { plan: string } };
    expect(dataA.user.plan).toBe('admin');
    const cookieA = cookieFrom(regA);

    const regB = await app.request(
      '/api/auth/register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Bob',
          email: 'bob@lockin.test',
          password: 'Password123!',
        }),
      },
      env,
    );
    expect(regB.status).toBe(201);
    const dataB = (await regB.json()) as { user: { plan: string } };
    expect(dataB.user.plan).toBe('free');
    const cookieB = cookieFrom(regB);

    // User A creates a private folder + note + BYOK key
    const folderRes = await app.request(
      '/api/folders',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieA },
        body: JSON.stringify({ name: 'Private Trading Theses', domain: 'trading' }),
      },
      env,
    );
    expect(folderRes.status).toBe(201);
    const { folder: folderA } = (await folderRes.json()) as { folder: { id: string } };

    const noteRes = await app.request(
      `/api/folders/${folderA.id}/notes`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieA },
        body: JSON.stringify({ title: 'Secret Edge', contentMd: 'Only Lind should see this.' }),
      },
      env,
    );
    expect(noteRes.status).toBe(201);
    const { note: noteA } = (await noteRes.json()) as { note: { id: string } };

    // Save BYOK key for User A and confirm raw key never returns in /api/auth/me
    const byokRes = await app.request(
      '/api/settings/byok',
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookieA },
        body: JSON.stringify({ geminiApiKey: 'AIzaSySuperSecretKey9999' }),
      },
      env,
    );
    expect(byokRes.status).toBe(200);
    const byokText = await byokRes.text();
    expect(byokText).not.toContain('AIzaSySuperSecretKey9999');
    expect(byokText).toContain('9999');

    // User B tries to read User A's folder -> 404
    const leakFolder = await app.request(
      `/api/folders/${folderA.id}`,
      { headers: { Cookie: cookieB } },
      env,
    );
    expect(leakFolder.status).toBe(404);

    // User B tries to delete User A's note -> 404
    const leakDelete = await app.request(
      `/api/notes/${noteA.id}`,
      { method: 'DELETE', headers: { Cookie: cookieB } },
      env,
    );
    expect(leakDelete.status).toBe(404);

    // User A generates an Obsidian import token and imports notes -> invisible to User B!
    const tokRes = await app.request(
      '/api/import-tokens',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieA },
        body: JSON.stringify({ label: 'Lind Brain' }),
      },
      env,
    );
    expect(tokRes.status).toBe(201);
    const { token } = (await tokRes.json()) as { token: string };
    expect(token.startsWith('lkin_')).toBe(true);

    const imp1 = await app.request(
      '/api/import/obsidian',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          items: [
            {
              folderName: 'AI Engineering & Agentic Systems',
              domain: 'ai',
              title: 'LLM Wiki Pattern',
              contentMd: 'Raw sources are immutable; wiki pages compound.',
              authorType: 'ai_verified',
              contentHash: 'abc1234567890hash',
            },
          ],
        }),
      },
      env,
    );
    expect(imp1.status).toBe(200);
    const imp1Data = (await imp1.json()) as { importedNotes: number; skippedNotes: number };
    expect(imp1Data.importedNotes).toBe(1);

    // Re-importing the exact same hash is idempotent (0 imported, 1 skipped)
    const imp2 = await app.request(
      '/api/import/obsidian',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          items: [
            {
              folderName: 'AI Engineering & Agentic Systems',
              domain: 'ai',
              title: 'LLM Wiki Pattern',
              contentMd: 'Raw sources are immutable; wiki pages compound.',
              authorType: 'ai_verified',
              contentHash: 'abc1234567890hash',
            },
          ],
        }),
      },
      env,
    );
    const imp2Data = (await imp2.json()) as { importedNotes: number; skippedNotes: number };
    expect(imp2Data.importedNotes).toBe(0);
    expect(imp2Data.skippedNotes).toBe(1);

    // Confirm User B cannot see the imported folder
    const foldersB = await app.request('/api/folders', { headers: { Cookie: cookieB } }, env);
    const foldersBData = (await foldersB.json()) as { folders: Array<{ name: string }> };
    expect(foldersBData.folders.some((f) => f.name === 'AI Engineering & Agentic Systems')).toBe(
      false,
    );
  });

  it('enforces quota ledger reservation, 1-concurrent-job lock, daily cap & refund on failure', async () => {
    const d1 = createTestD1();
    const db = drizzle(d1, { schema });
    const now = Date.UTC(2026, 5, 10, 12, 0, 0);

    // Seed dummy user row for FK
    await db.insert(schema.users).values({
      id: 'usr_quota_test',
      email: 'q@test.com',
      name: 'Quota User',
      plan: 'free',
      createdAt: now,
      updatedAt: now,
    });

    // Reserve job 1 -> allowed
    const r1 = await reserveQuota(db, {
      userId: 'usr_quota_test',
      plan: 'free',
      action: 'video_watch',
      jobId: 'job_1',
      usingByok: false,
      nowMs: now,
    });
    expect(r1.allowed).toBe(true);

    // Concurrent job 2 while job 1 is still reserved -> blocked!
    const rConcurrent = await reserveQuota(db, {
      userId: 'usr_quota_test',
      plan: 'free',
      action: 'video_watch',
      jobId: 'job_2',
      usingByok: false,
      nowMs: now + 5000,
    });
    expect(rConcurrent.allowed).toBe(false);
    expect(rConcurrent.reason).toContain('currently being analyzed');

    // Refund job 1 on failure -> restores full daily budget
    await refundQuota(db, 'usr_quota_test', 'job_1');

    // Now 3 sequential jobs succeed (free limit = 3), 4th is blocked
    for (let i = 1; i <= 3; i++) {
      const res = await reserveQuota(db, {
        userId: 'usr_quota_test',
        plan: 'free',
        action: 'video_watch',
        jobId: `ok_${i}`,
        usingByok: false,
        nowMs: now + i * 1000,
      });
      expect(res.allowed).toBe(true);
      await commitQuota(db, 'usr_quota_test', `ok_${i}`);
    }

    const r4 = await reserveQuota(db, {
      userId: 'usr_quota_test',
      plan: 'free',
      action: 'video_watch',
      jobId: 'ok_4',
      usingByok: false,
      nowMs: now + 10_000,
    });
    expect(r4.allowed).toBe(false);
    expect(r4.reason).toContain('limit reached');
  });

  it('runs a full weekly quiz & credits underlying FSRS card schedules on submit', async () => {
    const d1 = createTestD1();
    const env = makeEnv(d1);
    const app = createApp();

    const reg = await app.request(
      '/api/auth/register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Student',
          email: 'student@lockin.test',
          password: 'Password123!',
        }),
      },
      env,
    );
    const cookie = cookieFrom(reg);

    // Generate weekly quiz on starter folder (uses deterministic fallback when GOOGLE_API_KEY unset)
    const qRes = await app.request(
      '/api/quizzes/generate',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ mode: 'interview', triggerType: 'weekly', questionCount: 3 }),
      },
      env,
    );
    expect(qRes.status).toBe(201);
    const { quiz } = (await qRes.json()) as {
      quiz: { id: string; questions: Array<{ id: string; modelAnswer: string }> };
    };
    expect(quiz.questions.length).toBeGreaterThan(0);

    // Submit answers matching the model answers -> should grade & credit FSRS reps
    const subRes = await app.request(
      `/api/quizzes/${quiz.id}/submit`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({
          responses: quiz.questions.map((q) => ({
            questionId: q.id,
            userAnswer: q.modelAnswer,
          })),
        }),
      },
      env,
    );
    expect(subRes.status).toBe(200);
    const subData = (await subRes.json()) as { quiz: { scorePct: number; completedAt: number } };
    expect(subData.quiz.scorePct).toBeGreaterThanOrEqual(75);
    expect(subData.quiz.completedAt).toBeTruthy();

    // Radar should now reflect reviewedToday >= quiz.questions.length
    const radarRes = await app.request('/api/radar', { headers: { Cookie: cookie } }, env);
    const radar = (await radarRes.json()) as { reviewedToday: number };
    expect(radar.reviewedToday).toBeGreaterThanOrEqual(quiz.questions.length);

    // Double-submitting a completed quiz must fail with 409 Conflict (prevents FSRS inflation)
    const doubleSub = await app.request(
      `/api/quizzes/${quiz.id}/submit`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ responses: [] }),
      },
      env,
    );
    expect(doubleSub.status).toBe(409);
  });

  it('serves global video_cache hits at $0 quota and rejects javascript: URLs in transcripts', async () => {
    const d1 = createTestD1();
    const db = drizzle(d1, { schema });
    const env = makeEnv(d1);
    const app = createApp();
    const now = Date.now();

    const reg = await app.request(
      '/api/auth/register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Learner',
          email: 'learner@lockin.test',
          password: 'Password123!',
        }),
      },
      env,
    );
    const cookie = cookieFrom(reg);
    const foldersRes = await app.request('/api/folders', { headers: { Cookie: cookie } }, env);
    const { folders } = (await foldersRes.json()) as { folders: Array<{ id: string }> };
    const folderId = folders[0].id;

    // Seed video_cache with a known videoId
    await db.insert(schema.videoCache).values({
      videoId: 'aircAruvnKk',
      title: 'But what is a neural network?',
      channelName: '3Blue1Brown',
      durationSec: 1152,
      model: 'gemini-2.5-flash',
      summaryMd: '- Neural networks compose weighted linear sums with nonlinearities.',
      aiReferenceMd: '## Core Mental Model\nLayers transform vector spaces.',
      keyMomentsJson: JSON.stringify([
        { timestampSec: 180, label: 'Activations', concept: 'Neuron holds 0..1 activation', visualDetail: '784 pixel grid' },
      ]),
      formulasOrCodeJson: '[]',
      suggestedCardsJson: JSON.stringify([
        { cardType: 'recall', frontMd: 'What is a neuron activation?', backMd: 'A number representing intensity passed through a nonlinearity.', rubric: ['Number', 'Nonlinearity'], sourceTimestampSec: 180 },
      ]),
      cachedAt: now,
    });

    // Submitting this YouTube URL hits video_cache -> 201 ready, cached: true, zero Gemini API key needed!
    const ytRes = await app.request(
      `/api/folders/${folderId}/sources/youtube`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ url: 'https://www.youtube.com/watch?v=aircAruvnKk' }),
      },
      env,
    );
    expect(ytRes.status).toBe(201);
    const ytData = (await ytRes.json()) as { cached: boolean; status: string; sourceId: string };
    expect(ytData.cached).toBe(true);
    expect(ytData.status).toBe('ready');

    // Source GET returns clean DTO (no r2Key or userId leaked)
    const srcGet = await app.request(`/api/sources/${ytData.sourceId}`, { headers: { Cookie: cookie } }, env);
    const srcText = await srcGet.text();
    expect(srcText).not.toContain('r2Key');
    expect(srcText).not.toContain('userId');

    // Reject javascript: protocol in transcript URL
    const xssUrlRes = await app.request(
      `/api/folders/${folderId}/sources/transcript`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({
          title: 'Bad URL',
          url: 'javascript:alert(1)',
          transcript: 'This transcript is long enough to pass the minimum character length check.',
        }),
      },
      env,
    );
    expect(xssUrlRes.status).toBe(400);
  });

  it('serves folder retention history, re-explains leech cards, and guards Google OAuth routes', async () => {
    const d1 = createTestD1();
    const env = makeEnv(d1);
    const app = createApp();

    // Google OAuth unconfigured -> 503 cleanly, callback rejects missing state
    const oauthStart = await app.request('/api/auth/google', {}, env);
    expect(oauthStart.status).toBe(503);
    const oauthCb = await app.request('/api/auth/google/callback?state=bad&code=abc', {}, env);
    expect(oauthCb.status).toBe(302);
    expect(oauthCb.headers.get('location')).toContain('oauth_error=');

    // Register user & get first folder + card
    const reg = await app.request(
      '/api/auth/register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'V11 Tester',
          email: 'v11@test.com',
          password: 'Password123!',
        }),
      },
      env,
    );
    expect(reg.status).toBe(201);
    const cookie = cookieFrom(reg);

    const radarRes = await app.request('/api/radar', { headers: { Cookie: cookie } }, env);
    const radar = (await radarRes.json()) as { folders: Array<{ id: string }> };
    const folderId = radar.folders[0].id;

    // Fetch retention history
    const histRes = await app.request(
      `/api/folders/${folderId}/retention-history`,
      { headers: { Cookie: cookie } },
      env,
    );
    expect(histRes.status).toBe(200);
    const histData = (await histRes.json()) as {
      history: Array<{ date: string; retentionPct: number; reviews: number }>;
      decayThresholdPct: number;
    };
    expect(histData.history.length).toBeGreaterThanOrEqual(2);
    expect(histData.decayThresholdPct).toBe(75);

    // Get a card and re-explain it (works gracefully in fallback mode without Gemini key)
    const folderDetailRes = await app.request(
      `/api/folders/${folderId}`,
      { headers: { Cookie: cookie } },
      env,
    );
    const folderDetail = (await folderDetailRes.json()) as { cards: Array<{ id: string }> };
    const cardId = folderDetail.cards[0].id;

    const reRes = await app.request(
      `/api/cards/${cardId}/reexplain`,
      { method: 'POST', headers: { Cookie: cookie } },
      env,
    );
    expect(reRes.status).toBe(200);
    const reData = (await reRes.json()) as {
      card: { id: string; backMd: string; status: string };
      analogy: string;
    };
    expect(reData.card.id).toBe(cardId);
    expect(reData.card.status).toBe('active');
    expect(reData.card.backMd).toContain('Mental Model / Analogy');
  });
});
