-- The words of a recording. They belong to the audio file and not the episode, because new audio has new timings.
-- The words themselves are kept in storage: draft_key is what the owner is correcting, live_key is what listeners see.
CREATE TABLE transcripts (
  audio_file_id TEXT PRIMARY KEY REFERENCES audio_files (id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('queued', 'sending', 'working', 'done', 'failed')),
  -- Soniox's name for the job, and the secret part of the one address it may fetch the audio from.
  job_id TEXT,
  fetch_key TEXT UNIQUE,
  problem TEXT,
  draft_key TEXT,
  live_key TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX transcripts_busy_idx ON transcripts (status, updated_at);
