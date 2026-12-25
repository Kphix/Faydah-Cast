-- Access the owner gives privately, without payment. Held by email so it can be given before someone joins.
-- Payments must keep their own table: nothing Stripe sends may change or remove what is here.
CREATE TABLE given_access (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  tier TEXT NOT NULL,
  -- NULL means until it is removed.
  expires_at INTEGER,
  created_at INTEGER NOT NULL
);
