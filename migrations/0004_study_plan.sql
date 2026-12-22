-- Repeated mistakes, exam dates, study plans and the daily reminder. Nothing here removes anything.

-- What the AI said an answer left out, so the same gap can be recognised next time.
ALTER TABLE review_logs ADD COLUMN missed_json TEXT NOT NULL DEFAULT '';
-- One id per answer, so an answer that is sent twice over a bad connection counts once.
ALTER TABLE review_logs ADD COLUMN submission TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_reviews_submission ON review_logs(user_id, submission) WHERE submission IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_reviews_card ON review_logs(user_id, card_id, reviewed_at);

-- The day of the exam, at midnight UTC.
ALTER TABLE folders ADD COLUMN exam_at INTEGER;

-- The topics found in what somebody brought. Each one has a note, and a lesson once they start it.
CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  topics_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_plans_user ON plans(user_id, created_at);

-- A device that asked for one reminder a day.
CREATE TABLE IF NOT EXISTS push_subs (
  endpoint TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  hour INTEGER NOT NULL,
  tz TEXT NOT NULL,
  last_day TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_push_user ON push_subs(user_id);
