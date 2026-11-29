-- +goose Up
-- Gil lotteries: a pot of gil the venue seeds and the entries add to, split between the
-- winner and the house. Filed under a festival and pinned to one of its stalls when it
-- is part of one (plain columns, as a raffle's are, so deleting the festival or the
-- stall clears them in code).
--
-- entry_mode 'ticket' sells tickets at ticket_price, one chance each, up to max_tickets
-- per person (0 = no cap); 'single' takes one entry per person of between min_gil and
-- max_gil (0 = no maximum), every entry one chance whatever it paid. winner_percent and
-- house_percent split the pot and always make 100. Amounts are whole gil.
CREATE TABLE gil_lotteries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  signup_instructions TEXT NOT NULL DEFAULT '',
  pay_image TEXT NOT NULL DEFAULT '',
  entry_mode TEXT NOT NULL CHECK (entry_mode IN ('ticket', 'single')),
  seed_gil INTEGER NOT NULL DEFAULT 0 CHECK (seed_gil >= 0),
  ticket_price INTEGER NOT NULL DEFAULT 0 CHECK (ticket_price >= 0),
  max_tickets INTEGER NOT NULL DEFAULT 0 CHECK (max_tickets >= 0),
  min_gil INTEGER NOT NULL DEFAULT 0 CHECK (min_gil >= 0),
  max_gil INTEGER NOT NULL DEFAULT 0 CHECK (max_gil >= 0),
  winner_percent INTEGER NOT NULL CHECK (winner_percent BETWEEN 0 AND 100),
  house_percent INTEGER NOT NULL CHECK (house_percent BETWEEN 0 AND 100),
  available_from DATETIME CHECK (available_from IS strftime('%Y-%m-%dT%H:%M:%SZ', available_from)),
  available_to DATETIME CHECK (available_to IS strftime('%Y-%m-%dT%H:%M:%SZ', available_to)),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  winner_entry_id INTEGER,
  festival_map_id INTEGER,
  occupant_id INTEGER,
  created_at DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')) CHECK (created_at IS strftime('%Y-%m-%dT%H:%M:%SZ', created_at)),
  CHECK (winner_percent + house_percent = 100)
);
CREATE INDEX idx_gil_lotteries_map ON gil_lotteries(festival_map_id);
CREATE INDEX idx_gil_lotteries_occupant ON gil_lotteries(occupant_id);

-- A person's entry, merged per character and world. A ticket lottery's entry holds
-- tickets, of which paid_tickets are paid; a single-entry lottery's holds the gil it
-- pledged, of which paid_gil is paid. Only what is paid reaches the pot and the draw.
CREATE TABLE gil_lottery_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lottery_id INTEGER NOT NULL REFERENCES gil_lotteries(id) ON DELETE CASCADE,
  character_name TEXT NOT NULL,
  world TEXT NOT NULL,
  tickets INTEGER NOT NULL DEFAULT 0 CHECK (tickets >= 0),
  paid_tickets INTEGER NOT NULL DEFAULT 0 CHECK (paid_tickets >= 0 AND paid_tickets <= tickets),
  gil INTEGER NOT NULL DEFAULT 0 CHECK (gil >= 0),
  paid_gil INTEGER NOT NULL DEFAULT 0 CHECK (paid_gil >= 0 AND paid_gil <= gil),
  created_at DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')) CHECK (created_at IS strftime('%Y-%m-%dT%H:%M:%SZ', created_at))
);
CREATE INDEX idx_gil_lottery_entries_lottery ON gil_lottery_entries(lottery_id);
CREATE UNIQUE INDEX idx_gil_lottery_entries_person
  ON gil_lottery_entries(lottery_id, character_name COLLATE NOCASE, world COLLATE NOCASE);
PRAGMA user_version = 83;
