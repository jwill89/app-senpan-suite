-- The history of who changed accounts, permissions and settings, newest first. Entries
-- are written by internal/audit and never changed.

-- name: AddHistory :exec
INSERT INTO history (by_name, by_token, action, subject, changes) VALUES (?, ?, ?, ?, ?);

-- name: CountHistory :one
SELECT COUNT(*) FROM history;

-- name: ListHistory :many
SELECT id, at, by_name, by_token, action, subject, changes FROM history
ORDER BY id DESC
LIMIT sqlc.arg(page_size) OFFSET sqlc.arg(skip);
