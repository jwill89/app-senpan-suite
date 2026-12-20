package media

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"

	"app-suite/internal/db"
	"app-suite/internal/seal"
	"app-suite/internal/store"
)

type storeSettings struct {
	st     *store.Store
	sealer func() *seal.Sealer
}

// StoreSettings is the settings table of st as the Settings the fonts keep their
// metadata in. The key their links are made with is kept sealed under sealer's key
// (internal/seal); sealer answers nil on a server without one, which then keeps none.
func StoreSettings(st *store.Store, sealer func() *seal.Sealer) Settings {
	return storeSettings{st, sealer}
}

// errNoSealKey is why a server without a seal key keeps no font link key.
var errNoSealKey = errors.New("the server has no seal key to keep it under (APPSUITE_SEAL_KEY)")

func (s storeSettings) Get(ctx context.Context, key string) (string, error) {
	v, err := db.New(s.st.ReadDB()).GetSetting(ctx, key)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	if err != nil || key != settingSecret {
		return v, err
	}
	// One this server's key can't open counts as none, so a new one is made in its place.
	plain, err := s.sealer().Read(v, seal.Setting(key))
	if err != nil {
		slog.WarnContext(ctx, "the font link key can't be opened with this server's seal key; font links will change")
	}
	return plain, nil
}

func (s storeSettings) Set(ctx context.Context, key, value string) error {
	if key == settingSecret {
		sealer := s.sealer()
		if sealer == nil {
			return errNoSealKey
		}
		value = sealer.Seal(value, seal.Setting(key))
	}
	return db.New(s.st.DB()).SetSetting(ctx, db.SetSettingParams{Key: key, Value: value})
}
