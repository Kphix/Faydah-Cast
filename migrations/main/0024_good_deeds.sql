-- Good deeds a member planned, in their own words. As private as their notes: the owner's pages never show them.
CREATE TABLE deeds (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  message TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  -- The Schedule type in shared/deeds.ts, as JSON.
  schedule TEXT NOT NULL,
  -- When to remind them, in minutes after midnight where they are. Empty means no reminder.
  minute INTEGER CHECK (minute BETWEEN 0 AND 1439),
  time_zone TEXT NOT NULL,
  -- The next reminder, or empty when none is left.
  next_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX deeds_user_idx ON deeds (user_id, created_at);
CREATE INDEX deeds_due_idx ON deeds (next_at) WHERE next_at IS NOT NULL;

-- The days each one was done, such as 2026-12-27, where they were.
CREATE TABLE deeds_done (
  deed_id TEXT NOT NULL REFERENCES deeds (id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  PRIMARY KEY (deed_id, day)
) WITHOUT ROWID;
