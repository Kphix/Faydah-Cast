-- Shows of short audio that people repeat, such as dhikr and qasidah. They get their own tab, grouped by show.
ALTER TABLE shows ADD COLUMN is_invocations INTEGER NOT NULL DEFAULT 0 CHECK (is_invocations IN (0, 1));
-- How many times this one is usually repeated, chosen by the owner. Empty means once.
ALTER TABLE episodes ADD COLUMN usual_times INTEGER CHECK (usual_times BETWEEN 1 AND 9999);
