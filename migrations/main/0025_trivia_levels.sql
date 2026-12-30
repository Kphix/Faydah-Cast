-- Every trivia question has a level, and a game keeps the level it was started at. The names are in brand/trivia.ts.
ALTER TABLE trivia_questions ADD COLUMN level TEXT NOT NULL DEFAULT 'easy';
ALTER TABLE trivia_games ADD COLUMN level TEXT;

-- The starter questions that were already added get the level they have in brand/triviaQuestions.ts.
UPDATE trivia_questions SET level = 'medium' WHERE starter IN ('quran-no-bismillah', 'quran-letter', 'quran-third', 'prophets-dawud', 'prophets-birds', 'prophets-harun', 'prophets-salih', 'seerah-badr', 'seerah-fifty', 'companions-trustworthy', 'companions-footsteps', 'companions-collect', 'worship-rayyan', 'worship-tayammum');
UPDATE trivia_questions SET level = 'hard' WHERE starter IN ('companions-disciple', 'companions-named', 'companions-throne', 'companions-wept', 'companions-understanding', 'worship-zakat');
