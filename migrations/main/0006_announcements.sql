-- A notification the owner wrote. "sending" covers sent too: what is left to send is counted from the deliveries.
CREATE TABLE announcements (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('episodes', 'news', 'offers')),
  audience TEXT NOT NULL CHECK (audience IN ('everyone', 'free', 'members', 'topic', 'tag', 'segment', 'voice')),
  -- The topic, tag or segment, or for 'voice' the recording its people were sent. If it has been deleted, the notification reaches nobody.
  target_id TEXT,
  episode_id TEXT REFERENCES episodes (id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  send_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'sending', 'cancelled')),
  created_at INTEGER NOT NULL
);
CREATE INDEX announcements_due_idx ON announcements (status, send_at);

-- One row per phone. The id is random and travels with the notification, so opening it can be counted.
CREATE TABLE announcement_deliveries (
  id TEXT PRIMARY KEY,
  announcement_id TEXT NOT NULL REFERENCES announcements (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  due_at INTEGER NOT NULL,
  -- Set just before sending, so two runs can't both send it.
  claimed_at INTEGER,
  attempts INTEGER NOT NULL DEFAULT 0,
  sent_at INTEGER,
  opened_at INTEGER,
  UNIQUE (announcement_id, endpoint)
);
CREATE INDEX announcement_deliveries_due_idx ON announcement_deliveries (claimed_at, due_at);
CREATE INDEX announcement_deliveries_user_idx ON announcement_deliveries (user_id);
