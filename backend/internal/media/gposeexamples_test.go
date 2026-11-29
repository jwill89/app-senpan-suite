package media

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestGposeExampleSaveAndRemove(t *testing.T) {
	root := t.TempDir()
	m := NewImages(root)

	name, err := m.SaveGposeExample([]byte("jpeg bytes"), "image/jpeg")
	if err != nil {
		t.Fatal(err)
	}
	if !ValidGposeExampleName(name) || !strings.HasSuffix(name, ".jpg") {
		t.Fatalf("name = %q; want a random .jpg name", name)
	}
	file := filepath.Join(root, "images", GposeExampleDir, name)
	if data, err := os.ReadFile(file); err != nil || string(data) != "jpeg bytes" {
		t.Fatalf("file = %q, %v; want the bytes saved", data, err)
	}
	if again, _ := m.SaveGposeExample([]byte("x"), "image/jpeg"); again == name {
		t.Errorf("two saves shared the name %q", name)
	}
	if _, err := m.SaveGposeExample([]byte("x"), "image/gif"); err == nil {
		t.Errorf("a GIF was saved")
	}

	m.RemoveGposeExample(name)
	if _, err := os.Stat(file); !os.IsNotExist(err) {
		t.Errorf("the file is still there after removing it")
	}
	m.RemoveGposeExample(name) // already gone: nothing to do
}

func TestValidGposeExampleName(t *testing.T) {
	hex := strings.Repeat("a1", 16)
	for name, want := range map[string]bool{
		hex + ".png":                       true,
		hex + ".jpg":                       true,
		hex + ".webp":                      true,
		hex + ".gif":                       false,
		hex:                                false,
		strings.ToUpper(hex) + ".png":      false,
		"../" + hex[3:] + ".png":           false,
		strings.Repeat("a", 31) + ".png":   false,
		strings.Repeat("g", 32) + ".png":   false,
		hex + ".png/../../database.sqlite": false,
	} {
		if got := ValidGposeExampleName(name); got != want {
			t.Errorf("ValidGposeExampleName(%q) = %v; want %v", name, got, want)
		}
	}
}
