package media

import (
	"errors"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestMcdfThumbs(t *testing.T) {
	data := t.TempDir()
	thumbs := NewMcdfThumbs(data)
	if thumbs.Has("") {
		t.Error("Has(\"\") = true before anything was saved")
	}
	if n, err := thumbs.Prune(nil, 0, time.Now()); err != nil || n != 0 {
		t.Errorf("Prune with no folder = %d, %v; want 0, nil", n, err)
	}

	name, err := thumbs.Save([]byte("jpeg"))
	if err != nil {
		t.Fatal(err)
	}
	if !validThumb(name) || !thumbs.Has(name) {
		t.Fatalf("saved %q, which Has doesn't find", name)
	}
	f, info, err := thumbs.Open(name)
	if err != nil {
		t.Fatal(err)
	}
	got, _ := io.ReadAll(f)
	_ = f.Close()
	if string(got) != "jpeg" || info.Size() != 4 {
		t.Errorf("Open read %q (%d bytes); want the thumbnail", got, info.Size())
	}

	// A name Save couldn't have made never reaches the disk.
	write(t, filepath.Join(data, "secret"), "x")
	for _, bad := range []string{"../secret", "ABCDEF0123456789ABCDEF0123456789", "", "x"} {
		if thumbs.Has(bad) {
			t.Errorf("Has(%q) = true", bad)
		}
		if _, _, err := thumbs.Open(bad); !errors.Is(err, fs.ErrNotExist) {
			t.Errorf("Open(%q) = %v; want ErrNotExist", bad, err)
		}
		thumbs.Remove(bad)
	}
	if !exists(filepath.Join(data, "secret")) {
		t.Error("Remove reached outside the folder")
	}

	// Prune keeps what a record holds and what is younger than the grace.
	held, _ := thumbs.Save([]byte("held"))
	young, _ := thumbs.Save([]byte("young"))
	old := filepath.Join(data, "mcdf-thumbs", name)
	past := time.Now().Add(-2 * time.Hour)
	for _, n := range []string{name, held} {
		if err := os.Chtimes(filepath.Join(data, "mcdf-thumbs", n), past, past); err != nil {
			t.Fatal(err)
		}
	}
	n, err := thumbs.Prune(map[string]bool{held: true}, time.Hour, time.Now())
	if err != nil || n != 1 {
		t.Errorf("Prune = %d, %v; want 1 removed", n, err)
	}
	if exists(old) || !thumbs.Has(held) || !thumbs.Has(young) {
		t.Errorf("after Prune: old there %v, held %v, young %v; want false, true, true", exists(old), thumbs.Has(held), thumbs.Has(young))
	}

	thumbs.Remove(held)
	thumbs.Remove(held) // gone already: fine
	if thumbs.Has(held) {
		t.Error("Remove left the thumbnail")
	}
}
