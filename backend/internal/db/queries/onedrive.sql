-- The connection to the owner's OneDrive, which keeps the MCDF library: one row.

-- name: GetOneDrive :one
SELECT o.token, o.connected_at, o.connected_by, o.drive_id, o.folder_id, o.full_access, o.checked_at, o.free_bytes, o.error,
       CAST(COALESCE(u.username, '') AS TEXT) AS connected_by_name,
       (SELECT COUNT(*) FROM mcdf_folders) AS folders
FROM onedrive o
LEFT JOIN users u ON u.id = o.connected_by
WHERE o.id = 1;

-- name: GetOneDriveToken :one
SELECT token FROM onedrive WHERE id = 1;

-- name: ConnectOneDrive :exec
UPDATE onedrive
SET token = ?, connected_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), connected_by = ?, full_access = ?,
    drive_id = ?, folder_id = ?, error = ''
WHERE id = 1;

-- The refresh token Microsoft handed back in place of the one it took. It is saved only
-- over the token it replaces, so a renewal that outlives a disconnection, or a new
-- connection, never puts its own back.
-- name: ReplaceOneDriveToken :execrows
UPDATE onedrive SET token = sqlc.arg(token) WHERE id = 1 AND token = sqlc.arg(was);

-- name: DisconnectOneDrive :exec
UPDATE onedrive SET token = NULL, connected_at = NULL, connected_by = NULL, full_access = 0, error = '' WHERE id = 1;

-- Microsoft refused the sign-in itself: it is dropped, unless another took its place meanwhile.
-- name: DropOneDriveToken :execrows
UPDATE onedrive
SET token = NULL, connected_at = NULL, connected_by = NULL, full_access = 0, error = sqlc.arg(error)
WHERE id = 1 AND token = sqlc.arg(was);

-- name: SetOneDriveFolder :exec
UPDATE onedrive SET folder_id = ?, drive_id = ? WHERE id = 1;

-- name: SetOneDriveError :exec
UPDATE onedrive SET error = ? WHERE id = 1;

-- name: FinishOneDriveCheck :exec
UPDATE onedrive SET checked_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), free_bytes = ?, error = '' WHERE id = 1;
