-- One conversation per listener, between them and the owner. Nobody else can read it.
CREATE TABLE conversations (
  user_id TEXT PRIMARY KEY REFERENCES "user" ("id") ON DELETE CASCADE,
  -- Set while the owner has something to answer: when the oldest unanswered message arrived.
  waiting_since INTEGER,
  -- 1 while the listener has a reply they haven't opened.
  unread INTEGER NOT NULL DEFAULT 0,
  blocked_at INTEGER,
  updated_at INTEGER NOT NULL
);
CREATE INDEX conversations_waiting_idx ON conversations (waiting_since);

CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES conversations (user_id) ON DELETE CASCADE,
  from_owner INTEGER NOT NULL,
  message TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX messages_user_idx ON messages (user_id, id);

-- What each owner wants to be told about, and how far they have been told.
CREATE TABLE owner_alerts (
  user_id TEXT PRIMARY KEY REFERENCES "user" ("id") ON DELETE CASCADE,
  signups INTEGER NOT NULL DEFAULT 1,
  questions INTEGER NOT NULL DEFAULT 1,
  signups_seen_at INTEGER NOT NULL,
  signups_told_at INTEGER NOT NULL,
  questions_told_at INTEGER NOT NULL
);
CREATE INDEX profiles_created_idx ON profiles (created_at);
