-- When someone chose to cancel, copied from Stripe. Empty again if they change their mind.
ALTER TABLE subscriptions ADD COLUMN cancelled_at INTEGER;
-- The one invitation to come back: when it went to their phone, and when they answered it in the app.
ALTER TABLE subscriptions ADD COLUMN come_back_told_at INTEGER;
ALTER TABLE subscriptions ADD COLUMN come_back_answered_at INTEGER;

-- What people say as they cancel, or as they think about it and stay.
-- When someone deletes their account the reason stays to be counted, without them or their words.
CREATE TABLE leaving_reasons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT REFERENCES "user" ("id") ON DELETE SET NULL,
  subscription_id TEXT NOT NULL REFERENCES subscriptions (id) ON DELETE CASCADE,
  -- An id from brand/leaving.ts, or empty when they didn't say.
  reason TEXT NOT NULL,
  note TEXT NOT NULL,
  -- 1 when they cancelled, 0 when they stayed.
  cancelled INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX leaving_reasons_time_idx ON leaving_reasons (created_at);
CREATE INDEX leaving_reasons_user_idx ON leaving_reasons (user_id);
