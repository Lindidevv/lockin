-- Links between notes, where a note came from, and saved lessons and games.

ALTER TABLE notes ADD COLUMN links_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE notes ADD COLUMN origin TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS lessons (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  question TEXT NOT NULL,
  body_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lessons_user ON lessons(user_id, created_at);
