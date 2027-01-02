-- Classes the owner gives live. Only one can be on at a time. The sound itself is never kept.
CREATE TABLE live_classes (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('live', 'ended')),
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  -- The most people listening at one moment.
  most_listening INTEGER NOT NULL DEFAULT 0,
  -- Where the AI is with sorting the messages, or null before it is first asked.
  sorting TEXT CHECK (sorting IN ('working', 'done', 'failed')),
  sorting_problem TEXT,
  sorting_at INTEGER
);
CREATE UNIQUE INDEX live_classes_one_idx ON live_classes (status) WHERE status = 'live';

-- Messages about the same thing, put together by the AI. A heading is there only when there are several.
CREATE TABLE live_groups (
  id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL REFERENCES live_classes (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('question', 'comment', 'greeting')),
  heading TEXT,
  position INTEGER NOT NULL
);
CREATE INDEX live_groups_class_idx ON live_groups (class_id, position);

-- What listeners type during a class. Only the owner and the person who wrote it can read it.
CREATE TABLE live_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  class_id TEXT NOT NULL REFERENCES live_classes (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  message TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  answered_at INTEGER,
  hidden_at INTEGER,
  -- Empty until it is sorted.
  group_id TEXT REFERENCES live_groups (id) ON DELETE SET NULL
);
CREATE INDEX live_messages_class_idx ON live_messages (class_id, id);
CREATE INDEX live_messages_user_idx ON live_messages (user_id);
CREATE INDEX live_messages_group_idx ON live_messages (group_id);

-- Set on a notification that says a class has started. It goes only to people who can join, and never late.
ALTER TABLE announcements ADD COLUMN live_id TEXT REFERENCES live_classes (id) ON DELETE SET NULL;
