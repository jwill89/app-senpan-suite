package main

import (
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"app-suite/internal/store"
)

// empty is each table the seed leaves empty, and why.
var empty = map[string]string{
	"discord_invites": "an invite is sent to one person and is gone within a day",
	"mcdf_files":      "the MCDF library is kept in the owner's OneDrive",
	"mcdf_folders":    "as mcdf_files",
	"mcdf_links":      "as mcdf_files",
	"mcdf_uploads":    "as mcdf_files",
	"user_discord":    "an account is linked by signing in to Discord",
	"user_passkeys":   "a passkey belongs to a device",
	"user_tokens":     "a token is made when the plugin is set up",
}

func newFolder(t *testing.T) (db string, run func() (result, error)) {
	t.Helper()
	dir := filepath.Join(t.TempDir(), "devdata")
	db = filepath.Join(dir, "database.sqlite")
	return db, func() (result, error) {
		return seed(t.Context(), db, filepath.Join(dir, "webroot"), filepath.Join(dir, "seal.key"), "made-up-password", time.Now())
	}
}

// The seed fills a database that isn't there yet. Every table but those with a reason has
// something in it: a page a new table is for is one the seed should fill too. A second run
// is refused and changes nothing.
func TestSeed(t *testing.T) {
	path, run := newFolder(t)
	made, err := run()
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(made.festival, "lantern-garden") || made.form == "" {
		t.Errorf("made %+v", made)
	}

	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	tables, err := tableNames(t.Context(), db)
	if err != nil {
		t.Fatal(err)
	}
	for _, table := range tables {
		var n int
		if err := db.QueryRowContext(t.Context(), `SELECT count(*) FROM "`+table+`"`).Scan(&n); err != nil {
			t.Fatal(err)
		}
		if why, left := empty[table]; left != (n == 0) {
			t.Errorf("%s holds %d rows (left empty because: %q)", table, n, why)
		}
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}

	before, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := run(); err == nil || !strings.Contains(err.Error(), "has something in it already") {
		t.Errorf("a second run: %v, want it refused", err)
	}
	after, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if string(after) != string(before) {
		t.Error("the refused run changed the database")
	}
}

// A database the server has made and nobody has used yet is filled too, and one that can't
// be read isn't touched.
func TestSeedTakesANewDatabase(t *testing.T) {
	path, run := newFolder(t)
	if err := os.MkdirAll(filepath.Dir(path), 0o750); err != nil {
		t.Fatal(err)
	}
	st, err := store.New(t.Context(), path, nil)
	if err := errors.Join(err, st.Close()); err != nil {
		t.Fatal(err)
	}
	if _, err := run(); err != nil {
		t.Errorf("a database with nothing in it: %v", err)
	}

	other, run := newFolder(t)
	if err := os.MkdirAll(filepath.Dir(other), 0o750); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(other, []byte("not a database, and long enough to be told from one"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := run(); err == nil {
		t.Error("a file that is no database was filled")
	}
}
