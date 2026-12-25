-- A recording by the owner. It is kept only while a message, a group of people or the welcome uses it.
CREATE TABLE voice_notes (
  id TEXT PRIMARY KEY,
  bytes INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  -- Set when it was sent to chosen people, rather than used in a conversation or as the welcome.
  sent_at INTEGER
);

-- Who can play a recording that was sent to several people, or as a welcome.
CREATE TABLE voice_people (
  voice_id TEXT NOT NULL REFERENCES voice_notes (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  sent_at INTEGER NOT NULL,
  seen_at INTEGER,
  heard_at INTEGER,
  PRIMARY KEY (voice_id, user_id)
);
CREATE INDEX voice_people_user_idx ON voice_people (user_id, sent_at);

-- The recording each new listener gets when they finish signing up.
CREATE TABLE welcome (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  voice_id TEXT NOT NULL REFERENCES voice_notes (id) ON DELETE CASCADE,
  is_on INTEGER NOT NULL
);

-- A message is words, a recording, or both.
ALTER TABLE messages ADD COLUMN voice_id TEXT REFERENCES voice_notes (id);
CREATE INDEX messages_voice_idx ON messages (voice_id);
