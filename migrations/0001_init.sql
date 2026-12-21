-- LOCKIN Initial D1 Schema (SQLite)
-- Every user-owned table carries user_id and indexed lookup keys for strict tenant scoping.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT,
  google_id TEXT UNIQUE,
  plan TEXT NOT NULL DEFAULT 'free',
  encrypted_gemini_key TEXT,
  gemini_key_last4 TEXT,
  daily_new_card_cap INTEGER NOT NULL DEFAULT 20,
  decay_threshold REAL NOT NULL DEFAULT 0.75,
  theme TEXT NOT NULL DEFAULT 'paper',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS folders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_id TEXT,
  name TEXT NOT NULL,
  domain TEXT NOT NULL DEFAULT 'other',
  description TEXT NOT NULL DEFAULT '',
  last_reviewed_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_folders_user ON folders(user_id);

CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  folder_id TEXT NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
  author_type TEXT NOT NULL DEFAULT 'user',
  title TEXT NOT NULL,
  content_md TEXT NOT NULL DEFAULT '',
  source_ids_json TEXT NOT NULL DEFAULT '[]',
  content_hash TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notes_user_folder ON notes(user_id, folder_id);
CREATE INDEX IF NOT EXISTS idx_notes_hash ON notes(user_id, content_hash);

CREATE TABLE IF NOT EXISTS sources (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  folder_id TEXT NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  url TEXT,
  video_id TEXT,
  channel_name TEXT,
  duration_sec INTEGER,
  r2_key TEXT,
  status TEXT NOT NULL DEFAULT 'queued',
  summary_md TEXT NOT NULL DEFAULT '',
  key_moments_json TEXT NOT NULL DEFAULT '[]',
  formulas_or_code_json TEXT NOT NULL DEFAULT '[]',
  transcript_excerpt TEXT NOT NULL DEFAULT '',
  error_message TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sources_user_folder ON sources(user_id, folder_id);

CREATE TABLE IF NOT EXISTS video_cache (
  video_id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  channel_name TEXT NOT NULL DEFAULT '',
  duration_sec INTEGER,
  model TEXT NOT NULL,
  summary_md TEXT NOT NULL,
  ai_reference_md TEXT NOT NULL,
  key_moments_json TEXT NOT NULL DEFAULT '[]',
  formulas_or_code_json TEXT NOT NULL DEFAULT '[]',
  suggested_cards_json TEXT NOT NULL DEFAULT '[]',
  cached_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS cards (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  folder_id TEXT NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
  source_id TEXT,
  source_timestamp_sec INTEGER,
  card_type TEXT NOT NULL DEFAULT 'recall',
  front_md TEXT NOT NULL,
  back_md TEXT NOT NULL,
  rubric_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'active',
  due_at INTEGER NOT NULL,
  stability REAL NOT NULL DEFAULT 0,
  difficulty REAL NOT NULL DEFAULT 0,
  elapsed_days INTEGER NOT NULL DEFAULT 0,
  scheduled_days INTEGER NOT NULL DEFAULT 0,
  reps INTEGER NOT NULL DEFAULT 0,
  lapses INTEGER NOT NULL DEFAULT 0,
  fsrs_state INTEGER NOT NULL DEFAULT 0,
  last_review_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cards_user_due ON cards(user_id, status, due_at);
CREATE INDEX IF NOT EXISTS idx_cards_user_folder ON cards(user_id, folder_id);

CREATE TABLE IF NOT EXISTS review_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  folder_id TEXT NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL,
  user_answer_text TEXT,
  ai_score INTEGER,
  ai_feedback TEXT,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  reviewed_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_reviews_user_time ON review_logs(user_id, reviewed_at);

CREATE TABLE IF NOT EXISTS quiz_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  folder_id TEXT,
  trigger_type TEXT NOT NULL DEFAULT 'manual',
  mode TEXT NOT NULL DEFAULT 'recall',
  title TEXT NOT NULL,
  questions_json TEXT NOT NULL DEFAULT '[]',
  answers_json TEXT NOT NULL DEFAULT '[]',
  score_pct REAL,
  completed_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_quizzes_user ON quiz_sessions(user_id, created_at);

CREATE TABLE IF NOT EXISTS quota_ledger (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  cost_units INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'reserved',
  job_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_quota_user_action_time ON quota_ledger(user_id, action, created_at);
CREATE INDEX IF NOT EXISTS idx_quota_job ON quota_ledger(job_id);

CREATE TABLE IF NOT EXISTS import_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  prefix TEXT NOT NULL,
  scopes TEXT NOT NULL DEFAULT 'import',
  last_used_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_import_tokens_user ON import_tokens(user_id);
