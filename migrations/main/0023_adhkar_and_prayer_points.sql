-- What a listener wants to ask for in their du'a, in their own words. The owner's pages never show them.
CREATE TABLE prayer_points (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  message TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX prayer_points_user_idx ON prayer_points (user_id, created_at);

-- Reminders a listener set on one of their own adhkar or prayer points.
CREATE TABLE own_reminders (
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('dhikr', 'point')),
  -- For a dhikr this is the id on their device. The dhikr itself is never sent here.
  item_id TEXT NOT NULL,
  -- What to call a dhikr in its notification. Empty for a prayer point, which a notification never shows.
  name TEXT NOT NULL,
  -- Minutes after midnight where they are, on these days of the week. Sunday is 0.
  minute INTEGER NOT NULL CHECK (minute BETWEEN 0 AND 1439),
  days TEXT NOT NULL,
  time_zone TEXT NOT NULL,
  next_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, kind, item_id)
);
CREATE INDEX own_reminders_due_idx ON own_reminders (next_at);
