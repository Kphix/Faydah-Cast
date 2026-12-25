-- The font pairing a paying listener chose, by its id in brand/fonts.ts. NULL is the app's own. Kept if they stop paying, but not used.
ALTER TABLE profiles ADD COLUMN font TEXT;
