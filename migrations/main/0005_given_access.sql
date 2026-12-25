-- Named sets of episodes the owner can open for people in one go. Episodes added later are opened too.
CREATE TABLE episode_groups (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, created_at INTEGER NOT NULL);
CREATE TABLE group_episodes (
  group_id TEXT NOT NULL REFERENCES episode_groups (id) ON DELETE CASCADE,
  episode_id TEXT NOT NULL REFERENCES episodes (id) ON DELETE CASCADE,
  PRIMARY KEY (group_id, episode_id)
);

-- Access the owner gives privately, without payment. Held by email so it can be given before someone joins.
-- Payments must keep their own table: nothing Stripe sends may change or remove what is here.
CREATE TABLE grants (
  id TEXT PRIMARY KEY,
  -- A whole level, or NULL when only the episodes below are opened.
  tier TEXT,
  -- NULL means until it is removed.
  expires_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE TABLE grant_people (
  grant_id TEXT NOT NULL REFERENCES grants (id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  PRIMARY KEY (grant_id, email)
);
CREATE INDEX grant_people_email_idx ON grant_people (email);
CREATE TABLE grant_opens (
  grant_id TEXT NOT NULL REFERENCES grants (id) ON DELETE CASCADE,
  group_id TEXT REFERENCES episode_groups (id) ON DELETE CASCADE,
  episode_id TEXT REFERENCES episodes (id) ON DELETE CASCADE,
  CHECK ((group_id IS NULL) <> (episode_id IS NULL))
);
CREATE INDEX grant_opens_idx ON grant_opens (grant_id);

/* Everyone who was given a whole level. */
CREATE VIEW given_access AS SELECT p.email, g.tier, g.expires_at FROM grant_people p JOIN grants g ON g.id = p.grant_id WHERE g.tier IS NOT NULL;

-- Labels the owner puts on people. Only the owner ever sees them. A tag can open episodes for whoever has it.
CREATE TABLE tags (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, expires_at INTEGER, created_at INTEGER NOT NULL);
CREATE TABLE user_tags (
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  tag_id TEXT NOT NULL REFERENCES tags (id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, tag_id)
);
CREATE INDEX user_tags_tag_idx ON user_tags (tag_id);
CREATE TABLE tag_opens (
  tag_id TEXT NOT NULL REFERENCES tags (id) ON DELETE CASCADE,
  group_id TEXT REFERENCES episode_groups (id) ON DELETE CASCADE,
  episode_id TEXT REFERENCES episodes (id) ON DELETE CASCADE,
  CHECK ((group_id IS NULL) <> (episode_id IS NULL))
);
CREATE INDEX tag_opens_idx ON tag_opens (tag_id);

-- A saved filter. Who is in it is worked out each time, so it never opens episodes by itself.
CREATE TABLE segments (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, filter TEXT NOT NULL, created_at INTEGER NOT NULL);
