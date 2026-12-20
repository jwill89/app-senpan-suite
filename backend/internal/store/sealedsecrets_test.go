package store

import (
	"bytes"
	"database/sql"
	"os"
	"path/filepath"
	"testing"

	"app-suite/internal/auth"
	"app-suite/internal/seal"
	"app-suite/internal/store/migrations"
)

// plainDatabase builds a database at the version before migration 95, then the given
// rows.
func plainDatabase(t *testing.T, rows ...string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "v94.db")
	db := rawDB(t, path)
	p, err := provider(db, nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := p.UpTo(t.Context(), migrations.SealedSecrets-1); err != nil {
		t.Fatal(err)
	}
	for _, q := range rows {
		if _, err := db.ExecContext(t.Context(), q); err != nil {
			t.Fatalf("%s: %v", q, err)
		}
	}
	_ = db.Close()
	return path
}

func newSealer(t *testing.T) *seal.Sealer {
	t.Helper()
	s, err := seal.New(seal.NewKey())
	if err != nil {
		t.Fatal(err)
	}
	return s
}

// plainSecrets are rows holding every kind of secret as earlier releases kept it, each
// marked, beside rows that hold none.
var plainSecrets = []string{
	`INSERT INTO announcement_types (id, name, webhook_url) VALUES (1, 'News', 'https://discord.test/MARK-announcement'), (2, 'Quiet', '')`,
	`INSERT INTO festival_maps (id, title) VALUES (1, 'map')`,
	`INSERT INTO ema_boards (id, festival_map_id) VALUES (1, 1)`,
	`INSERT INTO ema_windows (id, board_id, start_at, end_at, webhook_url) VALUES (3, 1, '2026-06-13T20:00:00Z', '2026-06-13T21:00:00Z', 'https://discord.test/MARK-ema')`,
	`INSERT INTO gpose_booths (id, title, mode, webhook_url) VALUES (4, 'Booth', 'basic', 'https://discord.test/MARK-gpose')`,
	`INSERT INTO garapons (id, title) VALUES (1, 'Drum')`,
	`INSERT INTO garapon_players (id, garapon_id, token, player_name, max_draws) VALUES (5, 1, 'MARK-drawing-link', 'Aria Ashwood', 1)`,
	`INSERT INTO settings (key, value) VALUES ('app_title', 'Senpan'), ('affiliate_webhook_url', 'https://discord.test/MARK-affiliate'),
		('tearoom_webhook_url', 'https://discord.test/MARK-tearoom'), ('discord_webhook_url_yaoi', 'https://discord.test/MARK-club'),
		('google_fonts_api_key', 'MARK-fonts'), ('font_url_secret', 'MARK-font-links'), ('discord_webhook_url_yuri', '')`,
}

// Migration 95 seals every secret under the key, each for its own row, and leaves what
// isn't one alone. The file holds none of them afterwards: neither the pages the update
// freed nor the WAL.
func TestMigrationSealsTheSecrets(t *testing.T) {
	path := plainDatabase(t, plainSecrets...)
	sealer := newSealer(t)
	s, err := New(t.Context(), path, sealer)
	if err != nil {
		t.Fatal(err)
	}
	one := func(query string) string {
		t.Helper()
		var v string
		if err := s.read.QueryRowContext(t.Context(), query).Scan(&v); err != nil {
			t.Fatalf("%s: %v", query, err)
		}
		return v
	}
	for _, c := range []struct {
		query   string
		purpose seal.Purpose
		want    string
	}{
		{`SELECT webhook_sealed FROM announcement_types WHERE id = 1`, seal.AnnouncementWebhook(1), "https://discord.test/MARK-announcement"},
		{`SELECT webhook_sealed FROM announcement_types WHERE id = 2`, seal.AnnouncementWebhook(2), ""},
		{`SELECT webhook_sealed FROM ema_windows WHERE id = 3`, seal.EmaWebhook(3), "https://discord.test/MARK-ema"},
		{`SELECT webhook_sealed FROM gpose_booths WHERE id = 4`, seal.GposeWebhook(4), "https://discord.test/MARK-gpose"},
		{`SELECT token_sealed FROM garapon_players WHERE id = 5`, seal.DrawingLink(5), "MARK-drawing-link"},
		{`SELECT value FROM settings WHERE key = 'affiliate_webhook_url'`, seal.Setting("affiliate_webhook_url"), "https://discord.test/MARK-affiliate"},
		{`SELECT value FROM settings WHERE key = 'tearoom_webhook_url'`, seal.Setting("tearoom_webhook_url"), "https://discord.test/MARK-tearoom"},
		{`SELECT value FROM settings WHERE key = 'discord_webhook_url_yaoi'`, seal.Setting("discord_webhook_url_yaoi"), "https://discord.test/MARK-club"},
		{`SELECT value FROM settings WHERE key = 'discord_webhook_url_yuri'`, seal.Setting("discord_webhook_url_yuri"), ""},
		{`SELECT value FROM settings WHERE key = 'google_fonts_api_key'`, seal.Setting("google_fonts_api_key"), "MARK-fonts"},
		{`SELECT value FROM settings WHERE key = 'font_url_secret'`, seal.Setting("font_url_secret"), "MARK-font-links"},
	} {
		if got, err := sealer.Read(one(c.query), c.purpose); err != nil || got != c.want {
			t.Errorf("%s opens as %q (%v), want %q", c.query, got, err, c.want)
		}
	}
	if got := one(`SELECT token_hash FROM garapon_players WHERE id = 5`); got != auth.HashToken("MARK-drawing-link") {
		t.Errorf("the drawing link is looked up by %q, want its hash", got)
	}
	if got := one(`SELECT value FROM settings WHERE key = 'app_title'`); got != "Senpan" {
		t.Errorf("app_title = %q, want it as it was", got)
	}

	for _, file := range []string{path, path + "-wal"} {
		raw, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		if bytes.Contains(raw, []byte("MARK-")) {
			t.Errorf("%s still holds a secret as it was typed", filepath.Base(file))
		}
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	// Sealed once, it opens without a key, as the admin command does.
	again, err := New(t.Context(), path, nil)
	if err != nil {
		t.Fatalf("opening the sealed database without a key: %v", err)
	}
	if err := again.Close(); err != nil {
		t.Fatal(err)
	}
}

// Without a key, a database holding a secret is refused and stays as it was; one that
// holds none needs no key.
func TestMigrationNeedsTheKeyOnlyForSecrets(t *testing.T) {
	for name, row := range map[string]string{
		"a webhook":      plainSecrets[0],
		"a drawing link": `INSERT INTO garapon_players (garapon_id, token, player_name, max_draws) SELECT id, 'MARK', 'Aria Ashwood', 1 FROM garapons`,
		"a setting":      `INSERT INTO settings (key, value) VALUES ('google_fonts_api_key', 'MARK')`,
	} {
		path := plainDatabase(t, plainSecrets[5], row)
		if s, err := New(t.Context(), path, nil); err == nil {
			_ = s.Close()
			t.Errorf("%s: migrated without a key", name)
		}
		db := rawDB(t, path)
		var version int
		if err := db.QueryRowContext(t.Context(), `PRAGMA user_version`).Scan(&version); err != nil {
			t.Fatal(err)
		}
		if version != migrations.SealedSecrets-1 || !hasColumn(t, db, "announcement_types", "webhook_url") {
			t.Errorf("%s: the refused migration left the database at v%d, changed", name, version)
		}
		_ = db.Close()
	}

	s, err := New(t.Context(), plainDatabase(t, plainSecrets[5]), nil)
	if err != nil {
		t.Fatalf("a database with no secret: %v", err)
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
}

func hasColumn(t *testing.T, db *sql.DB, table, column string) bool {
	t.Helper()
	var n int
	if err := db.QueryRowContext(t.Context(), `SELECT COUNT(*) FROM pragma_table_info(?) WHERE name = ?`, table, column).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n == 1
}
