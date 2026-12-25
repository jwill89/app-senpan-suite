package api

import (
	"context"
	"database/sql"
	"errors"
	"strings"

	"github.com/danielgtaylor/huma/v2"

	"app-suite/internal/db"
	"app-suite/internal/seal"
)

// The secrets staff type and read back (webhooks, the Google Fonts API key) and the
// drawing links are sealed under the host's key before they are saved (internal/seal),
// and opened where they are used or shown.

// sealer is the sealer on the host's key, nil without one.
func (h handlers) sealer() *seal.Sealer {
	if h.Sealer == nil {
		return nil
	}
	return h.Sealer()
}

// sealed is plain as its column keeps it, "" for none. Without the host's key a secret
// can't be saved, and the 500 says so.
func (h handlers) sealed(plain string, purpose seal.Purpose) (string, error) {
	if plain == "" {
		return "", nil
	}
	sealer := h.sealer()
	if sealer == nil {
		h.Logger.Warn("a secret was to be saved, but the server has no seal key", "secret", purpose)
		return "", huma.Error500InternalServerError("This server can't save that: it has no seal key (APPSUITE_SEAL_KEY).")
	}
	return sealer.Seal(plain, purpose), nil
}

// opened is the secret column holds, "" for none. One sealed under another key (a
// database that came from another host) reads as none too, with a warning.
func (h handlers) opened(column string, purpose seal.Purpose) string {
	plain, err := h.sealer().Read(column, purpose)
	if err != nil {
		h.Logger.Warn("a sealed secret can't be opened with this server's key", "secret", purpose)
	}
	return plain
}

// secretSetting is the secret the setting key holds, "" for none.
func (h handlers) secretSetting(ctx context.Context, key string) (string, error) {
	column, err := h.read().GetSetting(ctx, key)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	return h.opened(column, seal.Setting(key)), nil
}

// setSecretSetting saves the secret plain as the setting key with q, "" to clear it.
// setSecret saves one with its entry in the history.
func (h handlers) setSecretSetting(ctx context.Context, q *db.Queries, key, plain string) error {
	column, err := h.sealed(strings.TrimSpace(plain), seal.Setting(key))
	if err != nil {
		return err
	}
	return q.SetSetting(ctx, db.SetSettingParams{Key: key, Value: column})
}
