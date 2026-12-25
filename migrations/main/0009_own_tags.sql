-- A listener's private labels on an episode or on one of their reflections. They never open anything, and
-- nothing the owner sees reads them. The owner's labels on people are kept separately, in "tags".
CREATE TABLE own_tags (
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  name TEXT NOT NULL,
  episode_id TEXT REFERENCES episodes (id) ON DELETE CASCADE,
  reflection_id TEXT REFERENCES reflections (id) ON DELETE CASCADE,
  CHECK ((episode_id IS NULL) <> (reflection_id IS NULL))
);
CREATE INDEX own_tags_user_idx ON own_tags (user_id, name);
CREATE INDEX own_tags_episode_idx ON own_tags (episode_id);
CREATE INDEX own_tags_reflection_idx ON own_tags (reflection_id);
