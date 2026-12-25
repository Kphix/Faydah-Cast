ALTER TABLE profiles ADD COLUMN display_name TEXT;
-- Every reflection ever added, so deleting one does not give a free one back.
ALTER TABLE profiles ADD COLUMN reflections_written INTEGER NOT NULL DEFAULT 0;

CREATE TABLE favourite_episodes (
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  episode_id TEXT NOT NULL REFERENCES episodes (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, episode_id)
);
CREATE INDEX favourite_episodes_episode_idx ON favourite_episodes (episode_id);

-- One reminder per listener and episode. sent_at is set just before sending, so two runs can't both send it.
CREATE TABLE reminders (
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  episode_id TEXT NOT NULL REFERENCES episodes (id) ON DELETE CASCADE,
  remind_at INTEGER NOT NULL,
  sent_at INTEGER,
  PRIMARY KEY (user_id, episode_id)
);
CREATE INDEX reminders_due_idx ON reminders (sent_at, remind_at);

-- A phone or browser that agreed to notifications. The endpoint is the address its maker gave us, and only
-- that phone can read what is locked with p256dh and auth. The time zone is so nobody is woken at night.
CREATE TABLE push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  time_zone TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);
CREATE INDEX push_subscriptions_user_idx ON push_subscriptions (user_id);

-- Apple asks for each signed pass to be reused for at least an hour.
CREATE TABLE push_passes (
  audience TEXT PRIMARY KEY,
  pass TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  message TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  handled_at INTEGER
);
CREATE INDEX feedback_time_idx ON feedback (created_at);
CREATE INDEX feedback_user_idx ON feedback (user_id, created_at);

-- The owner names the topics. Episodes carry them, and listeners pick the ones they like.
CREATE TABLE topics (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  created_at INTEGER NOT NULL
);
CREATE TABLE episode_topics (
  episode_id TEXT NOT NULL REFERENCES episodes (id) ON DELETE CASCADE,
  topic_id TEXT NOT NULL REFERENCES topics (id) ON DELETE CASCADE,
  PRIMARY KEY (episode_id, topic_id)
);
CREATE INDEX episode_topics_topic_idx ON episode_topics (topic_id);
CREATE TABLE listener_topics (
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  topic_id TEXT NOT NULL REFERENCES topics (id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, topic_id)
);

-- Private to the listener. Nothing for the owner may ever select the message column.
CREATE TABLE reflections (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  episode_id TEXT NOT NULL REFERENCES episodes (id) ON DELETE CASCADE,
  position_ms INTEGER NOT NULL,
  message TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX reflections_user_idx ON reflections (user_id, created_at);
CREATE INDEX reflections_episode_idx ON reflections (episode_id, position_ms);

-- Each time a free listener was invited to upgrade, and what they did.
CREATE TABLE upgrade_invites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  kind TEXT NOT NULL,
  shown_at INTEGER NOT NULL,
  outcome TEXT CHECK (outcome IN ('closed', 'accepted')),
  answered_at INTEGER
);
CREATE INDEX upgrade_invites_user_idx ON upgrade_invites (user_id, shown_at);
CREATE INDEX upgrade_invites_time_idx ON upgrade_invites (shown_at);
