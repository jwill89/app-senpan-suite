// Package seal keeps secrets in the database sealed under a key only the host has
// (APPSUITE_SEAL_KEY): the links staff hand out, which they may copy again later, the
// Discord webhooks, the Google Fonts API key and the OneDrive sign-in. The backups hold
// the database, so none of them holds anything a sealed secret can be read from.
//
// A value is sealed with AES-256-GCM under a fresh random nonce, which it carries,
// and bound to a Purpose: a value sealed for one purpose can't be opened as another.
package seal

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// KeyBytes is the size of a key: AES-256's.
const KeyBytes = 32

// Purpose names what a sealed value is, and is bound into it.
type Purpose string

// ErrOpen is what opening a value answers when it wasn't sealed under this key for
// this purpose, or isn't a sealed value at all.
var ErrOpen = errors.New("the sealed value could not be opened")

// A Sealer seals and opens values under one key.
type Sealer struct {
	aead cipher.AEAD
}

// NewKey is a fresh key, in the form APPSUITE_SEAL_KEY takes: 32 random bytes in
// base64.
func NewKey() string {
	var b [KeyBytes]byte
	_, _ = rand.Read(b[:]) // crypto/rand's Read never fails
	return base64.StdEncoding.EncodeToString(b[:])
}

// New is a Sealer on key, 32 bytes in base64 as NewKey makes. Surrounding spaces are
// ignored.
func New(key string) (*Sealer, error) {
	raw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(key))
	if err != nil || len(raw) != KeyBytes {
		return nil, errors.New("the seal key must be 32 bytes in base64")
	}
	block, err := aes.NewCipher(raw)
	if err != nil {
		return nil, err
	}
	aead, err := cipher.NewGCMWithRandomNonce(block)
	if err != nil {
		return nil, err
	}
	return &Sealer{aead: aead}, nil
}

// FromFile is a Sealer on the key in the file at path, making a key there first when
// the file isn't there. It is for a development server, whose key stays on the dev
// machine; a host takes its key from APPSUITE_SEAL_KEY.
func FromFile(path string) (*Sealer, error) {
	raw, err := os.ReadFile(path) //nolint:gosec // the path is the server's own flag
	if errors.Is(err, os.ErrNotExist) {
		key := NewKey()
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			return nil, err
		}
		if err := os.WriteFile(path, []byte(key+"\n"), 0o600); err != nil {
			return nil, err
		}
		return New(key)
	}
	if err != nil {
		return nil, err
	}
	s, err := New(string(raw))
	if err != nil {
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	return s, nil
}

// Seal is plain sealed for purpose, as text a column can hold.
func (s *Sealer) Seal(plain string, purpose Purpose) string {
	// The AEAD draws a fresh random nonce for every seal and takes none from the caller.
	return base64.RawStdEncoding.EncodeToString(s.aead.Seal(nil, nil, []byte(plain), []byte(purpose))) //nolint:gosec // no nonce is passed: NewGCMWithRandomNonce draws its own
}

// Read is the value a column holds sealed for purpose, where an empty column holds none.
// s may be nil, as it is on a server without a key: then only an empty column reads.
func (s *Sealer) Read(column string, purpose Purpose) (string, error) {
	if column == "" {
		return "", nil
	}
	if s == nil {
		return "", ErrOpen
	}
	return s.Open(column, purpose)
}

// Open is the value Seal sealed for purpose; ErrOpen when sealed isn't one, was
// sealed under another key, or for another purpose.
func (s *Sealer) Open(sealed string, purpose Purpose) (string, error) {
	raw, err := base64.RawStdEncoding.DecodeString(sealed)
	if err != nil {
		return "", ErrOpen
	}
	plain, err := s.aead.Open(nil, nil, raw, []byte(purpose))
	if err != nil {
		return "", ErrOpen
	}
	return string(plain), nil
}
