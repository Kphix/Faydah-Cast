-- What can be bought: one episode, a whole show, or a level of membership.
-- A price is never edited. A new amount is a new row, so people who already pay keep the price they joined at.
CREATE TABLE prices (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('episode', 'show', 'tier')),
  -- The episode, the show, or the id of a tier in brand.ts.
  target_id TEXT NOT NULL,
  period TEXT NOT NULL CHECK (period IN ('once', 'month', 'year')),
  -- In cents, or whatever the currency's smallest unit is.
  amount INTEGER NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL,
  trial_days INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  -- Set when it is replaced or withdrawn.
  ended_at INTEGER,
  CHECK ((kind = 'tier') = (period <> 'once'))
);
CREATE UNIQUE INDEX prices_current_idx ON prices (kind, target_id, period) WHERE ended_at IS NULL;

-- The connection to Stripe. testers are the emails that can buy while it is in test mode, where no real money moves.
CREATE TABLE stripe_setup (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  live INTEGER NOT NULL,
  webhook_id TEXT NOT NULL,
  webhook_secret TEXT NOT NULL,
  portal_id TEXT NOT NULL,
  testers TEXT NOT NULL DEFAULT '[]',
  connected_at INTEGER NOT NULL
);

-- Everything below is copied from Stripe, and only ever changed by asking Stripe again. Card details never come here.
CREATE TABLE payers (user_id TEXT PRIMARY KEY REFERENCES "user" ("id") ON DELETE CASCADE, customer_id TEXT NOT NULL UNIQUE);

-- Money that came in. A one-time sale has its checkout's id, and each membership payment has its invoice's id.
-- When someone deletes their account the sale stays for the books, without them.
CREATE TABLE sales (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES "user" ("id") ON DELETE SET NULL,
  price_id TEXT NOT NULL REFERENCES prices (id),
  -- What it was called when it was bought.
  title TEXT NOT NULL,
  amount INTEGER NOT NULL,
  refunded INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL,
  -- Only 'paid' opens anything. 'refunded' means all of it was given back.
  status TEXT NOT NULL CHECK (status IN ('paid', 'refunded', 'disputed')),
  payment_intent TEXT UNIQUE,
  paid_at INTEGER NOT NULL
);
CREATE INDEX sales_user_idx ON sales (user_id);
CREATE INDEX sales_paid_idx ON sales (paid_at);

CREATE TABLE subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES "user" ("id") ON DELETE SET NULL,
  price_id TEXT NOT NULL REFERENCES prices (id),
  -- Stripe's own word for it.
  status TEXT NOT NULL,
  trial_ends_at INTEGER,
  period_ends_at INTEGER,
  -- Set once it has been cancelled: when it stops.
  ends_at INTEGER,
  latest_invoice TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX subscriptions_user_idx ON subscriptions (user_id);

-- Memberships that open things now. While Stripe is still retrying a failed card ('past_due') they stay open.
-- One whose latest payment was refunded or disputed is shut until the next payment.
CREATE VIEW paid_tiers AS SELECT s.user_id, p.target_id AS tier, s.status = 'trialing' AS trial, s.id AS subscription_id
  FROM subscriptions s JOIN prices p ON p.id = s.price_id
  WHERE s.status IN ('trialing', 'active', 'past_due') AND NOT EXISTS (SELECT 1 FROM sales x WHERE x.id = s.latest_invoice AND x.status <> 'paid');

-- Episodes people bought. Buying a show opens episodes added to it later too.
CREATE VIEW bought_episodes AS
  SELECT s.user_id, p.target_id AS episode_id FROM sales s JOIN prices p ON p.id = s.price_id WHERE p.kind = 'episode' AND s.status = 'paid'
  UNION ALL
  SELECT s.user_id, e.id FROM sales s JOIN prices p ON p.id = s.price_id JOIN episodes e ON e.show_id = p.target_id WHERE p.kind = 'show' AND s.status = 'paid';

ALTER TABLE owner_alerts ADD COLUMN sales INTEGER NOT NULL DEFAULT 1;
ALTER TABLE owner_alerts ADD COLUMN sales_told_at INTEGER NOT NULL DEFAULT 0;
