-- +goose Up
-- The example gposes a booth shows the people signing up at it, in the order they were
-- added. file names one under the data folder's images/gpose_examples/, a random name
-- no other row shares; it goes with its booth.
CREATE TABLE gpose_booth_examples (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booth_id INTEGER NOT NULL REFERENCES gpose_booths(id) ON DELETE CASCADE,
  file TEXT NOT NULL UNIQUE,
  created_at DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')) CHECK (created_at IS strftime('%Y-%m-%dT%H:%M:%SZ', created_at))
);
CREATE INDEX idx_gpose_booth_examples_booth ON gpose_booth_examples(booth_id);
PRAGMA user_version = 82;
