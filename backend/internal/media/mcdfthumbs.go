package media

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"time"
)

// The thumbnails of the MCDF library's screenshots: the one piece of an MCDF the server
// keeps, since the MCDFs and their screenshots are in the owner's OneDrive. Each is a
// JPEG under <dataDir>/mcdf-thumbs, named by 32 random hex characters its record keeps.
// Nothing serves the folder as files; the API answers a thumbnail to staff by its MCDF.
// The daily check makes a missing one again from its screenshot, so the folder can be
// lost without losing anything.

// McdfThumbs is the thumbnails under a data folder.
type McdfThumbs struct{ root string }

// NewMcdfThumbs is the thumbnails under dataDir.
func NewMcdfThumbs(dataDir string) *McdfThumbs { return &McdfThumbs{root: dataDir} }

func (t *McdfThumbs) dir() string { return filepath.Join(t.root, "mcdf-thumbs") }

// validThumb reports whether name is one Save could have made: 32 lowercase hex
// characters. Anything else names no file, so it is never opened.
func validThumb(name string) bool {
	return ValidGposePhotoToken(name)
}

// Save writes a thumbnail under a new random name and answers the name.
func (t *McdfThumbs) Save(data []byte) (string, error) {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	name := hex.EncodeToString(b)
	if err := os.MkdirAll(t.dir(), 0o750); err != nil {
		return "", err
	}
	if err := os.WriteFile(filepath.Join(t.dir(), name), data, 0o600); err != nil {
		return "", err
	}
	return name, nil
}

// Has reports whether the thumbnail of name is there.
func (t *McdfThumbs) Has(name string) bool {
	if !validThumb(name) {
		return false
	}
	info, err := os.Stat(filepath.Join(t.dir(), name))
	return err == nil && info.Mode().IsRegular()
}

// Open opens the thumbnail of name, with its file's details. A name that isn't one is
// fs.ErrNotExist, like a file that is gone.
func (t *McdfThumbs) Open(name string) (*os.File, fs.FileInfo, error) {
	if !validThumb(name) {
		return nil, nil, fs.ErrNotExist
	}
	f, err := os.Open(filepath.Join(t.dir(), name)) //nolint:gosec // the name is checked as hex, so the path stays in the folder
	if err != nil {
		return nil, nil, err
	}
	info, err := f.Stat()
	if err != nil {
		_ = f.Close() // the stat failed; the close has nothing to add
		return nil, nil, err
	}
	if !info.Mode().IsRegular() {
		_ = f.Close() // not a file of ours; nothing to report on close
		return nil, nil, fs.ErrNotExist
	}
	return f, info, nil
}

// Remove deletes the thumbnail of name. Best effort: one already gone is fine, and any
// other failure is logged, since the daily check prunes a file left behind.
func (t *McdfThumbs) Remove(name string) {
	if !validThumb(name) {
		return
	}
	if err := os.Remove(filepath.Join(t.dir(), name)); err != nil && !errors.Is(err, fs.ErrNotExist) {
		slog.Warn("remove an mcdf thumbnail", "error", err)
	}
}

// Prune deletes the thumbnails no record holds once they are grace old, so one whose
// upload is still recording it is never caught. It answers how many it deleted.
func (t *McdfThumbs) Prune(held map[string]bool, grace time.Duration, now time.Time) (int, error) {
	entries, err := os.ReadDir(t.dir())
	if errors.Is(err, fs.ErrNotExist) {
		return 0, nil
	}
	if err != nil {
		return 0, err
	}
	removed := 0
	for _, e := range entries {
		if !e.Type().IsRegular() || held[e.Name()] {
			continue
		}
		info, err := e.Info()
		if err != nil || now.Sub(info.ModTime()) < grace {
			continue
		}
		if err := os.Remove(filepath.Join(t.dir(), e.Name())); err != nil && !errors.Is(err, fs.ErrNotExist) {
			slog.Warn("prune an mcdf thumbnail", "error", err)
			continue
		}
		removed++
	}
	return removed, nil
}
