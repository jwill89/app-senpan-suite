-- +goose Up
-- The MCDF library (Atelier Yao -> MCDF Library): the MCDFs people send through a
-- folder's upload link are kept in the owner's OneDrive, in the app's folder there
-- (Apps/Senpan/<folder>/<name>.mcdf, its screenshot beside it). The app keeps the
-- record of each and none of the file, save a thumbnail of the screenshot in the data
-- folder (mcdf-thumbs/).

-- The connection to the owner's OneDrive: one row. token is the Microsoft refresh
-- token sealed under the host's seal key, NULL while nobody is connected. drive_id is
-- the OneDrive the library is in, kept after a disconnection so a connection to
-- another drive is refused while folders are recorded; folder_id is the app's folder
-- in it. full_access is whether the owner granted Files.ReadWrite (a delete past the
-- recycle bin, and the free space). checked_at, free_bytes and error are the daily
-- check's last outcome: error is why it last stopped, in words for the page.
CREATE TABLE onedrive (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  token TEXT,
  connected_at DATETIME CHECK (connected_at IS strftime('%Y-%m-%dT%H:%M:%SZ', connected_at)),
  connected_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  drive_id TEXT NOT NULL DEFAULT '',
  folder_id TEXT NOT NULL DEFAULT '',
  full_access INTEGER NOT NULL DEFAULT 0 CHECK (full_access IN (0, 1)),
  checked_at DATETIME CHECK (checked_at IS strftime('%Y-%m-%dT%H:%M:%SZ', checked_at)),
  free_bytes INTEGER,
  error TEXT NOT NULL DEFAULT ''
);
INSERT INTO onedrive (id) VALUES (1);

-- A folder of the library, named as it is in OneDrive (item_id). share_sealed is its
-- view-only link, sealed ('' for none), and share_permission_id that link's
-- permission at Microsoft, which deleting ends the link; share_missing is 1 when the
-- daily check found the link removed by hand in OneDrive.
CREATE TABLE mcdf_folders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  item_id TEXT NOT NULL UNIQUE,
  share_sealed TEXT NOT NULL DEFAULT '',
  share_permission_id TEXT NOT NULL DEFAULT '',
  share_missing INTEGER NOT NULL DEFAULT 0 CHECK (share_missing IN (0, 1)),
  created_at DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')) CHECK (created_at IS strftime('%Y-%m-%dT%H:%M:%SZ', created_at))
);
CREATE UNIQUE INDEX idx_mcdf_folders_name ON mcdf_folders(name COLLATE NOCASE);

-- A folder's upload link (/u/<token>), kept as its SHA-256 (token_hash, for the
-- lookup) and sealed (token_sealed, so staff can copy it again). label says whose it
-- is; uploads_open 0 pauses it: no new upload starts and no piece is taken.
CREATE TABLE mcdf_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  folder_id INTEGER NOT NULL REFERENCES mcdf_folders(id) ON DELETE CASCADE,
  label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 100),
  token_hash TEXT NOT NULL UNIQUE,
  token_sealed TEXT NOT NULL,
  uploads_open INTEGER NOT NULL DEFAULT 1 CHECK (uploads_open IN (0, 1)),
  created_at DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')) CHECK (created_at IS strftime('%Y-%m-%dT%H:%M:%SZ', created_at)),
  last_used_at DATETIME CHECK (last_used_at IS strftime('%Y-%m-%dT%H:%M:%SZ', last_used_at))
);
CREATE INDEX idx_mcdf_links_folder ON mcdf_links(folder_id);

-- An upload under way, through a link, into its folder. file_name, file_modified (the
-- browser's last-modified time, in milliseconds) and bytes are the file chosen, which
-- the same file chosen again carries on. session is the Graph upload session's
-- address, sealed: it is a key to write the file. received is how much OneDrive has;
-- file_id and item_name are the file it made, and the name it gave it, once the last
-- piece is in. Revoking the link, or deleting the folder, ends it.
CREATE TABLE mcdf_uploads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  folder_id INTEGER NOT NULL REFERENCES mcdf_folders(id) ON DELETE CASCADE,
  link_id INTEGER NOT NULL REFERENCES mcdf_links(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  file_modified INTEGER NOT NULL,
  bytes INTEGER NOT NULL CHECK (bytes > 0),
  session TEXT NOT NULL,
  received INTEGER NOT NULL DEFAULT 0 CHECK (received >= 0 AND received <= bytes),
  file_id TEXT NOT NULL DEFAULT '',
  item_name TEXT NOT NULL DEFAULT '',
  started_at DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')) CHECK (started_at IS strftime('%Y-%m-%dT%H:%M:%SZ', started_at)),
  updated_at DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')) CHECK (updated_at IS strftime('%Y-%m-%dT%H:%M:%SZ', updated_at))
);
CREATE INDEX idx_mcdf_uploads_link ON mcdf_uploads(link_id);
CREATE INDEX idx_mcdf_uploads_folder ON mcdf_uploads(folder_id);
CREATE INDEX idx_mcdf_uploads_updated ON mcdf_uploads(updated_at);

-- An MCDF in the library: name is its name in OneDrive without .mcdf, which its
-- screenshot shares (with screenshot_type's extension). link_label keeps the label of
-- the link it came through after the link is revoked. thumbnail names the screenshot's
-- thumbnail under the data folder's mcdf-thumbs/ ('' while there is none).
CREATE TABLE mcdf_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  folder_id INTEGER NOT NULL REFERENCES mcdf_folders(id) ON DELETE CASCADE,
  link_id INTEGER REFERENCES mcdf_links(id) ON DELETE SET NULL,
  link_label TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  mcdf_item_id TEXT NOT NULL UNIQUE,
  mcdf_bytes INTEGER NOT NULL CHECK (mcdf_bytes >= 0),
  screenshot_item_id TEXT NOT NULL DEFAULT '',
  screenshot_bytes INTEGER NOT NULL DEFAULT 0 CHECK (screenshot_bytes >= 0),
  screenshot_type TEXT NOT NULL DEFAULT '',
  thumbnail TEXT NOT NULL DEFAULT '',
  comment TEXT NOT NULL DEFAULT '' CHECK (length(comment) <= 2000),
  uploaded_at DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')) CHECK (uploaded_at IS strftime('%Y-%m-%dT%H:%M:%SZ', uploaded_at))
);
CREATE INDEX idx_mcdf_files_folder ON mcdf_files(folder_id, uploaded_at);
CREATE INDEX idx_mcdf_files_link ON mcdf_files(link_id);
PRAGMA user_version = 94;
