package media

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
)

// The example gposes a gpose booth shows the people signing up at it. Each is one
// file under <dataDir>/images/gpose_examples, named by a random token and the
// extension of its type, and served with the library's pictures at
// /images/gpose_examples/<name>. The booth's row names its files, so a name is never
// shared and removing one touches no other booth's.

// exampleExts are the extensions an example is stored under, by its content type.
var exampleExts = map[string]string{"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp"}

// ValidGposeExampleName reports whether name is one SaveGposeExample could have made:
// 32 lowercase hex characters and one of its extensions. Anything else names no file.
func ValidGposeExampleName(name string) bool {
	ext := filepath.Ext(name)
	token := strings.TrimSuffix(name, ext)
	if len(token) != 32 {
		return false
	}
	known := false
	for _, e := range exampleExts {
		known = known || e == ext
	}
	if !known {
		return false
	}
	for _, c := range token {
		if (c < '0' || c > '9') && (c < 'a' || c > 'f') {
			return false
		}
	}
	return true
}

func (m *Images) exampleDir() string { return filepath.Join(m.dir(), GposeExampleDir) }

// SaveGposeExample writes an example gpose of the content type given (a PNG, JPEG or
// WebP) under a new random name and answers the name.
func (m *Images) SaveGposeExample(data []byte, contentType string) (string, error) {
	ext, ok := exampleExts[contentType]
	if !ok {
		return "", errors.New("an example gpose must be a PNG, JPEG or WebP")
	}
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	name := hex.EncodeToString(b) + ext
	if err := os.MkdirAll(m.exampleDir(), 0o755); err != nil { //nolint:gosec // a public folder, served by the app
		return "", err
	}
	if err := os.WriteFile(filepath.Join(m.exampleDir(), name), data, 0o644); err != nil { //nolint:gosec // a random name, served publicly
		return "", err
	}
	return name, nil
}

// RemoveGposeExample deletes an example gpose. Best effort: one already gone is fine,
// and any other failure is logged.
func (m *Images) RemoveGposeExample(name string) {
	if !ValidGposeExampleName(name) {
		return
	}
	if err := os.Remove(filepath.Join(m.exampleDir(), name)); err != nil && !errors.Is(err, fs.ErrNotExist) {
		slog.Warn("remove an example gpose", "error", err)
	}
}
