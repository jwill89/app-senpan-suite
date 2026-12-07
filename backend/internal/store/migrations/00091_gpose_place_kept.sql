-- +goose Up
-- A no-show or a cancellation at a basic booth that staff chose not to free keeps the
-- place it held: the booth's places left stay where they were and nobody moves up from
-- the waitlist. 0 for every sign-up made before, each of which gave its place up.
ALTER TABLE gpose_signups ADD COLUMN place_kept INTEGER NOT NULL DEFAULT 0 CHECK (place_kept IN (0, 1));
PRAGMA user_version = 91;
