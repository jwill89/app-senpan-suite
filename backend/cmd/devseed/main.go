// Command devseed fills a new local database and data folder with a made-up venue: a
// festival with its stalls, games and sign-ups, bingo cards, raffles, tea rooms and the
// rest, so every page has something on it and no copy of the live data is needed. It is
// for development and a program of its own: no release holds it.
package main

import (
	"context"
	"crypto/rand"
	"database/sql"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"time"

	"app-suite/internal/auth"
	"app-suite/internal/live"
	"app-suite/internal/seal"
	"app-suite/internal/server"
	"app-suite/internal/store"
)

// adminName is the account to sign in with.
const adminName = "dev"

func main() {
	dbPath := flag.String("db", "../devdata/database.sqlite", "the database to fill, made when missing")
	dataDir := flag.String("data", "../devdata/webroot", "the data folder to fill, made when missing")
	keyFile := flag.String("seal-key-file", "../devdata/seal.key", "the development server's seal key, made when missing")
	flag.Parse()
	slog.SetDefault(slog.New(slog.DiscardHandler))

	password := rand.Text()
	made, err := seed(context.Background(), *dbPath, *dataDir, *keyFile, password, time.Now())
	if err != nil {
		fmt.Fprintln(os.Stderr, "devseed:", err)
		os.Exit(1)
	}
	fmt.Printf(`Filled %s.

Run task dev, then sign in at http://localhost:5173/admin/login
  username  %s, an admin, or %s, who runs the festival
  password  %s
For another password later: go run . admin -db %s %s

The festival:          http://localhost:5173/festival-maps/%s
A form as a visitor:   http://localhost:8080%s
`, *dbPath, adminName, staffName, password, *dbPath, adminName, made.festival, made.form)
}

// seed fills the database at dbPath and the data folder through the server's own API, so
// what it makes is what the pages would. A database with anything in it is refused before
// it is changed.
func seed(ctx context.Context, dbPath, dataDir, keyFile, password string, now time.Time) (made result, err error) {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	table, err := filled(ctx, dbPath)
	if err != nil {
		return result{}, err
	}
	if table != "" {
		return result{}, fmt.Errorf("%s has something in it already (%s): move or delete that file first", dbPath, table)
	}
	for _, dir := range []string{filepath.Dir(dbPath), filepath.Dir(keyFile), dataDir} {
		if err := os.MkdirAll(dir, 0o750); err != nil {
			return result{}, err
		}
	}
	sealer, err := seal.FromFile(keyFile)
	if err != nil {
		return result{}, err
	}
	st, err := store.New(ctx, dbPath, sealer)
	if err != nil {
		return result{}, err
	}
	defer func() { err = errors.Join(err, st.Close()) }()
	hash, err := auth.Hash(password)
	if err != nil {
		return result{}, err
	}
	if _, err := st.MakeAdmin(ctx, adminName, hash); err != nil {
		return result{}, err
	}

	hub := live.New()
	defer hub.Close()
	srv := server.New(ctx, st, hub, dataDir, nil)
	srv.SetSealer(sealer)
	srv.SetWebhookPolicy("", true) // nothing here is ever posted
	s := newSeeder(ctx, srv, now)
	made = s.run(password)
	return made, s.err
}

// madeByMigrations are the tables a new database has rows in.
var madeByMigrations = map[string]bool{"goose_db_version": true, "onedrive": true, "pattern_categories": true, "settings": true}

// filled names a table of the database at path that holds something, or none. A missing
// file holds nothing. It is read as it is, before the server's code migrates it.
func filled(ctx context.Context, path string) (table string, err error) {
	if _, err := os.Stat(path); errors.Is(err, os.ErrNotExist) {
		return "", nil
	}
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return "", err
	}
	defer func() { err = errors.Join(err, db.Close()) }()
	tables, err := tableNames(ctx, db)
	if err != nil {
		return "", err
	}
	for _, t := range tables {
		var some bool
		if err := db.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM "`+t+`")`).Scan(&some); err != nil {
			return "", err
		}
		if some {
			return t, nil
		}
	}
	return "", nil
}

// tableNames are the tables that hold what people made.
func tableNames(ctx context.Context, db *sql.DB) ([]string, error) {
	rows, err := db.QueryContext(ctx, `SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	var out []string
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			return nil, err
		}
		if !madeByMigrations[name] {
			out = append(out, name)
		}
	}
	return out, rows.Err()
}
