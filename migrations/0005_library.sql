-- Categories above topics, and questions asked inside a lesson. Nothing here removes or changes anything.

-- Empty means the topic is still shown under its subject.
ALTER TABLE folders ADD COLUMN category TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS asks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  card_front TEXT NOT NULL DEFAULT '',
  card_back TEXT NOT NULL DEFAULT '',
  kept INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_asks_lesson ON asks(user_id, lesson_id, created_at);
