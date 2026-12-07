-- +goose Up
-- A gpose booth's Discord webhook, which each gpose staff upload at it is posted to
-- ('' for none: the gposes stay on the site alone), and whether a sign-up's gpose has
-- been posted there, which goes with the gpose when it is replaced or deleted.
ALTER TABLE gpose_booths ADD COLUMN webhook_url TEXT NOT NULL DEFAULT '';
ALTER TABLE gpose_signups ADD COLUMN photo_posted INTEGER NOT NULL DEFAULT 0 CHECK (photo_posted IN (0, 1));
PRAGMA user_version = 92;
