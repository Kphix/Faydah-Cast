-- Points, stars and shields in trivia. What earns them is `rewards` in brand/trivia.ts.
-- They are kept apart from the rounds, which are cleared after 90 days.
CREATE TABLE trivia_progress (
  user_id TEXT PRIMARY KEY REFERENCES "user" ("id") ON DELETE CASCADE,
  points INTEGER NOT NULL DEFAULT 0,
  stars INTEGER NOT NULL DEFAULT 0
);

-- Each question someone has got right at least once. A topic's shield comes from how many there are.
CREATE TABLE trivia_learned (
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  question_id TEXT NOT NULL,
  -- The question's topic when they got it right.
  topic TEXT NOT NULL,
  PRIMARY KEY (user_id, question_id)
) WITHOUT ROWID;

-- Points earned in this game, and how many they have got right in a row in it.
ALTER TABLE trivia_players ADD COLUMN points INTEGER NOT NULL DEFAULT 0;
ALTER TABLE trivia_players ADD COLUMN run INTEGER NOT NULL DEFAULT 0;
