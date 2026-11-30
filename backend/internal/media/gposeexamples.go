package media

import (
	"encoding/json"
	"errors"
	"log/slog"
	"os"
	"path/filepath"
)

// gposeExampleDir is where the gpose booths kept the example gposes staff uploaded on
// the booth's form, before a booth's examples became pictures picked from the library.
// Migration 84 points the booths' rows at the files' library paths in it.
const gposeExampleDir = "gpose_examples"

// MigrateGposeExamples makes that folder an ordinary category, Gpose Examples, so the
// pictures the booths name stay in the picker and staff can manage them on the Images
// page. It does nothing when there is no such folder or the manifest already names it,
// so a category staff delete (its folder goes with it) never comes back. A manifest
// that is missing or doesn't parse is left for MigrateManifest to report.
func (m *Images) MigrateGposeExamples() {
	m.mu.Lock()
	defer m.mu.Unlock()

	info, err := os.Stat(filepath.Join(m.dir(), gposeExampleDir))
	if err != nil || !info.IsDir() {
		return
	}
	data, err := os.ReadFile(filepath.Join(m.dir(), manifestFile)) //nolint:gosec // the manifest's fixed name under the images root
	if err != nil {
		if !errors.Is(err, os.ErrNotExist) {
			slog.Error("image category manifest unreadable; not adding Gpose Examples", "error", err)
		}
		return
	}
	var mf manifest
	if err := json.Unmarshal(data, &mf); err != nil {
		return
	}
	cats := m.read()
	for _, c := range cats {
		if c.Dir == gposeExampleDir {
			return
		}
	}
	if err := m.write(append(cats, Category{Name: "Gpose Examples", Dir: gposeExampleDir})); err != nil {
		slog.Error("add the Gpose Examples image category", "error", err)
	}
}
