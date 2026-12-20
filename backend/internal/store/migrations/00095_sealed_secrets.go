package migrations

import (
	"context"
	"database/sql"
	"errors"
	"fmt"

	"app-suite/internal/auth"
	"app-suite/internal/seal"
)

// SealedSecrets is the version of the migration that seals the secrets earlier releases
// kept as they were typed. The store rewrites the file after it (store.migrate), since
// the pages they were on keep them until then.
const SealedSecrets = 95

// errNoSealKey stops migration 95 on a database that holds secrets when there is no key
// to seal them under, leaving it as it was.
var errNoSealKey = errors.New("this database holds webhooks, keys or drawing links to seal, and there is no seal key: " +
	"start the server once with APPSUITE_SEAL_KEY (or, in development, -seal-key-file)")

// sealSecrets is migration 95. The Discord webhooks (of announcement types, ema days,
// gpose booths, affiliates, tea rooms and book clubs), the Google Fonts API key and the
// key font links are made with are sealed (internal/seal) where they are, their columns renamed to say so. A garapon's
// drawing links, which spend draws, are kept as the hash they are looked up by and
// sealed for staff to copy, as form and upload links are. sealer is nil without a key,
// which only a database holding none of these does without.
func sealSecrets(sealer *seal.Sealer) func(ctx context.Context, tx *sql.Tx) error {
	return func(ctx context.Context, tx *sql.Tx) error {
		for _, q := range []string{
			`ALTER TABLE announcement_types RENAME COLUMN webhook_url TO webhook_sealed`,
			`ALTER TABLE ema_windows RENAME COLUMN webhook_url TO webhook_sealed`,
			`ALTER TABLE gpose_booths RENAME COLUMN webhook_url TO webhook_sealed`,
			`ALTER TABLE garapon_players RENAME COLUMN token TO token_hash`,
			`ALTER TABLE garapon_players ADD COLUMN token_sealed TEXT NOT NULL DEFAULT ''`,
			`DROP INDEX idx_garapon_players_token`, // the column's UNIQUE has an index of its own
		} {
			if _, err := tx.ExecContext(ctx, q); err != nil {
				return err
			}
		}
		for _, t := range []struct {
			read, write string
			purpose     func(id int64) seal.Purpose
		}{
			{
				`SELECT id, webhook_sealed FROM announcement_types WHERE webhook_sealed != ''`,
				`UPDATE announcement_types SET webhook_sealed = ? WHERE id = ?`, seal.AnnouncementWebhook,
			},
			{
				`SELECT id, webhook_sealed FROM ema_windows WHERE webhook_sealed != ''`,
				`UPDATE ema_windows SET webhook_sealed = ? WHERE id = ?`, seal.EmaWebhook,
			},
			{
				`SELECT id, webhook_sealed FROM gpose_booths WHERE webhook_sealed != ''`,
				`UPDATE gpose_booths SET webhook_sealed = ? WHERE id = ?`, seal.GposeWebhook,
			},
		} {
			secrets, err := readSecrets[int64](ctx, tx, t.read)
			if err != nil {
				return err
			}
			for id, plain := range secrets {
				if sealer == nil {
					return errNoSealKey
				}
				if _, err := tx.ExecContext(ctx, t.write, sealer.Seal(plain, t.purpose(id)), id); err != nil {
					return err
				}
			}
		}
		links, err := readSecrets[int64](ctx, tx, `SELECT id, token_hash FROM garapon_players`)
		if err != nil {
			return err
		}
		for id, token := range links {
			if sealer == nil {
				return errNoSealKey
			}
			if _, err := tx.ExecContext(ctx, `UPDATE garapon_players SET token_hash = ?, token_sealed = ? WHERE id = ?`,
				auth.HashToken(token), sealer.Seal(token, seal.DrawingLink(id)), id); err != nil {
				return err
			}
		}
		settings, err := readSecrets[string](ctx, tx, `SELECT key, value FROM settings WHERE value != '' AND
			(key IN ('affiliate_webhook_url', 'tearoom_webhook_url', 'google_fonts_api_key', 'font_url_secret') OR key GLOB 'discord_webhook_url_*')`)
		if err != nil {
			return err
		}
		for key, plain := range settings {
			if sealer == nil {
				return errNoSealKey
			}
			if _, err := tx.ExecContext(ctx, `UPDATE settings SET value = ? WHERE key = ?`, sealer.Seal(plain, seal.Setting(key)), key); err != nil {
				return err
			}
		}
		_, err = tx.ExecContext(ctx, fmt.Sprintf(`PRAGMA user_version = %d`, SealedSecrets))
		return err
	}
}

// readSecrets is the rows of query, each a row's key and its secret, read whole: the
// transaction's one connection can't write while a query is open on it.
func readSecrets[K comparable](ctx context.Context, tx *sql.Tx, query string) (map[K]string, error) {
	rows, err := tx.QueryContext(ctx, query)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	secrets := map[K]string{}
	for rows.Next() {
		var key K
		var plain string
		if err := rows.Scan(&key, &plain); err != nil {
			return nil, err
		}
		secrets[key] = plain
	}
	return secrets, rows.Err()
}
