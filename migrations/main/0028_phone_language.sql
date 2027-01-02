-- The language the app is used in on each phone, so a reminder can come in it. Sent again each time the app opens.
ALTER TABLE push_subscriptions ADD COLUMN language TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'ar'));
