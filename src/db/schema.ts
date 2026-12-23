import { integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  passwordHash: text('password_hash'),
  googleId: text('google_id').unique(),
  plan: text('plan').notNull().default('free'),
  encryptedGeminiKey: text('encrypted_gemini_key'),
  geminiKeyLast4: text('gemini_key_last4'),
  dailyNewCardCap: integer('daily_new_card_cap').notNull().default(20),
  decayThreshold: real('decay_threshold').notNull().default(0.75),
  theme: text('theme').notNull().default('paper'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: integer('expires_at').notNull(),
  createdAt: integer('created_at').notNull(),
});

export const folders = sqliteTable('folders', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  parentId: text('parent_id'),
  name: text('name').notNull(),
  domain: text('domain').notNull().default('other'),
  /** The group it is shown in. Empty for topics from before categories, which are shown under their subject. */
  category: text('category').notNull().default(''),
  description: text('description').notNull().default(''),
  /** The day of the exam, at midnight UTC. */
  examAt: integer('exam_at'),
  lastReviewedAt: integer('last_reviewed_at'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const notes = sqliteTable('notes', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  folderId: text('folder_id').notNull(),
  authorType: text('author_type').notNull().default('user'),
  title: text('title').notNull(),
  contentMd: text('content_md').notNull().default(''),
  sourceIdsJson: text('source_ids_json').notNull().default('[]'),
  contentHash: text('content_hash'),
  linksJson: text('links_json').notNull().default('[]'),
  origin: text('origin').notNull().default(''),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const lessons = sqliteTable('lessons', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  kind: text('kind').notNull(),
  title: text('title').notNull(),
  question: text('question').notNull(),
  bodyJson: text('body_json').notNull(),
  createdAt: integer('created_at').notNull(),
});

export const asks = sqliteTable('asks', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  lessonId: text('lesson_id').notNull(),
  question: text('question').notNull(),
  answer: text('answer').notNull(),
  cardFront: text('card_front').notNull().default(''),
  cardBack: text('card_back').notNull().default(''),
  kept: integer('kept', { mode: 'boolean' }).notNull().default(false),
  createdAt: integer('created_at').notNull(),
});

export const sources = sqliteTable('sources', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  folderId: text('folder_id').notNull(),
  kind: text('kind').notNull(),
  title: text('title').notNull(),
  url: text('url'),
  videoId: text('video_id'),
  channelName: text('channel_name'),
  durationSec: integer('duration_sec'),
  r2Key: text('r2_key'),
  status: text('status').notNull().default('queued'),
  summaryMd: text('summary_md').notNull().default(''),
  keyMomentsJson: text('key_moments_json').notNull().default('[]'),
  formulasOrCodeJson: text('formulas_or_code_json').notNull().default('[]'),
  transcriptExcerpt: text('transcript_excerpt').notNull().default(''),
  errorMessage: text('error_message'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const videoCache = sqliteTable('video_cache', {
  videoId: text('video_id').primaryKey(),
  title: text('title').notNull(),
  channelName: text('channel_name').notNull().default(''),
  durationSec: integer('duration_sec'),
  model: text('model').notNull(),
  summaryMd: text('summary_md').notNull(),
  aiReferenceMd: text('ai_reference_md').notNull(),
  keyMomentsJson: text('key_moments_json').notNull().default('[]'),
  formulasOrCodeJson: text('formulas_or_code_json').notNull().default('[]'),
  suggestedCardsJson: text('suggested_cards_json').notNull().default('[]'),
  cachedAt: integer('cached_at').notNull(),
});

export const cards = sqliteTable('cards', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  folderId: text('folder_id').notNull(),
  sourceId: text('source_id'),
  sourceTimestampSec: integer('source_timestamp_sec'),
  cardType: text('card_type').notNull().default('recall'),
  frontMd: text('front_md').notNull(),
  backMd: text('back_md').notNull(),
  rubricJson: text('rubric_json').notNull().default('[]'),
  status: text('status').notNull().default('active'),
  dueAt: integer('due_at').notNull(),
  stability: real('stability').notNull().default(0),
  difficulty: real('difficulty').notNull().default(0),
  elapsedDays: integer('elapsed_days').notNull().default(0),
  scheduledDays: integer('scheduled_days').notNull().default(0),
  reps: integer('reps').notNull().default(0),
  lapses: integer('lapses').notNull().default(0),
  fsrsState: integer('fsrs_state').notNull().default(0),
  lastReviewAt: integer('last_review_at'),
  variantsJson: text('variants_json').notNull().default(''),
  noteId: text('note_id'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const videoFrames = sqliteTable(
  'video_frames',
  {
    userId: text('user_id').notNull(),
    videoId: text('video_id').notNull(),
    second: integer('second').notNull(),
    status: text('status').notNull().default('wanted'),
    jpegBase64: text('jpeg_base64').notNull().default(''),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.videoId, t.second] })],
);

export const reviewLogs = sqliteTable('review_logs', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  cardId: text('card_id').notNull(),
  folderId: text('folder_id').notNull(),
  rating: integer('rating').notNull(),
  userAnswerText: text('user_answer_text'),
  aiScore: integer('ai_score'),
  aiFeedback: text('ai_feedback'),
  durationMs: integer('duration_ms').notNull().default(0),
  reviewedAt: integer('reviewed_at').notNull(),
  missedJson: text('missed_json').notNull().default(''),
  submission: text('submission'),
});

export const plans = sqliteTable('plans', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  title: text('title').notNull(),
  topicsJson: text('topics_json').notNull(),
  createdAt: integer('created_at').notNull(),
});

export const pushSubs = sqliteTable('push_subs', {
  endpoint: text('endpoint').primaryKey(),
  userId: text('user_id').notNull(),
  hour: integer('hour').notNull(),
  tz: text('tz').notNull(),
  lastDay: text('last_day').notNull().default(''),
  createdAt: integer('created_at').notNull(),
});

export const quizSessions = sqliteTable('quiz_sessions', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  folderId: text('folder_id'),
  triggerType: text('trigger_type').notNull().default('manual'),
  mode: text('mode').notNull().default('recall'),
  title: text('title').notNull(),
  questionsJson: text('questions_json').notNull().default('[]'),
  answersJson: text('answers_json').notNull().default('[]'),
  scorePct: real('score_pct'),
  completedAt: integer('completed_at'),
  createdAt: integer('created_at').notNull(),
});

export const quotaLedger = sqliteTable('quota_ledger', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  action: text('action').notNull(),
  costUnits: integer('cost_units').notNull().default(1),
  status: text('status').notNull().default('reserved'),
  jobId: text('job_id').notNull(),
  createdAt: integer('created_at').notNull(),
});

export const importTokens = sqliteTable('import_tokens', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  label: text('label').notNull(),
  prefix: text('prefix').notNull(),
  scopes: text('scopes').notNull().default('import'),
  lastUsedAt: integer('last_used_at'),
  createdAt: integer('created_at').notNull(),
});
