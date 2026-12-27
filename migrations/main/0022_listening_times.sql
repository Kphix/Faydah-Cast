-- A reminder can also come round again. days holds the weekdays it comes on, from Sunday as 0, such as "12345".
-- It is empty for one that comes once. For the others remind_at is always the next time, and sent_at stays empty.
ALTER TABLE reminders ADD COLUMN days TEXT;
-- Minutes after midnight where they are, for one that comes round again.
ALTER TABLE reminders ADD COLUMN minute INTEGER CHECK (minute BETWEEN 0 AND 1439);
ALTER TABLE reminders ADD COLUMN time_zone TEXT;
-- The part of the day they picked, from brand/listenTimes.ts.
ALTER TABLE reminders ADD COLUMN moment TEXT;
-- The last time one that comes round came due, until they press play.
ALTER TABLE reminders ADD COLUMN due_at INTEGER;
