-- +goose Up
-- The stall on its festival's plan an ema board is pinned to, as a raffle's is: a plain
-- column, not an enforced key, which the festival map's saves clear when the stall goes.
-- NULL for none.
ALTER TABLE ema_boards ADD COLUMN occupant_id INTEGER;
CREATE INDEX idx_ema_boards_occupant ON ema_boards(occupant_id);
PRAGMA user_version = 89;
