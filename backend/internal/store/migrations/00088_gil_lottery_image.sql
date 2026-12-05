-- +goose Up
-- The picture a gil lottery's cards show, as a raffle's prize image does: a path from the
-- image library, '' for none.
ALTER TABLE gil_lotteries ADD COLUMN image TEXT NOT NULL DEFAULT '';
PRAGMA user_version = 88;
