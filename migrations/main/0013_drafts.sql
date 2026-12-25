-- One or two sentences that people see when an episode is shared, and above its description.
ALTER TABLE episodes ADD COLUMN summary TEXT NOT NULL DEFAULT '';

-- The title, summary and post drafted from an episode's words. Listeners see none of it until the owner uses it on the episode.
CREATE TABLE drafts (
  episode_id TEXT PRIMARY KEY REFERENCES episodes (id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('queued', 'writing', 'done', 'failed')),
  problem TEXT,
  -- What was said, kept only until the draft is written.
  words TEXT,
  title TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  -- [{ "tag": "dhikr", "views": 1200, "chosen": true }]
  hashtags TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX drafts_busy_idx ON drafts (status, updated_at);
