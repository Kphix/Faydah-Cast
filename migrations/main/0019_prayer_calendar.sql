-- Prayer in a listener's work calendar. The plan holds which prayers, their usual times, and the place to within about 10 km.
CREATE TABLE prayer_plans (
  user_id TEXT PRIMARY KEY REFERENCES "user" ("id") ON DELETE CASCADE,
  -- The Plan type in shared/prayer.ts, as JSON.
  plan TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- One day's own time for one prayer. No start means that day is left out.
CREATE TABLE prayer_changes (
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  -- Such as 2026-12-25, in the plan's time zone.
  day TEXT NOT NULL,
  slot TEXT NOT NULL,
  starts_at INTEGER,
  length INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, day, slot)
) WITHOUT ROWID;

-- The calendar someone connected. token is encrypted, and is never sent to the app.
CREATE TABLE calendar_links (
  user_id TEXT PRIMARY KEY REFERENCES "user" ("id") ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('google', 'microsoft')),
  account TEXT NOT NULL,
  token TEXT NOT NULL,
  connected_at INTEGER NOT NULL,
  synced_at INTEGER,
  due_at INTEGER NOT NULL,
  -- Held while a sync runs, so two can't write to the same calendar at once.
  busy_until INTEGER NOT NULL DEFAULT 0,
  -- 'reconnect' waits for them to sign in again. 'later' is tried again by itself.
  problem TEXT CHECK (problem IN ('reconnect', 'later'))
);
CREATE INDEX calendar_links_due_idx ON calendar_links (due_at);

-- What was last written to that calendar. A difference there means they moved or deleted it themselves.
CREATE TABLE calendar_blocks (
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  day TEXT NOT NULL,
  slot TEXT NOT NULL,
  event_id TEXT NOT NULL,
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  title TEXT NOT NULL,
  note TEXT NOT NULL,
  PRIMARY KEY (user_id, day, slot)
) WITHOUT ROWID;
