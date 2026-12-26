-- When a free episode becomes one for members. Empty for an episode that stays as it is.
ALTER TABLE episodes ADD COLUMN paid_from INTEGER;

-- Which moods an episode suits, chosen by the owner. The ids are in brand/moods.ts. What a listener taps is never stored.
CREATE TABLE episode_moods (
  mood TEXT NOT NULL,
  episode_id TEXT NOT NULL REFERENCES episodes (id) ON DELETE CASCADE,
  PRIMARY KEY (mood, episode_id)
) WITHOUT ROWID;
CREATE INDEX episode_moods_episode_idx ON episode_moods (episode_id);

-- How a listener arranged their home page, as JSON. Empty for the usual order.
ALTER TABLE profiles ADD COLUMN home_layout TEXT;
