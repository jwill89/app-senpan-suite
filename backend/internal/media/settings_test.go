package media

import (
	"bytes"
	"strings"
	"testing"

	"app-suite/internal/seal"
	"app-suite/internal/store/storetest"
)

// The key font links are made with is kept sealed: the same one comes back after a
// restart, and the settings hold nothing it can be read from. Under another seal key a
// new one takes its place, and without one it isn't kept at all.
func TestFontLinkKeyIsKeptSealed(t *testing.T) {
	st := storetest.Open(t)
	sealer := func() *seal.Sealer {
		s, err := seal.New(seal.NewKey())
		if err != nil {
			t.Fatal(err)
		}
		return s
	}
	mine, other := sealer(), sealer()
	secret := func(s *seal.Sealer) []byte {
		t.Helper()
		b, err := NewFonts(t.TempDir(), StoreSettings(st, func() *seal.Sealer { return s })).Secret(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		return b
	}

	unkept := secret(nil)
	if stored, err := st.GetSetting(t.Context(), settingSecret); err != nil || stored != "" {
		t.Errorf("without a seal key the settings hold %q (%v), want nothing", stored, err)
	}
	first := secret(mine)
	if bytes.Equal(first, unkept) {
		t.Error("a key that wasn't kept came back")
	}
	if again := secret(mine); !bytes.Equal(again, first) {
		t.Error("the key changed at a restart")
	}
	stored, err := st.GetSetting(t.Context(), settingSecret)
	if err != nil {
		t.Fatal(err)
	}
	if plain, err := mine.Open(stored, seal.Setting(settingSecret)); err != nil || len(plain) != 64 || strings.Contains(stored, plain) {
		t.Errorf("the stored key doesn't open as one (%v)", err)
	}
	if replaced := secret(other); bytes.Equal(replaced, first) {
		t.Error("another seal key opened the stored one")
	}
}
