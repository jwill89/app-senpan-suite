package media

import (
	"os"
	"path/filepath"
	"testing"
)

// The folder the booths uploaded their examples into becomes a category once, and only
// when it is there.
func TestMigrateGposeExamples(t *testing.T) {
	root := t.TempDir()
	m := NewImages(root)
	m.MigrateManifest()
	before := len(m.read())

	m.MigrateGposeExamples()
	if got := len(m.read()); got != before {
		t.Fatalf("no folder, yet the categories went from %d to %d", before, got)
	}

	dir := filepath.Join(root, "images", gposeExampleDir)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "0123456789abcdef0123456789abcdef.png"), []byte("png"), 0o644); err != nil {
		t.Fatal(err)
	}
	m.MigrateGposeExamples()
	m.MigrateGposeExamples() // again: nothing more
	cats := m.read()
	if len(cats) != before+1 {
		t.Fatalf("categories %v, want one more than %d", cats, before)
	}
	if last := cats[len(cats)-1]; last.Dir != gposeExampleDir || last.Name != "Gpose Examples" {
		t.Errorf("added %+v", last)
	}
	if !m.Known(gposeExampleDir) {
		t.Error("the examples' folder isn't a known category")
	}
}

// A manifest that doesn't parse is left alone.
func TestMigrateGposeExamplesLeavesACorruptManifest(t *testing.T) {
	root := t.TempDir()
	m := NewImages(root)
	if err := os.MkdirAll(filepath.Join(root, "images", gposeExampleDir), 0o755); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(root, "images", manifestFile)
	if err := os.WriteFile(path, []byte("{not json"), 0o644); err != nil {
		t.Fatal(err)
	}
	m.MigrateGposeExamples()
	if data, _ := os.ReadFile(path); string(data) != "{not json" {
		t.Errorf("the manifest became %q", data)
	}
}
