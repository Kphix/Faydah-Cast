-- The parts of a recording, by name. They belong to the audio file, like the transcript, because new audio has new timings.
-- draft is what the owner is correcting and live is what listeners see. Both look like [{ "start": 90000, "title": "Why patience matters" }].
CREATE TABLE chapters (
  audio_file_id TEXT PRIMARY KEY REFERENCES audio_files (id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('queued', 'writing', 'done', 'failed')),
  problem TEXT,
  -- What was said, as [[start, "words"], …]. Kept only until the chapters are written.
  words TEXT,
  draft TEXT,
  live TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX chapters_busy_idx ON chapters (status, updated_at);
