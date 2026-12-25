-- Tables owned by the sign-in library (Better Auth). Names and columns must match its schema.
CREATE TABLE "user" ("id" text NOT NULL PRIMARY KEY, "name" text NOT NULL, "email" text NOT NULL UNIQUE, "emailVerified" integer NOT NULL, "image" text, "createdAt" date NOT NULL, "updatedAt" date NOT NULL);
CREATE TABLE "session" ("id" text NOT NULL PRIMARY KEY, "expiresAt" date NOT NULL, "token" text NOT NULL UNIQUE, "createdAt" date NOT NULL, "updatedAt" date NOT NULL, "ipAddress" text, "userAgent" text, "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE);
CREATE TABLE "account" ("id" text NOT NULL PRIMARY KEY, "accountId" text NOT NULL, "providerId" text NOT NULL, "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE, "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" date, "refreshTokenExpiresAt" date, "scope" text, "password" text, "createdAt" date NOT NULL, "updatedAt" date NOT NULL);
CREATE TABLE "verification" ("id" text NOT NULL PRIMARY KEY, "identifier" text NOT NULL, "value" text NOT NULL, "expiresAt" date NOT NULL, "createdAt" date NOT NULL, "updatedAt" date NOT NULL);
CREATE TABLE "rateLimit" ("id" text NOT NULL PRIMARY KEY, "key" text NOT NULL UNIQUE, "count" integer NOT NULL, "lastRequest" bigint NOT NULL);
CREATE INDEX "session_userId_idx" ON "session" ("userId");
CREATE INDEX "account_userId_idx" ON "account" ("userId");
CREATE INDEX "verification_identifier_idx" ON "verification" ("identifier");

-- Our own tables. Every time is a whole number of milliseconds since 1970 (UTC).
CREATE TABLE shows (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  cover_key TEXT,
  published INTEGER NOT NULL DEFAULT 0 CHECK (published IN (0, 1)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE episodes (
  id TEXT PRIMARY KEY,
  show_id TEXT NOT NULL REFERENCES shows (id),
  title TEXT NOT NULL,
  number INTEGER,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  publish_at INTEGER,
  is_free INTEGER NOT NULL DEFAULT 1 CHECK (is_free IN (0, 1)),
  audio_file_id TEXT,
  -- Its own picture. Without one it shows the show's cover.
  picture_key TEXT,
  -- The title and description as search reads them. Saved with the episode, by fold() in shared/fold.ts.
  search_text TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX episodes_show_idx ON episodes (show_id, status, publish_at);
CREATE INDEX episodes_latest_idx ON episodes (status, publish_at);

CREATE TABLE audio_files (
  id TEXT PRIMARY KEY,
  episode_id TEXT NOT NULL REFERENCES episodes (id),
  storage_key TEXT NOT NULL UNIQUE,
  upload_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('uploading', 'ready')),
  content_type TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX audio_files_episode_idx ON audio_files (episode_id);
CREATE INDEX audio_files_uploading_idx ON audio_files (status, created_at);

CREATE TABLE profiles (
  user_id TEXT PRIMARY KEY REFERENCES "user" ("id") ON DELETE CASCADE,
  signup_source TEXT,
  notice_version TEXT NOT NULL,
  notice_accepted_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

-- Append-only: the latest row for a purpose is the listener's current choice.
CREATE TABLE marketing_consents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('email', 'targeting', 'episodes', 'news', 'offers')),
  given INTEGER NOT NULL CHECK (given IN (0, 1)),
  wording TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX marketing_consents_user_idx ON marketing_consents (user_id, purpose, id);

CREATE TABLE saved_episodes (
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  episode_id TEXT NOT NULL REFERENCES episodes (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, episode_id)
);

CREATE TABLE admin_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_email TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- Limits how many sign-in codes one person or one address can ask for. Cleared daily.
CREATE TABLE code_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email_hash TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX code_requests_email_idx ON code_requests (email_hash, created_at);
CREATE INDEX code_requests_ip_idx ON code_requests (ip_hash, created_at);
CREATE INDEX code_requests_time_idx ON code_requests (created_at);
