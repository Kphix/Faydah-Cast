-- Adhan alerts at prayer times. Turning them off deletes the row, and the place with it.
CREATE TABLE prayer_alerts (
  user_id TEXT PRIMARY KEY REFERENCES "user" ("id") ON DELETE CASCADE,
  -- The Alerts type in shared/prayer.ts, as JSON.
  settings TEXT NOT NULL,
  -- The next one to send. Where the sun doesn't rise and set for now, only when to look again.
  next_prayer TEXT,
  next_at INTEGER NOT NULL
);
CREATE INDEX prayer_alerts_due_idx ON prayer_alerts (next_at);
