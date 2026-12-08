package seal

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func newSealer(t *testing.T) *Sealer {
	t.Helper()
	s, err := New(NewKey())
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func TestASealedValueOpensForItsOwnPurposeAlone(t *testing.T) {
	s := newSealer(t)
	sealed := s.Seal("pat_secret", "form link")
	if strings.Contains(sealed, "pat_secret") {
		t.Fatalf("the sealed value shows the secret: %q", sealed)
	}
	got, err := s.Open(sealed, "form link")
	if err != nil || got != "pat_secret" {
		t.Fatalf("Open = %q, %v", got, err)
	}
	if _, err := s.Open(sealed, "upload link"); !errors.Is(err, ErrOpen) {
		t.Fatalf("opened for another purpose: %v", err)
	}
	if _, err := newSealer(t).Open(sealed, "form link"); !errors.Is(err, ErrOpen) {
		t.Fatalf("opened under another key: %v", err)
	}
	for _, bad := range []string{"", "not base64!", "c2hvcnQ"} {
		if _, err := s.Open(bad, "form link"); !errors.Is(err, ErrOpen) {
			t.Errorf("Open(%q): %v", bad, err)
		}
	}
}

func TestEachSealDrawsItsOwnNonce(t *testing.T) {
	s := newSealer(t)
	first, second := s.Seal("same", "p"), s.Seal("same", "p")
	if first == second {
		t.Fatal("two seals of one value are the same")
	}
}

func TestAKeyMustBeThirtyTwoBytesInBase64(t *testing.T) {
	for _, key := range []string{"", "short", "AAAA", NewKey() + "AAAA"} {
		if _, err := New(key); err == nil {
			t.Errorf("New(%q) took it", key)
		}
	}
	if _, err := New("  " + NewKey() + "\n"); err != nil {
		t.Fatalf("a key with spaces around it: %v", err)
	}
}

func TestADevKeyFileIsMadeOnceAndKept(t *testing.T) {
	path := filepath.Join(t.TempDir(), "dev", "seal.key")
	first, err := FromFile(path)
	if err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	if info.Size() == 0 {
		t.Fatal("the key file is empty")
	}
	again, err := FromFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if got, err := again.Open(first.Seal("kept", "p"), "p"); err != nil || got != "kept" {
		t.Fatalf("the second start took another key: %q, %v", got, err)
	}

	if err := os.WriteFile(path, []byte("garbled"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := FromFile(path); err == nil {
		t.Fatal("a garbled key file was taken")
	}
}
