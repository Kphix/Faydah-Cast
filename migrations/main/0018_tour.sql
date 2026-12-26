-- When to offer the walkthrough of the app. 0 offers it straight away, a later time puts it off, and empty means never again.
ALTER TABLE profiles ADD COLUMN tour_from INTEGER DEFAULT 0;
