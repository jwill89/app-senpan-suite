package store

import (
	"bytes"
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"testing"
)

// secretColumn is a column whose name says it may hold something that lets its reader in.
var secretColumn = regexp.MustCompile(`token|secret|key|hash|webhook|password|sealed|session|credential|link|discord|share`)

// notSecret are the columns secretColumn matches that a copy keeps, each with why.
var notSecret = map[string]string{
	"affiliates.discord_link":          "a venue's public invite, shown on its card",
	"affiliates.carrd_link":            "a venue's public page",
	"ema_boards.discord_link":          "the artist's public invite, shown on the board",
	"history.by_token":                 "a yes or no",
	"forms.link_generation":            "how many links the form has had",
	"mcdf_files.link_id":               "which link a file came through, by number",
	"mcdf_files.link_label":            "that link's name",
	"mcdf_uploads.link_id":             "which link an upload came through, by number",
	"mcdf_folders.share_permission_id": "names a share to the account that made it, and opens nothing",
	"mcdf_folders.share_missing":       "a yes or no",
	"settings.key":                     "the settings' names; their values are checked by the marks",
	"stamp_rally_stamps.password":      "the word a stall gives out at its festival, which staff need to see",
	"styles.tokens":                    "a theme's colors",
	"tea_rooms.hashtags":               "words shown on a tea room's card",
	"user_discord.linked_at":           "a date",
	"users.password_epoch":             "counts password changes",
}

// liveRows are rows as the live database holds them, every secret marked.
var liveRows = []string{
	`INSERT INTO users (id, username, password_hash, is_active) VALUES (1, 'aria', 'MARK-password', 1), (2, 'bram', 'MARK-password', 1)`,
	`INSERT INTO sessions (token, data, expiry) VALUES ('MARK-session', 'MARK-session-data', 1)`,
	`INSERT INTO user_tokens (user_id, token_hash, token_prefix) VALUES (1, 'MARK-token', 'MARK-prefix')`,
	`INSERT INTO user_passkeys (user_id, credential_id, credential) VALUES (1, 'MARK-credential-id', 'MARK-credential')`,
	`INSERT INTO user_discord (user_id, discord_id, username) VALUES (1, 'MARK-discord', 'MARK-discord-name')`,
	`INSERT INTO discord_invites (token_hash, kind, expires_at) VALUES ('MARK-invite', 'register', '2026-06-13T20:00:00Z')`,
	`INSERT INTO settings (key, value) VALUES ('app_title', 'Senpan'), ('affiliate_webhook_url', 'MARK-affiliate'),
		('tearoom_webhook_url', 'MARK-tearoom'), ('discord_webhook_url_yaoi', 'MARK-club'), ('discord_webhook_url_new', 'MARK-club'),
		('google_fonts_api_key', 'MARK-fonts'), ('font_url_secret', 'MARK-font-links')`,
	`INSERT INTO announcement_types (name, webhook_sealed) VALUES ('News', 'MARK-announcement')`,
	`INSERT INTO festival_maps (id, title) VALUES (1, 'map')`,
	`INSERT INTO ema_boards (id, festival_map_id) VALUES (1, 1)`,
	`INSERT INTO ema_windows (board_id, start_at, end_at, webhook_sealed) VALUES (1, '2026-06-13T20:00:00Z', '2026-06-13T21:00:00Z', 'MARK-ema')`,
	`INSERT INTO gpose_booths (id, title, mode, webhook_sealed) VALUES (1, 'Booth', 'basic', 'MARK-gpose')`,
	`INSERT INTO gpose_signups (booth_id, type_name, character_name, world, photo_token, photo_type, photo_expires_at)
		VALUES (1, 'Solo', 'Aria Ashwood', 'Siren', 'MARK-photo', 'image/png', '2026-06-13T20:00:00Z')`,
	`INSERT INTO garapons (id, title) VALUES (1, 'Drum')`,
	`INSERT INTO garapon_players (garapon_id, token_hash, token_sealed, player_name) VALUES (1, 'MARK-a', 'MARK-a', 'Aria Ashwood'), (1, 'MARK-b', 'MARK-b', 'Bram Birch')`,
	`INSERT INTO stamp_rallies (id, title) VALUES (1, 'Rally')`,
	`INSERT INTO stamp_rally_cards (rally_id, token, participant_name) VALUES (1, 'MARK-a', 'Aria Ashwood'), (1, 'MARK-b', 'Bram Birch')`,
	`INSERT INTO forms (title, link_hash, link_sealed) VALUES ('Applications', 'MARK-form', 'MARK-form')`,
	`INSERT INTO mcdf_folders (id, name, item_id, share_sealed) VALUES (1, 'Casual', 'folder-1', 'MARK-share')`,
	`INSERT INTO mcdf_links (id, folder_id, label, token_hash, token_sealed) VALUES (1, 1, 'Staff', 'MARK-a', 'MARK-a'), (2, 1, 'Models', 'MARK-b', 'MARK-b')`,
	`INSERT INTO mcdf_uploads (folder_id, link_id, file_name, file_modified, bytes, session) VALUES (1, 1, 'look.mcdf', 1, 1, 'MARK-upload')`,
	`INSERT INTO onedrive (id, token) VALUES (1, 'MARK-onedrive') ON CONFLICT (id) DO UPDATE SET token = excluded.token`,
}

// A copy of the live database leaves the host with none of its secrets, and with what
// people wrote in it. A new column that looks like it holds one has to be cleared, with a
// row here that shows it is, or named in notSecret.
func TestLiveCopyIsBlanked(t *testing.T) {
	blank, err := os.ReadFile(filepath.Join("..", "..", "..", "scripts", "blank-live-copy.sql"))
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(t.TempDir(), "live.db")
	s, err := New(t.Context(), path, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	db := rawDB(t, path)
	exec := func(statements ...string) {
		t.Helper()
		for _, q := range statements {
			if _, err := db.ExecContext(t.Context(), q); err != nil {
				t.Fatalf("%s: %v", q, err)
			}
		}
	}
	count := func(query string) int {
		t.Helper()
		var n int
		if err := db.QueryRowContext(t.Context(), query).Scan(&n); err != nil {
			t.Fatalf("%s: %v", query, err)
		}
		return n
	}
	exec(liveRows...)

	rows, err := db.QueryContext(t.Context(), `SELECT m.name, c.name FROM sqlite_schema m, pragma_table_info(m.name) c
		WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%' AND m.name != 'goose_db_version'`)
	if err != nil {
		t.Fatal(err)
	}
	unused := maps.Clone(notSecret)
	var secrets []string
	for rows.Next() {
		var table, column string
		if err := rows.Scan(&table, &column); err != nil {
			t.Fatal(err)
		}
		name := table + "." + column
		delete(unused, name)
		if _, kept := notSecret[name]; kept || !secretColumn.MatchString(column) {
			continue
		}
		secrets = append(secrets, `SELECT count(*) FROM "`+table+`" WHERE "`+column+`" LIKE 'MARK-%'`)
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	if len(unused) > 0 {
		t.Errorf("notSecret names columns there are none of: %v", slices.Sorted(maps.Keys(unused)))
	}
	for _, q := range secrets {
		if count(q) == 0 {
			t.Errorf("no row shows whether this is cleared: %s", q)
		}
	}

	// As Copy-LiveDatabase runs it.
	exec("PRAGMA foreign_keys = OFF", "PRAGMA secure_delete = ON", "BEGIN", string(blank), "COMMIT", "VACUUM")

	for _, q := range secrets {
		if count(q) != 0 {
			t.Errorf("not cleared: %s", q)
		}
	}
	for table, want := range map[string]int{"users": 2, "garapon_players": 2, "stamp_rally_cards": 2, "forms": 1, "mcdf_links": 2, "gpose_signups": 1} {
		if got := count("SELECT count(*) FROM " + table); got != want {
			t.Errorf("%s holds %d rows afterwards, want %d", table, got, want)
		}
	}
	if got := count("SELECT count(*) FROM settings WHERE key = 'app_title'"); got != 1 {
		t.Error("the app's title went with the secrets")
	}
	if got := count("SELECT count(*) FROM pragma_foreign_key_check"); got != 0 {
		t.Errorf("%d rows point at one that is gone", got)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(raw, []byte("MARK-")) {
		t.Error("the copy still holds a secret")
	}
}
