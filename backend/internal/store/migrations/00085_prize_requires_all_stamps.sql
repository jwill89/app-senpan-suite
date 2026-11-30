-- +goose Up
-- Whether a stamp rally prize is shown only on a card holding every stamp. A card that
-- is complete on a count of food and game stamps reveals its other prizes, and this
-- one stays hidden until the rest are collected. 0 reveals the prize once the card is
-- complete, as every prize did before.
ALTER TABLE stamp_rally_prizes ADD COLUMN requires_all_stamps INTEGER NOT NULL DEFAULT 0;
PRAGMA user_version = 85;
