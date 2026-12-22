# LOCKIN — Consumer AI Learning & Memory OS

A drill-first, multi-domain learning and spaced-repetition web application built for **Cloudflare Workers + D1 + Gemini 2.5 Flash**.

## Architecture

- **Frontend:** Vite 6 + React 19 + TypeScript + Tailwind CSS v4 + Motion + three.js (the cortex, loaded after the UI)
- **Backend:** Hono on Cloudflare Workers (serving static SPA assets + `/api/*` in one deploy)
- **Database:** Cloudflare D1 (SQLite) + Drizzle ORM with code-enforced per-user tenant scoping
- **Spaced Repetition:** Deterministic FSRS-5 via `ts-fsrs` with forgetting-curve retrievability radar, daily new-card caps, leech detection, and quiz-to-FSRS interval crediting
- **Multimodal AI:** Gemini 2.5 Flash native YouTube URL watching + uploaded clip File API analysis + global `video_cache` + AI-verified reference notes + rubric-graded recall/interview/hackathon quizzes
- **Security:** PBKDF2-SHA256 salted passwords, HTTP-only hashed session cookies, AES-256-GCM BYOK Gemini key encryption, Cloudflare Turnstile signup guard, transactional quota ledger (reserve → commit/refund, 1-concurrent-job lock)

## Learning methods

- **Lessons and games** (`/app/learn`): ask anything. The tutor reads your matching notes first, cites them and names what they do not cover. A lesson starts with a guess and ends with you explaining it back. A game turns the topic into a cause and effect system to keep alive.
- **Knowledge** (`/app/knowledge`): every note and every link between notes, inside the cortex.
- **Notes** from your own writing, pasted AI summaries, `.md`/`.txt` files, video analysis and saved lessons. Any note can suggest recall cards, which wait for your approval.
- **Recall**: say how sure you are before the answer, forgotten cards return in the same session, and mixed recall takes turns between topics.
- **Explain it simply** (Feynman) and **Empty your head** (blurting) check a whole topic against your weakest cards.

What leaves the app: the question, the matching note passages, the note you ask for cards from, your explanations and your videos go to Gemini. Nothing is sent until you press the button.

## Local Development

```bash
npm install
cp .dev.vars.example .dev.vars   # Add your GOOGLE_API_KEY, AUTH_SECRET, BYOK_MASTER_KEY
npm run db:migrate:local
npm run build
npm run dev:worker               # Serves UI + API + local D1 on http://127.0.0.1:8787
```

## On an iPhone

Open the deployed site in Safari, tap Share, then Add to Home Screen. It opens full screen at `/app` and needs a connection: `public/sw.js` only keeps the "No connection" page. The phone cannot reach `localhost`. The PNG icons are drawn from `public/icon.svg`.

## Testing & Verification

```bash
npm run typecheck
npm test
npm run build
```

## Deploy to Your Cloudflare Domain

```bash
# 1. Create production D1 database and paste database_id into wrangler.jsonc
npx wrangler d1 create lockin-db

# 2. Apply schema migrations remotely. Do this BEFORE step 4: the app needs migration 0002
npm run db:migrate:remote

# 3. Set production secrets
npx wrangler secret put GOOGLE_API_KEY
npx wrangler secret put AUTH_SECRET
npx wrangler secret put BYOK_MASTER_KEY
npx wrangler secret put ADMIN_EMAILS
# Optional: TURNSTILE_SECRET_KEY / TURNSTILE_SITE_KEY

# 4. Build & deploy frontend + Worker API together
npm run deploy
```

Then attach your custom domain in **Cloudflare Dashboard → Workers & Pages → lockin → Settings → Domains & Routes**.

## Private Obsidian Cortex Importer

Generate a personal scoped token in `/app/settings`, then run locally (read-only on your vault). Running it again adds new pages and updates changed ones. A page you edited in LOCKIN is never overwritten.

Folders listed in `SKIP_DIRS` are left out on purpose, and each run prints which ones: private and work folders, `raw`, `templates` and `tmp`.


```bash
node tools/import-obsidian.mjs --vault "D:\Obsidian\Lind Brain" --extra "C:\Users\PC1\Desktop\claude\trading-brain\brain-memory" --dry-run
node tools/import-obsidian.mjs --url "https://your-domain.com" --token "lkin_..." --vault "D:\Obsidian\Lind Brain" --extra "C:\Users\PC1\Desktop\claude\trading-brain\brain-memory"
```
