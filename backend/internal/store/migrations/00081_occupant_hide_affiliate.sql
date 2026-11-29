-- +goose Up
-- Whether the public map leaves a pitch occupant's affiliate out: its label and its
-- panel name it by its own title, with no affiliate card, for a stall that belongs to
-- the venue but is about its activity (a Front Desk run by the tea house). 0 shows the
-- affiliate, as every occupant did before.
ALTER TABLE festival_stall_occupants ADD COLUMN hide_affiliate INTEGER NOT NULL DEFAULT 0;
PRAGMA user_version = 81;
