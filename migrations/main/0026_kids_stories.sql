-- Stories for children. child_ages is the id of an age group in brand/brand.ts, and an episode that has one shows in Kids stories and nowhere else.
-- child_questions holds up to two questions to talk about afterwards, as a JSON list.
ALTER TABLE episodes ADD COLUMN child_ages TEXT;
ALTER TABLE episodes ADD COLUMN child_questions TEXT NOT NULL DEFAULT '[]';

-- The code a parent types to leave Kids stories, scrambled with the app's secret. wrong counts the tries since the last right one.
CREATE TABLE kids_codes (
  user_id TEXT PRIMARY KEY REFERENCES "user" ("id") ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  wrong INTEGER NOT NULL DEFAULT 0,
  wrong_at INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;
