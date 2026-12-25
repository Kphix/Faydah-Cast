-- How many extra times the audio went round in one sitting. The sitting still counts as one play.
ALTER TABLE play_events ADD COLUMN repeats INTEGER NOT NULL DEFAULT 0;
ALTER TABLE episode_daily_stats ADD COLUMN repeats INTEGER NOT NULL DEFAULT 0;
