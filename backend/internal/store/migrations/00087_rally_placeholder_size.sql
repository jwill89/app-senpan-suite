-- +goose Up
-- The size every not-stamped placeholder on a stamp rally's card is drawn at, as a
-- percentage of the card's width, so the placeholders are uniform whatever the size of
-- the slot each one marks. 0 sizes them to the smallest slot on the card.
ALTER TABLE stamp_rallies ADD COLUMN placeholder_size REAL NOT NULL DEFAULT 0
    CHECK (placeholder_size >= 0 AND placeholder_size <= 100);
PRAGMA user_version = 87;
