-- What the owner shares besides episodes. "news" only shows in What's new. Notes, answers and PDFs also stay in the Library.
CREATE TABLE posts (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('news', 'note', 'answer', 'pdf')),
  title TEXT NOT NULL,
  -- The words of a note, the answer to the question in the title, or a few lines about a PDF.
  body TEXT NOT NULL DEFAULT '',
  is_free INTEGER NOT NULL DEFAULT 1 CHECK (is_free IN (0, 1)),
  file_key TEXT,
  file_bytes INTEGER,
  cover_key TEXT,
  -- Empty while it is a draft.
  published_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX posts_published_idx ON posts (published_at);

ALTER TABLE announcements ADD COLUMN post_id TEXT REFERENCES posts (id) ON DELETE SET NULL;
-- Books read aloud. They get their own part of the Library, with chapters in order.
ALTER TABLE shows ADD COLUMN is_audiobook INTEGER NOT NULL DEFAULT 0 CHECK (is_audiobook IN (0, 1));

ALTER TABLE profiles ADD COLUMN updates_seen_at INTEGER;
-- When they last opened the app, to within an hour, and whether they've been reminded since.
ALTER TABLE profiles ADD COLUMN last_seen_at INTEGER;
ALTER TABLE profiles ADD COLUMN away_told_at INTEGER;
ALTER TABLE profiles ADD COLUMN muted INTEGER NOT NULL DEFAULT 0 CHECK (muted IN (0, 1));
CREATE INDEX profiles_away_idx ON profiles (last_seen_at) WHERE away_told_at IS NULL;

-- Every notification is sent by way of this list, so muting stops all of them at once.
CREATE VIEW ringing_phones AS
  SELECT s.* FROM push_subscriptions s JOIN profiles f ON f.user_id = s.user_id WHERE f.muted = 0;

-- Reminders a listener switched on, such as morning adhkar. The kinds are in brand/daily.ts.
CREATE TABLE daily_reminders (
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  kind TEXT NOT NULL,
  -- Minutes after midnight where they are.
  minute INTEGER NOT NULL CHECK (minute BETWEEN 0 AND 1439),
  time_zone TEXT NOT NULL,
  next_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, kind)
);
CREATE INDEX daily_reminders_due_idx ON daily_reminders (next_at);
