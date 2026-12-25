-- +goose Up
-- The history of who changed accounts, permissions and settings (internal/audit), which
-- the admins read on the History page. by_name and subject are names as they were then,
-- kept as text so an entry outlives the account it names; by_name is '' for the
-- server's own command line. changes is a JSON array of {field, before, after}, and
-- never holds a secret's value.
CREATE TABLE history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')) CHECK (at IS strftime('%Y-%m-%dT%H:%M:%SZ', at)),
  by_name TEXT NOT NULL,
  by_token INTEGER NOT NULL DEFAULT 0 CHECK (by_token IN (0, 1)),
  action TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  changes TEXT NOT NULL DEFAULT '[]'
);
PRAGMA user_version = 96;
