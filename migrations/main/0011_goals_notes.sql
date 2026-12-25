-- Goals the listener set themselves, in their own words, and how many they have reached. The owner's pages never show them.
ALTER TABLE profiles ADD COLUMN goals_reached INTEGER NOT NULL DEFAULT 0;
CREATE TABLE goals (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  message TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX goals_user_idx ON goals (user_id, created_at);

-- A listener's own notes. As private as reflections.
CREATE TABLE own_notes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  message TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX own_notes_user_idx ON own_notes (user_id, created_at);

-- What a listener writes to themselves, under a note of their own or something the owner shared. Just as private.
CREATE TABLE own_comments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  note_id TEXT REFERENCES own_notes (id) ON DELETE CASCADE,
  post_id TEXT REFERENCES posts (id) ON DELETE CASCADE,
  message TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  CHECK ((note_id IS NULL) <> (post_id IS NULL))
);
CREATE INDEX own_comments_user_idx ON own_comments (user_id, created_at);
CREATE INDEX own_comments_note_idx ON own_comments (note_id);
CREATE INDEX own_comments_post_idx ON own_comments (post_id);

-- 1 when the person who asked is happy for the owner to answer it for everyone, without their name.
ALTER TABLE messages ADD COLUMN may_share INTEGER NOT NULL DEFAULT 0 CHECK (may_share IN (0, 1));
