-- How often each children's story was started, by UTC day. It never says who played it.
CREATE TABLE story_plays (
  day TEXT NOT NULL,
  episode_id TEXT NOT NULL,
  plays INTEGER NOT NULL,
  PRIMARY KEY (episode_id, day)
) WITHOUT ROWID;
