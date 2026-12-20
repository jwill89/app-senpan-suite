-- Gpose booths, the site's list of gpose types, and the sign-ups. A price is whole gil;
-- times are the stored UTC form. A sign-up holds its place or slot while it is waiting
-- or completed; a waitlisted one holds no slot. At a basic booth, a no-show or a
-- cancellation staff didn't free keeps its place used up (place_kept).

-- name: ListGposeTypes :many
SELECT t.id, t.name, t.created_at,
       CAST((SELECT COUNT(*) FROM gpose_booth_types bt WHERE bt.type_id = t.id) AS INTEGER) AS booth_count
FROM gpose_types t ORDER BY t.id;

-- name: GetGposeType :one
SELECT id, name, created_at FROM gpose_types WHERE id = ?;

-- name: CreateGposeType :one
INSERT INTO gpose_types (name) VALUES (?) RETURNING id;

-- name: UpdateGposeType :execrows
UPDATE gpose_types SET name = ? WHERE id = ?;

-- name: CountGposeTypeBooths :one
SELECT COUNT(*) FROM gpose_booth_types WHERE type_id = ?;

-- name: DeleteGposeType :execrows
DELETE FROM gpose_types WHERE id = ?;

-- name: ListGposeBooths :many
SELECT b.id, b.title, b.description, b.mode, b.max_signups, b.max_waitlist, b.per_person, b.slot_step, b.status,
       b.available_from, b.available_to, b.gposer_name, b.gposer_away, b.turn_details, b.webhook_sealed,
       b.festival_map_id, CAST(COALESCE(fm.title, '') AS TEXT) AS festival_map_name,
       CAST(COALESCE(fm.slug, '') AS TEXT) AS festival_map_slug, CAST(COALESCE(fm.status, '') AS TEXT) AS festival_map_status,
       b.occupant_id, CAST(COALESCE(fo.title, '') AS TEXT) AS stall_name, b.created_at,
       CAST((SELECT COUNT(*) FROM gpose_signups s
             WHERE s.booth_id = b.id AND s.waitlisted = 0
               AND (s.status IN ('waiting', 'completed') OR s.place_kept = 1)) AS INTEGER) AS booked_count,
       CAST((SELECT COUNT(*) FROM gpose_signups s
             WHERE s.booth_id = b.id AND s.waitlisted = 1 AND s.status = 'waiting') AS INTEGER) AS waitlist_count,
       CAST((SELECT COUNT(*) FROM gpose_signups s WHERE s.booth_id = b.id AND s.status = 'waiting') AS INTEGER) AS waiting_count,
       CAST(COALESCE((SELECT e.image FROM gpose_booth_examples e
                      WHERE e.booth_id = b.id ORDER BY e.sort_order, e.id LIMIT 1), '') AS TEXT) AS cover_image
FROM gpose_booths b
LEFT JOIN festival_maps fm ON fm.id = b.festival_map_id
LEFT JOIN festival_stall_occupants fo ON fo.id = b.occupant_id
ORDER BY b.created_at DESC, b.id DESC;

-- name: GetGposeBooth :one
SELECT b.id, b.title, b.description, b.mode, b.max_signups, b.max_waitlist, b.per_person, b.slot_step, b.status,
       b.available_from, b.available_to, b.gposer_name, b.gposer_away, b.turn_details, b.webhook_sealed,
       b.festival_map_id, CAST(COALESCE(fm.title, '') AS TEXT) AS festival_map_name,
       CAST(COALESCE(fm.slug, '') AS TEXT) AS festival_map_slug, CAST(COALESCE(fm.status, '') AS TEXT) AS festival_map_status,
       b.occupant_id, CAST(COALESCE(fo.title, '') AS TEXT) AS stall_name, b.created_at,
       CAST((SELECT COUNT(*) FROM gpose_signups s
             WHERE s.booth_id = b.id AND s.waitlisted = 0
               AND (s.status IN ('waiting', 'completed') OR s.place_kept = 1)) AS INTEGER) AS booked_count,
       CAST((SELECT COUNT(*) FROM gpose_signups s
             WHERE s.booth_id = b.id AND s.waitlisted = 1 AND s.status = 'waiting') AS INTEGER) AS waitlist_count,
       CAST((SELECT COUNT(*) FROM gpose_signups s WHERE s.booth_id = b.id AND s.status = 'waiting') AS INTEGER) AS waiting_count,
       CAST(COALESCE((SELECT e.image FROM gpose_booth_examples e
                      WHERE e.booth_id = b.id ORDER BY e.sort_order, e.id LIMIT 1), '') AS TEXT) AS cover_image
FROM gpose_booths b
LEFT JOIN festival_maps fm ON fm.id = b.festival_map_id
LEFT JOIN festival_stall_occupants fo ON fo.id = b.occupant_id
WHERE b.id = ?;

-- name: ListFestivalGposeBooths :many
-- The booths filed under a festival, open or closed, oldest first.
SELECT b.id, b.title, b.description, b.mode, b.max_signups, b.max_waitlist, b.per_person, b.slot_step, b.status,
       b.available_from, b.available_to, b.gposer_name, b.gposer_away, b.turn_details, b.webhook_sealed,
       b.festival_map_id, CAST(COALESCE(fm.title, '') AS TEXT) AS festival_map_name,
       CAST(COALESCE(fm.slug, '') AS TEXT) AS festival_map_slug, CAST(COALESCE(fm.status, '') AS TEXT) AS festival_map_status,
       b.occupant_id, CAST(COALESCE(fo.title, '') AS TEXT) AS stall_name, b.created_at,
       CAST((SELECT COUNT(*) FROM gpose_signups s
             WHERE s.booth_id = b.id AND s.waitlisted = 0
               AND (s.status IN ('waiting', 'completed') OR s.place_kept = 1)) AS INTEGER) AS booked_count,
       CAST((SELECT COUNT(*) FROM gpose_signups s
             WHERE s.booth_id = b.id AND s.waitlisted = 1 AND s.status = 'waiting') AS INTEGER) AS waitlist_count,
       CAST((SELECT COUNT(*) FROM gpose_signups s WHERE s.booth_id = b.id AND s.status = 'waiting') AS INTEGER) AS waiting_count,
       CAST(COALESCE((SELECT e.image FROM gpose_booth_examples e
                      WHERE e.booth_id = b.id ORDER BY e.sort_order, e.id LIMIT 1), '') AS TEXT) AS cover_image
FROM gpose_booths b
LEFT JOIN festival_maps fm ON fm.id = b.festival_map_id
LEFT JOIN festival_stall_occupants fo ON fo.id = b.occupant_id
WHERE b.festival_map_id = ?
ORDER BY b.created_at ASC, b.id ASC;

-- name: CreateGposeBooth :one
-- A booth without its webhook, which is sealed for the booth's id (SetGposeBoothWebhook).
INSERT INTO gpose_booths (title, description, mode, max_signups, max_waitlist, per_person, slot_step,
                          available_from, available_to, festival_map_id, occupant_id, gposer_name, turn_details)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
RETURNING id;

-- name: SetGposeBoothWebhook :exec
UPDATE gpose_booths SET webhook_sealed = ? WHERE id = ?;

-- name: UpdateGposeBooth :execrows
-- Everything a booth's form edits; its status and whether its gposer is away are not.
UPDATE gpose_booths
SET title = ?, description = ?, mode = ?, max_signups = ?, max_waitlist = ?, per_person = ?, slot_step = ?,
    available_from = ?, available_to = ?, festival_map_id = ?, occupant_id = ?, gposer_name = ?, turn_details = ?,
    webhook_sealed = ?
WHERE id = ?;

-- name: SetGposeBoothStatus :execrows
UPDATE gpose_booths SET status = ? WHERE id = ?;

-- name: SetGposeGposerAway :execrows
-- Whether the booth's gposer is away for now, which its pages tell the visitors.
UPDATE gpose_booths SET gposer_away = ? WHERE id = ?;

-- name: DeleteGposeBooth :execrows
-- Its types, open times, example gposes and sign-ups go with it (cascade).
DELETE FROM gpose_booths WHERE id = ?;

-- name: ListGposeBoothTypes :many
SELECT bt.type_id, t.name, bt.price, bt.minutes
FROM gpose_booth_types bt JOIN gpose_types t ON t.id = bt.type_id
WHERE bt.booth_id = ? ORDER BY bt.sort_order, bt.id;

-- name: DeleteGposeBoothTypes :exec
DELETE FROM gpose_booth_types WHERE booth_id = ?;

-- name: InsertGposeBoothType :exec
INSERT INTO gpose_booth_types (booth_id, type_id, price, minutes, sort_order) VALUES (?, ?, ?, ?, ?);

-- name: ListGposeBoothWindows :many
SELECT start_at, end_at FROM gpose_booth_windows WHERE booth_id = ? ORDER BY start_at, id;

-- name: DeleteGposeBoothWindows :exec
DELETE FROM gpose_booth_windows WHERE booth_id = ?;

-- name: InsertGposeBoothWindow :exec
INSERT INTO gpose_booth_windows (booth_id, start_at, end_at, sort_order) VALUES (?, ?, ?, ?);

-- name: CountGposeSignups :one
SELECT COUNT(*) FROM gpose_signups WHERE booth_id = ?;

-- name: ListStallGposeBooths :many
-- The open booths pinned to a map's occupants, oldest first, so a pitch with more than
-- one keeps the newest (the stall panel links to one), with their open windows for the
-- caller to judge.
SELECT b.occupant_id, b.id, b.title, b.available_from, b.available_to
FROM gpose_booths b
JOIN festival_stall_occupants o ON o.id = b.occupant_id
JOIN festival_stalls st ON st.id = o.stall_id
WHERE st.map_id = ? AND b.occupant_id IS NOT NULL AND b.status = 'open'
ORDER BY b.created_at ASC, b.id ASC;

-- name: ClearMapGposeBooths :exec
UPDATE gpose_booths SET festival_map_id = NULL, occupant_id = NULL WHERE festival_map_id = ?;

-- name: ClearStallGposeOccupants :exec
UPDATE gpose_booths SET occupant_id = NULL WHERE occupant_id IN
  (SELECT id FROM festival_stall_occupants WHERE stall_id = ?);

-- name: ClearOccupantGposeBooths :exec
UPDATE gpose_booths SET occupant_id = NULL WHERE occupant_id = ?;

-- name: ListGposeSignups :many
SELECT id, booth_id, type_id, type_name, price, minutes, character_name, world, waitlisted, slot_start, slot_end,
       status, paid, called_at, created_at, photo_token, photo_type, photo_expires_at, place_kept, photo_posted
FROM gpose_signups WHERE booth_id = ? ORDER BY created_at, id;

-- name: ListGposeSignupsFor :many
-- A character's sign-ups at a booth, on the whole name and world, ignoring case.
SELECT id, booth_id, type_id, type_name, price, minutes, character_name, world, waitlisted, slot_start, slot_end,
       status, paid, called_at, created_at, photo_token, photo_type, photo_expires_at, place_kept, photo_posted
FROM gpose_signups
WHERE booth_id = sqlc.arg(booth_id) AND LOWER(character_name) = LOWER(sqlc.arg(name)) AND LOWER(world) = LOWER(sqlc.arg(world))
ORDER BY created_at, id;

-- name: GetGposeSignup :one
SELECT id, booth_id, type_id, type_name, price, minutes, character_name, world, waitlisted, slot_start, slot_end,
       status, paid, called_at, created_at, photo_token, photo_type, photo_expires_at, place_kept, photo_posted
FROM gpose_signups WHERE id = ?;

-- name: InsertGposeSignup :one
INSERT INTO gpose_signups (booth_id, type_id, type_name, price, minutes, character_name, world, waitlisted,
                           slot_start, slot_end)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
RETURNING id;

-- name: CountGposeBooked :one
-- The sign-ups holding a place at a basic booth, or keeping one used up.
SELECT COUNT(*) FROM gpose_signups
WHERE booth_id = ? AND waitlisted = 0 AND (status IN ('waiting', 'completed') OR place_kept = 1);

-- name: CountGposeWaitlist :one
SELECT COUNT(*) FROM gpose_signups WHERE booth_id = ? AND waitlisted = 1 AND status = 'waiting';

-- name: CountGposePersonWaiting :one
SELECT COUNT(*) FROM gpose_signups
WHERE booth_id = sqlc.arg(booth_id) AND status = 'waiting'
  AND LOWER(character_name) = LOWER(sqlc.arg(name)) AND LOWER(world) = LOWER(sqlc.arg(world));

-- name: ListGposeHeldSlots :many
-- The booked slots at a timeslot booth that are still held.
SELECT id, CAST(slot_start AS TEXT) AS slot_start, CAST(slot_end AS TEXT) AS slot_end FROM gpose_signups
WHERE booth_id = ? AND slot_start IS NOT NULL AND waitlisted = 0 AND status IN ('waiting', 'completed');

-- name: FirstGposeWaitlisted :one
-- The longest-waiting person on a booth's waitlist.
SELECT id FROM gpose_signups WHERE booth_id = ? AND waitlisted = 1 AND status = 'waiting'
ORDER BY created_at, id LIMIT 1;

-- name: SetGposeSignupStatus :execrows
-- Where a sign-up stands, and whether it keeps a basic booth's place it no longer holds.
UPDATE gpose_signups SET status = ?, place_kept = ? WHERE id = ?;

-- name: SetGposeSignupPaid :execrows
UPDATE gpose_signups SET paid = ? WHERE id = ?;

-- name: SetGposeSignupWaitlisted :execrows
UPDATE gpose_signups SET waitlisted = ? WHERE id = ?;

-- name: SetGposeSignupSlot :execrows
-- Books a sign-up into a slot, taking it off the waitlist.
UPDATE gpose_signups SET slot_start = ?, slot_end = ?, waitlisted = 0 WHERE id = ?;

-- name: CallGposeSignup :execrows
-- Calls a waiting person up now.
UPDATE gpose_signups SET called_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ? AND status = 'waiting';

-- name: DeleteGposeSignup :execrows
DELETE FROM gpose_signups WHERE id = ?;

-- name: SetGposeSignupPhoto :execrows
-- Gives a completed sign-up its gpose, replacing one it had, not yet posted to Discord.
UPDATE gpose_signups SET photo_token = ?, photo_type = ?, photo_expires_at = ?, photo_posted = 0
WHERE id = ? AND status = 'completed';

-- name: ClearGposeSignupPhoto :execrows
-- Takes a sign-up's gpose off it, when it is still the one named: a sweep that read
-- it before staff replaced it leaves the new one alone.
UPDATE gpose_signups SET photo_token = '', photo_type = '', photo_expires_at = NULL, photo_posted = 0
WHERE id = ? AND photo_token = ? AND photo_token != '';

-- name: MarkGposePhotoPosted :execrows
-- Records a sign-up's gpose as posted to Discord, when it is still the one posted.
UPDATE gpose_signups SET photo_posted = 1 WHERE id = ? AND photo_token = ? AND photo_token != '';

-- name: GetGposePhoto :one
-- A gpose by its token, with the character its download is named after.
SELECT photo_type, CAST(photo_expires_at AS TEXT) AS photo_expires_at, character_name
FROM gpose_signups WHERE photo_token = ? AND photo_expires_at IS NOT NULL;

-- name: ListExpiredGposePhotos :many
-- The gposes whose day is over at sqlc.arg(now), an RFC 3339 time in UTC.
SELECT id, photo_token FROM gpose_signups
WHERE photo_token != '' AND photo_expires_at IS NOT NULL AND photo_expires_at <= CAST(sqlc.arg(now) AS TEXT);

-- name: ListGposePhotoTokens :many
-- Every gpose still held, for the sweep of files no sign-up names.
SELECT photo_token FROM gpose_signups WHERE photo_token != '';

-- name: ListGposeBoothPhotoTokens :many
-- A booth's gposes, whose files go when it does.
SELECT photo_token FROM gpose_signups WHERE booth_id = ? AND photo_token != '';

-- name: ListGposeBoothExamples :many
-- A booth's example gposes: image library paths, in the booth's order.
SELECT image FROM gpose_booth_examples WHERE booth_id = ? ORDER BY sort_order, id;

-- name: DeleteGposeBoothExamples :exec
DELETE FROM gpose_booth_examples WHERE booth_id = ?;

-- name: InsertGposeBoothExample :exec
INSERT INTO gpose_booth_examples (booth_id, image, sort_order) VALUES (?, ?, ?);
