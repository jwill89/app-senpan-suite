-- The MCDF library: its folders, their upload links, the uploads under way and the
-- files. The files themselves are in the owner's OneDrive; these are their records.

-- name: ListMcdfFolders :many
SELECT id, name, item_id, share_sealed, share_permission_id, share_missing, created_at
FROM mcdf_folders
ORDER BY name COLLATE NOCASE, id;

-- name: GetMcdfFolder :one
SELECT id, name, item_id, share_sealed, share_permission_id, share_missing, created_at
FROM mcdf_folders
WHERE id = ?;

-- name: CreateMcdfFolder :one
INSERT INTO mcdf_folders (name, item_id) VALUES (?, ?)
RETURNING id;

-- name: RenameMcdfFolder :execrows
UPDATE mcdf_folders SET name = ? WHERE id = ?;

-- A folder made again in OneDrive by the daily check, after it was deleted there by
-- hand: its link went with the old one.
-- name: SetMcdfFolderItem :exec
UPDATE mcdf_folders SET item_id = ?, share_sealed = '', share_permission_id = '', share_missing = 1 WHERE id = ?;

-- name: SetMcdfFolderShare :execrows
UPDATE mcdf_folders SET share_sealed = ?, share_permission_id = ?, share_missing = 0 WHERE id = ?;

-- name: SetMcdfFolderShareMissing :exec
UPDATE mcdf_folders SET share_missing = 1 WHERE id = ?;

-- name: DeleteMcdfFolder :execrows
DELETE FROM mcdf_folders WHERE id = ?;

-- name: ListMcdfLinks :many
-- Every upload link, with the files each has brought that the library still holds.
SELECT l.id, l.folder_id, l.label, l.token_sealed, l.uploads_open, l.created_at, l.last_used_at,
       (SELECT COUNT(*) FROM mcdf_files f WHERE f.link_id = l.id) AS files
FROM mcdf_links l
ORDER BY l.created_at, l.id;

-- name: GetMcdfLink :one
-- A link with its folder.
SELECT l.id, l.folder_id, l.label, l.token_sealed, l.uploads_open, l.created_at, l.last_used_at,
       f.name AS folder_name, f.item_id AS folder_item_id
FROM mcdf_links l
JOIN mcdf_folders f ON f.id = l.folder_id
WHERE l.id = ?;

-- name: FindMcdfLink :one
SELECT id FROM mcdf_links WHERE token_hash = ?;

-- name: CreateMcdfLink :one
INSERT INTO mcdf_links (folder_id, label, token_hash, token_sealed) VALUES (?, ?, ?, ?)
RETURNING id;

-- name: UpdateMcdfLink :execrows
UPDATE mcdf_links SET label = ?, uploads_open = ? WHERE id = ?;

-- name: TouchMcdfLink :exec
UPDATE mcdf_links SET last_used_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?;

-- name: DeleteMcdfLink :execrows
DELETE FROM mcdf_links WHERE id = ?;

-- name: ListMcdfFiles :many
SELECT id, folder_id, link_id, link_label, name, mcdf_item_id, mcdf_bytes, screenshot_item_id, screenshot_bytes,
       screenshot_type, thumbnail, comment, uploaded_at
FROM mcdf_files
ORDER BY folder_id, uploaded_at DESC, id DESC;

-- name: ListMcdfFilesOfFolder :many
SELECT id, folder_id, link_id, link_label, name, mcdf_item_id, mcdf_bytes, screenshot_item_id, screenshot_bytes,
       screenshot_type, thumbnail, comment, uploaded_at
FROM mcdf_files
WHERE folder_id = ?
ORDER BY uploaded_at DESC, id DESC;

-- name: GetMcdfFile :one
SELECT id, folder_id, link_id, link_label, name, mcdf_item_id, mcdf_bytes, screenshot_item_id, screenshot_bytes,
       screenshot_type, thumbnail, comment, uploaded_at
FROM mcdf_files
WHERE id = ?;

-- name: CreateMcdfFile :one
INSERT INTO mcdf_files (folder_id, link_id, link_label, name, mcdf_item_id, mcdf_bytes, screenshot_item_id,
                        screenshot_bytes, screenshot_type, thumbnail, comment)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
RETURNING id;

-- The sizes OneDrive gives the two files, which the daily check keeps the record to.
-- name: SetMcdfFileBytes :exec
UPDATE mcdf_files SET mcdf_bytes = ?, screenshot_bytes = ? WHERE id = ?;

-- name: SetMcdfFileScreenshot :exec
UPDATE mcdf_files SET screenshot_item_id = ?, screenshot_bytes = ? WHERE id = ?;

-- name: SetMcdfFileThumbnail :exec
UPDATE mcdf_files SET thumbnail = ? WHERE id = ?;

-- name: DeleteMcdfFile :execrows
DELETE FROM mcdf_files WHERE id = ?;

-- name: ListMcdfThumbnails :many
SELECT thumbnail FROM mcdf_files WHERE thumbnail != '';

-- What the library takes: every file's two sizes, and every upload under way's size
-- with room held for its screenshot.
-- name: McdfBytesUsed :one
SELECT CAST(COALESCE((SELECT SUM(mcdf_bytes + screenshot_bytes) FROM mcdf_files), 0)
          + COALESCE((SELECT SUM(bytes + sqlc.arg(screenshot_reserve)) FROM mcdf_uploads), 0) AS INTEGER) AS used;

-- name: CreateMcdfUpload :one
INSERT INTO mcdf_uploads (folder_id, link_id, file_name, file_modified, bytes, session) VALUES (?, ?, ?, ?, ?, ?)
RETURNING id;

-- name: GetMcdfUpload :one
-- An upload with its link and folder.
SELECT u.id, u.folder_id, u.link_id, u.file_name, u.file_modified, u.bytes, u.session, u.received, u.file_id,
       u.item_name, u.started_at, u.updated_at, l.uploads_open, l.label AS link_label, f.item_id AS folder_item_id
FROM mcdf_uploads u
JOIN mcdf_links l ON l.id = u.link_id
JOIN mcdf_folders f ON f.id = u.folder_id
WHERE u.id = ?;

-- The upload of this file under way through a link, which choosing it again carries on.
-- name: FindMcdfUpload :one
SELECT id FROM mcdf_uploads
WHERE link_id = ? AND file_name = ? AND file_modified = ? AND bytes = ?
ORDER BY id DESC
LIMIT 1;

-- How much OneDrive has of an upload. Never moved back, so a late answer to an earlier
-- piece can't undo a later one's.
-- name: SetMcdfUploadReceived :execrows
UPDATE mcdf_uploads
SET received = MAX(received, MIN(sqlc.arg(received), bytes)), updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE id = sqlc.arg(id);

-- name: SetMcdfUploadArrived :execrows
UPDATE mcdf_uploads
SET received = bytes, file_id = ?, item_name = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE id = ?;

-- name: DeleteMcdfUpload :execrows
DELETE FROM mcdf_uploads WHERE id = ?;

-- name: ListMcdfUploadsOfLink :many
SELECT id, session, file_id FROM mcdf_uploads WHERE link_id = ?;

-- name: ListMcdfUploadsOfFolder :many
SELECT id, session, file_id FROM mcdf_uploads WHERE folder_id = ?;

-- Uploads nobody has sent a piece of since before, given up on.
-- name: DeleteIdleMcdfUploads :many
DELETE FROM mcdf_uploads WHERE updated_at < ?
RETURNING id, session, file_id;
