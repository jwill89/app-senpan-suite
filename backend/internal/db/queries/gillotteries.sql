-- Gil lotteries and their entries. Amounts are whole gil; times are the stored UTC form
-- or NULL. A ticket lottery's entry counts in tickets (paid_tickets of them paid), a
-- single-entry lottery's in gil (paid_gil of it paid).

-- name: ListGilLotteries :many
SELECT l.id, l.title, l.description, l.signup_instructions, l.pay_image, l.image, l.entry_mode, l.seed_gil, l.ticket_price,
       l.max_tickets, l.min_gil, l.max_gil, l.winner_percent, l.house_percent, l.available_from, l.available_to,
       l.status, l.winner_entry_id, l.festival_map_id, CAST(COALESCE(fm.title, '') AS TEXT) AS festival_map_name,
       CAST(COALESCE(fm.slug, '') AS TEXT) AS festival_map_slug, CAST(COALESCE(fm.status, '') AS TEXT) AS festival_map_status,
       l.occupant_id, CAST(COALESCE(fo.title, '') AS TEXT) AS stall_name, l.created_at
FROM gil_lotteries l
LEFT JOIN festival_maps fm ON fm.id = l.festival_map_id
LEFT JOIN festival_stall_occupants fo ON fo.id = l.occupant_id
ORDER BY l.created_at DESC, l.id DESC;

-- name: GetGilLottery :one
SELECT l.id, l.title, l.description, l.signup_instructions, l.pay_image, l.image, l.entry_mode, l.seed_gil, l.ticket_price,
       l.max_tickets, l.min_gil, l.max_gil, l.winner_percent, l.house_percent, l.available_from, l.available_to,
       l.status, l.winner_entry_id, l.festival_map_id, CAST(COALESCE(fm.title, '') AS TEXT) AS festival_map_name,
       CAST(COALESCE(fm.slug, '') AS TEXT) AS festival_map_slug, CAST(COALESCE(fm.status, '') AS TEXT) AS festival_map_status,
       l.occupant_id, CAST(COALESCE(fo.title, '') AS TEXT) AS stall_name, l.created_at
FROM gil_lotteries l
LEFT JOIN festival_maps fm ON fm.id = l.festival_map_id
LEFT JOIN festival_stall_occupants fo ON fo.id = l.occupant_id
WHERE l.id = ?;

-- name: ListFestivalGilLotteries :many
-- The lotteries filed under a festival, newest first.
SELECT l.id, l.title, l.description, l.signup_instructions, l.pay_image, l.image, l.entry_mode, l.seed_gil, l.ticket_price,
       l.max_tickets, l.min_gil, l.max_gil, l.winner_percent, l.house_percent, l.available_from, l.available_to,
       l.status, l.winner_entry_id, l.festival_map_id, CAST(COALESCE(fm.title, '') AS TEXT) AS festival_map_name,
       CAST(COALESCE(fm.slug, '') AS TEXT) AS festival_map_slug, CAST(COALESCE(fm.status, '') AS TEXT) AS festival_map_status,
       l.occupant_id, CAST(COALESCE(fo.title, '') AS TEXT) AS stall_name, l.created_at
FROM gil_lotteries l
LEFT JOIN festival_maps fm ON fm.id = l.festival_map_id
LEFT JOIN festival_stall_occupants fo ON fo.id = l.occupant_id
WHERE l.festival_map_id = ?
ORDER BY l.created_at DESC, l.id DESC;

-- name: CreateGilLottery :one
INSERT INTO gil_lotteries (title, description, signup_instructions, pay_image, image, entry_mode, seed_gil, ticket_price,
                           max_tickets, min_gil, max_gil, winner_percent, house_percent, available_from, available_to,
                           status, festival_map_id, occupant_id)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)
RETURNING id;

-- name: UpdateGilLottery :execrows
-- Everything a lottery's form edits; its status and winner are not.
UPDATE gil_lotteries
SET title = ?, description = ?, signup_instructions = ?, pay_image = ?, image = ?, entry_mode = ?, seed_gil = ?,
    ticket_price = ?, max_tickets = ?, min_gil = ?, max_gil = ?, winner_percent = ?, house_percent = ?,
    available_from = ?, available_to = ?, festival_map_id = ?, occupant_id = ?
WHERE id = ?;

-- name: DeleteGilLottery :execrows
-- Its entries go with it (cascade).
DELETE FROM gil_lotteries WHERE id = ?;

-- name: SetGilLotteryStatus :execrows
UPDATE gil_lotteries SET status = ? WHERE id = ?;

-- name: PickGilLotteryWinner :execrows
-- Names the pending winner only where none is set, so two consoles picking at once
-- cannot both succeed.
UPDATE gil_lotteries SET winner_entry_id = ? WHERE id = ? AND winner_entry_id IS NULL;

-- name: ClearGilLotteryWinner :exec
UPDATE gil_lotteries SET winner_entry_id = NULL WHERE id = ?;

-- name: ClearGilLotteryWinnerIfEntry :exec
-- The winner column is not an enforced foreign key, so deleting the entry it names has
-- to clear it.
UPDATE gil_lotteries SET winner_entry_id = NULL WHERE winner_entry_id = ?;

-- name: CountGilLotteryEntries :one
SELECT COUNT(*) FROM gil_lottery_entries WHERE lottery_id = ?;

-- name: ListGilLotteryEntries :many
SELECT id, lottery_id, character_name, world, tickets, paid_tickets, gil, paid_gil, created_at
FROM gil_lottery_entries WHERE lottery_id = ? ORDER BY created_at, id;

-- name: GetGilLotteryEntry :one
SELECT id, lottery_id, character_name, world, tickets, paid_tickets, gil, paid_gil, created_at
FROM gil_lottery_entries WHERE id = ?;

-- name: FindGilLotteryEntry :one
-- A character's entry in a lottery: entries merge on the whole name and world, ignoring case.
SELECT id, lottery_id, character_name, world, tickets, paid_tickets, gil, paid_gil, created_at
FROM gil_lottery_entries
WHERE lottery_id = ? AND LOWER(character_name) = LOWER(sqlc.arg(character_name)) AND LOWER(world) = LOWER(sqlc.arg(world));

-- name: CreateGilLotteryEntry :one
INSERT INTO gil_lottery_entries (lottery_id, character_name, world, tickets, gil) VALUES (?, ?, ?, ?, ?)
RETURNING id, lottery_id, character_name, world, tickets, paid_tickets, gil, paid_gil, created_at;

-- name: AddToGilLotteryEntry :exec
-- More tickets or gil on an entry. What was paid stays paid; the new part is unpaid.
UPDATE gil_lottery_entries
SET tickets = tickets + sqlc.arg(tickets), gil = gil + sqlc.arg(gil)
WHERE id = sqlc.arg(id);

-- name: SettleGilLotteryEntry :execrows
-- Pays all of an entry. It only moves forward (an entry with nothing outstanding
-- changes nothing), so settling twice is settling once.
UPDATE gil_lottery_entries SET paid_tickets = tickets, paid_gil = gil
WHERE id = ? AND (paid_tickets < tickets OR paid_gil < gil);

-- name: SettleGilLotteryEntryTo :execrows
-- Records an entry as paid up to tickets (or gil), for a part payment. Clamped to what
-- the entry holds in the statement, since it can grow between a read and this write,
-- and forward only: a stale count can't walk a payment back.
UPDATE gil_lottery_entries
SET paid_tickets = MAX(paid_tickets, MIN(CAST(sqlc.arg(tickets) AS INTEGER), tickets)),
    paid_gil = MAX(paid_gil, MIN(CAST(sqlc.arg(gil) AS INTEGER), gil))
WHERE id = sqlc.arg(id);

-- name: ClearGilLotteryEntryPayment :execrows
UPDATE gil_lottery_entries SET paid_tickets = 0, paid_gil = 0 WHERE id = ?;

-- name: DeleteGilLotteryEntry :execrows
DELETE FROM gil_lottery_entries WHERE id = ?;

-- name: ListGilLotteryEntryFigures :many
-- Every entry's figures, by lottery, for the totals of the lottery list.
SELECT lottery_id, tickets, paid_tickets, gil, paid_gil FROM gil_lottery_entries;

-- name: ListFestivalGilLotteryEntryFigures :many
-- The figures of every entry in the lotteries filed under a festival.
SELECT e.lottery_id, e.tickets, e.paid_tickets, e.gil, e.paid_gil
FROM gil_lottery_entries e JOIN gil_lotteries l ON l.id = e.lottery_id
WHERE l.festival_map_id = ?;

-- name: ListGilLotteryWinnerNames :many
-- The entry each lottery's winner column names.
SELECT e.id, e.character_name, e.world FROM gil_lottery_entries e JOIN gil_lotteries l ON l.winner_entry_id = e.id;

-- name: ListFestivalGilLotteryEntriesFor :many
-- A visitor's entries in the lotteries filed under a festival, on their whole name and
-- world, ignoring case.
SELECT e.id, e.lottery_id, e.character_name, e.world, e.tickets, e.paid_tickets, e.gil, e.paid_gil, e.created_at
FROM gil_lottery_entries e JOIN gil_lotteries l ON l.id = e.lottery_id
WHERE l.festival_map_id = sqlc.arg(map_id)
  AND LOWER(e.character_name) = LOWER(sqlc.arg(name)) AND LOWER(e.world) = LOWER(sqlc.arg(world));

-- name: ListStallGilLotteries :many
-- The open lotteries pinned to a map's occupants, oldest first, so a pitch with more
-- than one keeps the newest (the stall panel links to one).
SELECT l.occupant_id, l.id, l.title, l.status, l.available_from, l.available_to
FROM gil_lotteries l
JOIN festival_stall_occupants o ON o.id = l.occupant_id
JOIN festival_stalls st ON st.id = o.stall_id
WHERE st.map_id = ? AND l.occupant_id IS NOT NULL AND l.status = 'open'
ORDER BY l.created_at ASC, l.id ASC;

-- name: ListMapGilLotteryIDs :many
-- The lotteries filed under a festival, so a change to the festival can tell their pages.
SELECT id FROM gil_lotteries WHERE festival_map_id = ?;

-- name: ClearMapGilLotteries :exec
UPDATE gil_lotteries SET festival_map_id = NULL, occupant_id = NULL WHERE festival_map_id = ?;

-- name: ClearStallGilLotteryOccupants :exec
UPDATE gil_lotteries SET occupant_id = NULL WHERE occupant_id IN
  (SELECT id FROM festival_stall_occupants WHERE stall_id = ?);

-- name: ClearOccupantGilLotteries :exec
UPDATE gil_lotteries SET occupant_id = NULL WHERE occupant_id = ?;
