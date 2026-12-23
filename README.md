<p align="center">
  <img src="docs/images/hero-banner.jpg" alt="LOCKIN — Step inside your memory. AI Learning & Spaced-Repetition OS" width="100%" />
</p>

# LOCKIN — Consumer AI Learning & Memory OS

A drill-first, multi-domain learning and spaced-repetition web application built for **Cloudflare Workers + D1 + Gemini**.

<p align="center">
  <img src="docs/images/workspace-showcase.jpg" alt="LOCKIN desktop 3D cortex dashboard and iPhone active recall PWA" width="100%" />
</p>

## Architecture

- **Frontend:** Vite 6 + React 19 + TypeScript + Tailwind CSS v4 + Motion + three.js (the cortex, loaded after the UI)
- **Backend:** Hono on Cloudflare Workers (serving static SPA assets + `/api/*` in one deploy)
- **Database:** Cloudflare D1 (SQLite) + Drizzle ORM with code-enforced per-user tenant scoping
- **Spaced Repetition:** Deterministic FSRS-5 via `ts-fsrs` with forgetting-curve retrievability radar, daily new-card caps, leech detection, and quiz-to-FSRS interval crediting
- **Multimodal AI:** Gemini 2.5 Flash native YouTube URL watching + uploaded clip File API analysis + global `video_cache` + AI-verified reference notes + rubric-graded recall/interview/hackathon quizzes
- **Security:** PBKDF2-SHA256 salted passwords, HTTP-only hashed session cookies, AES-256-GCM BYOK Gemini key encryption, Cloudflare Turnstile signup guard, transactional quota ledger (reserve → commit/refund, 1-concurrent-job lock)

<p align="center">
  <img src="docs/images/cortex-knowledge-fsrs.jpg" alt="Cortex 3D Knowledge Graph with Obsidian sync and FSRS-5 Memory Radar forgetting curve" width="100%" />
</p>

## Learning methods

<p align="center">
  <img src="docs/images/learning-pipeline.jpg" alt="Bring anything into LOCKIN Engine (Gemini Multimodal + FSRS-5) to generate a Guided Lesson, Visual Breakdown, System Game, and Spaced Recall" width="100%" />
</p>

- **Bring anything** (`/app/learn`): drop in Word, PowerPoint, Excel, PDF, OpenDocument, e-book, RTF, notebook, code, audio and video files, photos, links and text together. **Make one lesson from all of it** has Gemini watch the video and builds a lesson, a breakdown, a game and questions from everything at once. **Split it into topics** lists what it finds instead: you pick one to start with and the rest wait as a study plan. Office files are opened in the browser (`src/client/lib/documents.ts`), because Gemini only sees the layout of PDFs. Files are read once and not kept; a note is written for each topic.
- **Guided lessons** (`/app/learn`): say what you want to understand, or paste a YouTube link. The tutor ranks five ways to learn that topic (watch, take apart, read, play, get tested) with a reason for each. You pick one or more and it builds them into one lesson, in the order that suits the topic. The parts are made at the same time, with a percentage and the time left.
- **Today's revision** (`/app/today`): about eight questions on what is closest to being forgotten, with the reason beside each. The kind of question changes: teach it, pick the right one, put it in order, find the mistake, describe the picture. What you miss comes back before you finish.
- **Lessons and games** (`/app/learn`): ask anything. The tutor reads your matching notes first, cites them and names what they do not cover. A lesson starts with a guess and ends with you explaining it back. A game turns the topic into a cause and effect system to keep alive.
- **Knowledge** (`/app/knowledge`): every note and every link between notes, inside the cortex.
- **Notes** from your own writing, pasted AI summaries, `.md`/`.txt` files, video analysis and saved lessons. Any note can suggest recall cards, which wait for your approval.
- **Recall**: say how sure you are before the answer, forgotten cards return in the same session, and mixed recall takes turns between topics.
- **Weak spots** (`/app/weak`): what you miss again and again, what your answers leave out, and a short session on only that.
- **Exam dates**: give a topic a date and today's revision makes sure it all comes back before then.
- **Say it out loud**: any written answer can be spoken instead.
- **Explain it simply** (Feynman) and **Empty your head** (blurting) check a whole topic against your weakest cards.

What leaves the app: the question, the matching note passages, the note you ask for cards from, your explanations, your recordings, the files you bring and your videos go to Gemini. Opening home or today's revision also sends the questions and answers of the cards picked for today, once each, to have them asked in other ways. Everything else waits until you press a button.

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

# 2. Apply schema migrations remotely. Do this BEFORE step 4: the app needs every migration.
#    0003 also empties the shared video_cache, whose saved moments had wrong times. Notes and cards are not touched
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

Folders listed in `tools/skip-dirs.mjs` are left out on purpose, and each run prints which ones: private and work folders, `raw`, `templates` and `tmp`.


```bash
node tools/import-obsidian.mjs --vault "D:\Obsidian\Lind Brain" --extra "C:\Users\PC1\Desktop\claude\trading-brain\brain-memory" --dry-run
node tools/import-obsidian.mjs --url "https://your-domain.com" --token "lkin_..." --vault "D:\Obsidian\Lind Brain" --extra "C:\Users\PC1\Desktop\claude\trading-brain\brain-memory"
```

## Sending what you learn back to the vault

Every lesson, breakdown, game and note made in LOCKIN can be copied into `wiki/outputs/LockIn/<topic>/`, with links between them and to the vault pages they used. Make a token in `/app/settings`, then put this in `.env.vault` (git ignores it):

```bash
LOCKIN_URL=https://your-domain.com
LOCKIN_TOKEN=lkin_...
LOCKIN_VAULT=/path/to/your-vault
```

```bash
node tools/sync-to-vault.mjs --dry-run   # show what would be written
node tools/sync-to-vault.mjs             # write it
node tools/sync-to-vault.mjs --install   # do that every hour (Windows Task Scheduler)
```

It writes only in that folder. A page you edited is never overwritten, a page you deleted is not brought back, and a page you renamed or moved stays where you put it.

## Pictures from videos

The site cannot open a video itself, so lessons play the exact moment from YouTube. A helper on your PC adds a still for each moment, which also makes "Describe the picture" questions possible. It needs `yt-dlp` and `ffmpeg`, plus `agent-reach` to search when YouTube will not answer the site, and uses the same `.env.vault`:

```bash
node tools/study-helper.mjs              # do what is waiting
node tools/study-helper.mjs --install    # check every 10 minutes (Windows Task Scheduler)
```

Each video is downloaded to a temporary folder, three stills are taken per moment, the most detailed is sent, and the download is deleted. When YouTube refuses for a while, the moments wait for the next run, for up to a month.

## A second look by Claude

A job on your PC has Claude Code read what Gemini wrote and correct what is wrong or unclear, using your own Claude plan. It works only for the account whose token is in `.env.vault`, and only while the PC is on. Lessons never wait for it. What it changed is listed at the bottom of the lesson.

```bash
node tools/claude-check.mjs --dry-run    # show the corrections, change nothing
node tools/claude-check.mjs              # check up to 3 of the newest
node tools/claude-check.mjs --install    # every 30 minutes (Windows Task Scheduler)
```

There is no "Sign in with Claude" in the site, because Anthropic [does not allow it](https://code.claude.com/docs/en/legal-and-compliance) for other apps.

## Daily reminder

Turned on per device in `/app/settings`. On an iPhone it only works from the home screen icon. Pages has no timer, so a second Worker, `workers/reminders`, calls the site every 15 minutes. The push itself carries no message.

```bash
node scripts/setup-reminders.mjs --local   # keys for this PC, in .dev.vars
node scripts/setup-reminders.mjs --live    # once: secrets for the site, then the timer Worker. Deploy the site after it
```

## Paying for Gemini

A key saved in `/app/settings` is used instead of the site's own, without LOCKIN's daily limits. Google does not allow other apps to sign in with a Gemini subscription, but Google AI Pro and Ultra include monthly credits that a billed API key can use. Settings has the steps.
