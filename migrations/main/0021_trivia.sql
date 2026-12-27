-- Trivia. A question is only asked once the owner has approved it.
CREATE TABLE trivia_questions (
  id TEXT PRIMARY KEY,
  -- An id from the topics in brand/trivia.ts.
  topic TEXT NOT NULL,
  -- The TriviaWords type in shared/types.ts, as JSON. The right answer is always the first.
  english TEXT NOT NULL,
  arabic TEXT,
  -- Which starter question it came from, so adding them again doesn't repeat any.
  starter TEXT UNIQUE,
  approved INTEGER NOT NULL DEFAULT 0 CHECK (approved IN (0, 1)),
  created_at INTEGER NOT NULL
);
CREATE INDEX trivia_questions_topic_idx ON trivia_questions (approved, topic);

CREATE TABLE trivia_games (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('solo', 'friends', 'families')),
  topic TEXT,
  -- What people type to join. Playing alone has none.
  code TEXT UNIQUE,
  -- The questions as they were when it began, with the order each shows its answers in. Changing a question later doesn't change this.
  questions TEXT NOT NULL,
  -- Seconds for each question, or 0 for no limit.
  seconds INTEGER NOT NULL DEFAULT 0,
  family_a TEXT,
  family_b TEXT,
  created_by TEXT REFERENCES "user" ("id") ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  ends_at INTEGER
);
CREATE INDEX trivia_games_host_idx ON trivia_games (created_by, ends_at);
CREATE INDEX trivia_games_created_idx ON trivia_games (created_at);

CREATE TABLE trivia_players (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES trivia_games (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  name TEXT NOT NULL,
  -- Which family: 'a' or 'b'.
  side TEXT CHECK (side IN ('a', 'b')),
  -- Taken out by whoever started it. The row stays, so the code doesn't let them back in.
  removed INTEGER NOT NULL DEFAULT 0 CHECK (removed IN (0, 1)),
  -- This game used up one of their free ones.
  is_free INTEGER NOT NULL DEFAULT 0 CHECK (is_free IN (0, 1)),
  answered INTEGER NOT NULL DEFAULT 0,
  correct INTEGER NOT NULL DEFAULT 0,
  -- When they were shown the question they are on.
  asked_at INTEGER,
  joined_at INTEGER NOT NULL,
  UNIQUE (game_id, user_id)
);
CREATE INDEX trivia_players_user_idx ON trivia_players (user_id);

CREATE TABLE trivia_answers (
  player_id TEXT NOT NULL REFERENCES trivia_players (id) ON DELETE CASCADE,
  -- Counting from 0.
  number INTEGER NOT NULL,
  user_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  -- Which one they picked, as it was shown. Nothing means the time ran out.
  picked INTEGER,
  is_right INTEGER NOT NULL CHECK (is_right IN (0, 1)),
  answered_at INTEGER NOT NULL,
  PRIMARY KEY (player_id, number)
) WITHOUT ROWID;
CREATE INDEX trivia_answers_seen_idx ON trivia_answers (user_id, question_id, answered_at);
CREATE INDEX trivia_answers_week_idx ON trivia_answers (answered_at, user_id, question_id) WHERE is_right = 1;

-- How many challenges they have played without being a member. It stays when old games are cleared.
ALTER TABLE profiles ADD COLUMN trivia_free_used INTEGER NOT NULL DEFAULT 0;

-- The name someone chose to show on the community board. No row means they aren't on it.
CREATE TABLE trivia_board (
  user_id TEXT PRIMARY KEY REFERENCES "user" ("id") ON DELETE CASCADE,
  name TEXT NOT NULL,
  -- Taken off by the owner.
  hidden INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1))
);
