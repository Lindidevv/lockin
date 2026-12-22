-- Other ways to ask a card, and pictures from the videos in combined lessons.

-- Empty means nobody has written them yet. '{}' means it was tried and nothing fitted.
ALTER TABLE cards ADD COLUMN variants_json TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS video_frames (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  video_id TEXT NOT NULL,
  second INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'wanted',
  jpeg_base64 TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, video_id, second)
);
CREATE INDEX IF NOT EXISTS idx_video_frames_wanted ON video_frames(user_id, status);

-- The learned note a card was made from, so that note counts as tested.
ALTER TABLE cards ADD COLUMN note_id TEXT;
CREATE INDEX IF NOT EXISTS idx_cards_note ON cards(user_id, note_id);

-- Videos watched before this update kept 1:24 as 124 seconds. This table only saves
-- watching the same video twice, so it starts again. Notes and cards are not touched.
DELETE FROM video_cache;
