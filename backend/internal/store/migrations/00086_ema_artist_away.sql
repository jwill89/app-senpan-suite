-- +goose Up
-- Whether a plaque board's artist is away for now. While they are, visitors can't ask
-- them for a plaque and the festival dashboard says they'll be back later; the other
-- ways to make a plaque are unaffected. 0 takes requests, as every board did before.
ALTER TABLE ema_boards ADD COLUMN artist_away INTEGER NOT NULL DEFAULT 0 CHECK (artist_away IN (0, 1));
PRAGMA user_version = 86;
