-- Listening data lives in its own database, so user and episode ids are not foreign keys here.
CREATE TABLE play_events (
  listen_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  episode_id TEXT NOT NULL,
  access TEXT NOT NULL CHECK (access IN ('free', 'trial', 'subscriber', 'purchased', 'gift')),
  started_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  start_ms INTEGER NOT NULL,
  end_ms INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL,
  seconds_listened INTEGER NOT NULL,
  reached_end INTEGER NOT NULL DEFAULT 0,
  is_replay INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX play_events_time_idx ON play_events (started_at);
CREATE INDEX play_events_user_idx ON play_events (user_id, episode_id);

CREATE TABLE playback_progress (
  user_id TEXT NOT NULL,
  episode_id TEXT NOT NULL,
  position_ms INTEGER NOT NULL,
  finished INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, episode_id)
);
CREATE INDEX playback_progress_recent_idx ON playback_progress (user_id, updated_at);

-- Filled by the nightly job. Holds no listener ids.
CREATE TABLE episode_daily_stats (
  episode_id TEXT NOT NULL,
  day TEXT NOT NULL,
  access TEXT NOT NULL,
  listeners INTEGER NOT NULL,
  plays INTEGER NOT NULL,
  seconds INTEGER NOT NULL,
  replays INTEGER NOT NULL,
  stops TEXT NOT NULL,
  PRIMARY KEY (episode_id, day, access)
);
CREATE INDEX episode_daily_stats_day_idx ON episode_daily_stats (day);

-- Whole-life totals: one listener counts once per episode, however many sittings they took.
CREATE TABLE episode_totals (
  episode_id TEXT PRIMARY KEY,
  listeners INTEGER NOT NULL,
  finishers INTEGER NOT NULL
);

CREATE TABLE listener_stats (
  user_id TEXT PRIMARY KEY,
  last_active_at INTEGER NOT NULL,
  episodes_finished INTEGER NOT NULL,
  free_seconds INTEGER NOT NULL,
  paid_seconds INTEGER NOT NULL
);
