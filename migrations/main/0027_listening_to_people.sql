-- What people search for, added up. Nothing here says who searched, or on which day.
CREATE TABLE searches (
  -- Such as "2026-12". The words go within 90 days.
  month TEXT NOT NULL,
  language TEXT NOT NULL CHECK (language IN ('en', 'ar')),
  -- The words that matter, in order of the alphabet, so "masjid near me" and "a masjid nearby" count together.
  matters TEXT NOT NULL,
  -- The tool that was shown first, "episode" when only episodes were found, or empty for nothing.
  best TEXT NOT NULL,
  -- As the first person typed it, without emails, numbers or links.
  words TEXT NOT NULL,
  times INTEGER NOT NULL DEFAULT 0,
  opened INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (month, language, matters, best)
);
-- These stay after the words have gone.
CREATE TABLE search_totals (month TEXT PRIMARY KEY, times INTEGER NOT NULL DEFAULT 0, opened INTEGER NOT NULL DEFAULT 0, missed INTEGER NOT NULL DEFAULT 0);

-- What someone asked for when they couldn't find it. Sent without who asked.
CREATE TABLE tool_requests (id TEXT PRIMARY KEY, month TEXT NOT NULL, words TEXT NOT NULL);

-- A new name the owner gave a tool. Empty keeps the one in brand/daily.ts.
CREATE TABLE tool_names (tool TEXT PRIMARY KEY, english TEXT NOT NULL DEFAULT '', arabic TEXT NOT NULL DEFAULT '');

-- A question for listeners. votes holds one number for each choice, and nothing says who chose what.
CREATE TABLE polls (
  id TEXT PRIMARY KEY,
  question TEXT NOT NULL,
  choices TEXT NOT NULL,
  votes TEXT NOT NULL,
  audience TEXT NOT NULL CHECK (audience IN ('everyone', 'members', 'tag', 'segment')),
  target_id TEXT,
  ends_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

-- "You said, we did" is a piece of news that can carry a question's results and lead to a page of the app.
ALTER TABLE posts ADD COLUMN poll_id TEXT REFERENCES polls (id) ON DELETE SET NULL;
ALTER TABLE posts ADD COLUMN opens TEXT NOT NULL DEFAULT '';

-- The weekly message on the home page: which kind it was, and whether they answered or closed it. Never what they answered.
CREATE TABLE weekly_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('rating', 'question', 'thanks', 'news')),
  -- The question or the piece of news.
  about_id TEXT,
  sent_at INTEGER NOT NULL,
  -- The last time it was on their screen.
  seen_at INTEGER,
  outcome TEXT CHECK (outcome IN ('answered', 'closed')),
  answered_at INTEGER
);
CREATE INDEX weekly_messages_user_idx ON weekly_messages (user_id, id);

-- How many people gave each number of stars. No names.
CREATE TABLE ratings (month TEXT NOT NULL, stars INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5), people INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (month, stars));

-- The owner's own order and words for the weekly message. Empty words use the ones in brand/weekly.ts.
CREATE TABLE weekly_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  is_on INTEGER NOT NULL DEFAULT 1 CHECK (is_on IN (0, 1)),
  turn TEXT NOT NULL,
  rating TEXT NOT NULL DEFAULT '',
  thanks_title TEXT NOT NULL DEFAULT '',
  thanks_body TEXT NOT NULL DEFAULT '',
  voice_id TEXT REFERENCES voice_notes (id) ON DELETE SET NULL
);

ALTER TABLE profiles ADD COLUMN check_ins INTEGER NOT NULL DEFAULT 1 CHECK (check_ins IN (0, 1));
ALTER TABLE profiles ADD COLUMN keep_searches INTEGER NOT NULL DEFAULT 1 CHECK (keep_searches IN (0, 1));
-- When they agreed to have a good time picked from the hours they listen. Empty until they do.
ALTER TABLE profiles ADD COLUMN good_time_since INTEGER;
-- The hour of the day that was picked. Nothing else about their hours is kept.
ALTER TABLE profiles ADD COLUMN good_hour INTEGER CHECK (good_hour BETWEEN 0 AND 23);
-- The last time their phone was considered for the weekly message.
ALTER TABLE profiles ADD COLUMN weekly_checked_at INTEGER;

-- The owner can let a notification wait for each person's good time.
ALTER TABLE announcements ADD COLUMN at_good_time INTEGER NOT NULL DEFAULT 0 CHECK (at_good_time IN (0, 1));
