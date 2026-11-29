package server_test

import (
	"net/http"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

// gposeExampleFile is where an example gpose's file lies, from its address.
func (e *testEnv) gposeExampleFile(url string) string {
	return filepath.Join(e.srv.DataDirForTest(), "images", "gpose_examples", path.Base(url))
}

// sitePath is an address without its site, for the env's client.
func sitePath(t *testing.T, url, from string) string {
	t.Helper()
	i := strings.Index(url, from)
	if i < 0 {
		t.Fatalf("%q isn't under %s", url, from)
	}
	return url[i:]
}

// addGposeExample uploads a picture as a booth's example gpose.
func (e *testEnv) addGposeExample(t *testing.T, boothID int, data []byte) *http.Response {
	t.Helper()
	return e.upload(t, gposeBoothPath(boothID, "/examples"), nil,
		filePart{field: "image", name: "example.png", data: data, kind: "image/png"})
}

func examplePath(boothID int, example map[string]any) string {
	return gposeBoothPath(boothID, "/examples/"+strconv.Itoa(num(example["id"])))
}

// Staff add example gposes to a booth; the booth and its public page list them, their
// files are served with the library's pictures, and removing one or the booth deletes
// its files.
func TestGposeExamples(t *testing.T) {
	env := newTestEnv(t)
	env.loginAdmin(t)
	typeID := env.createGposeType(t, "Solo")
	types := []map[string]any{{"typeId": typeID, "price": 0}}
	id := env.createGposeBooth(t, map[string]any{"types": types})

	if got := status(env.addGposeExample(t, id, []byte("not a picture"))); got != http.StatusUnprocessableEntity {
		t.Errorf("not a picture: %d, want 422", got)
	}
	if got := status(env.addGposeExample(t, id, smallGIF(t))); got != http.StatusUnprocessableEntity {
		t.Errorf("a GIF: %d, want 422", got)
	}
	if got := status(env.addGposeExample(t, 999, realPNG(t, 8, 8))); got != http.StatusNotFound {
		t.Errorf("no such booth: %d, want 404", got)
	}

	var first map[string]any
	decodeInto(t, env.addGposeExample(t, id, realPNG(t, 12, 12)), http.StatusCreated, &first)
	url := first["url"].(string)
	if !strings.Contains(url, "/images/gpose_examples/") || !strings.HasSuffix(url, ".png") {
		t.Fatalf("example url = %q; want a PNG under /images/gpose_examples/", url)
	}
	if !exists(env.gposeExampleFile(url)) {
		t.Fatalf("no file at %s", env.gposeExampleFile(url))
	}

	var booth map[string]any
	decodeInto(t, env.get(t, gposeBoothPath(id, "")), http.StatusOK, &booth)
	if ex := booth["examples"].([]any); len(ex) != 1 || ex[0].(map[string]any)["url"] != url {
		t.Errorf("staff examples = %v; want the one added", ex)
	}

	// Anyone may see them, on the booth's page and as files; only staff add them.
	env.signOut(t)
	var public map[string]any
	decodeInto(t, env.get(t, gposeBoothPath(id, "/public")), http.StatusOK, &public)
	if ex := public["examples"].([]any); len(ex) != 1 || ex[0].(map[string]any)["url"] != url {
		t.Errorf("public examples = %v; want the one added", ex)
	}
	if got := status(env.get(t, sitePath(t, url, "/images/"))); got != http.StatusOK {
		t.Errorf("serving the example: %d, want 200", got)
	}
	if got := status(env.addGposeExample(t, id, realPNG(t, 8, 8))); got != http.StatusUnauthorized {
		t.Errorf("adding signed out: %d, want 401", got)
	}
	if got := status(env.del(t, examplePath(id, first))); got != http.StatusUnauthorized {
		t.Errorf("removing signed out: %d, want 401", got)
	}
	env.loginAdmin(t)

	// A booth shows at most twelve.
	var last map[string]any
	for range 11 {
		decodeInto(t, env.addGposeExample(t, id, realPNG(t, 8, 8)), http.StatusCreated, &last)
	}
	if got := status(env.addGposeExample(t, id, realPNG(t, 8, 8))); got != http.StatusConflict {
		t.Errorf("a thirteenth: %d, want 409", got)
	}

	// Removing one deletes its file; removing it again finds nothing.
	if got := status(env.del(t, examplePath(id, first))); got != http.StatusNoContent {
		t.Fatalf("remove: %d, want 204", got)
	}
	if exists(env.gposeExampleFile(url)) {
		t.Errorf("the removed example's file is still there")
	}
	if got := status(env.del(t, examplePath(id, first))); got != http.StatusNotFound {
		t.Errorf("remove again: %d, want 404", got)
	}
	// Another booth can't remove this one's.
	other := env.createGposeBooth(t, map[string]any{"types": types})
	if got := status(env.del(t, examplePath(other, last))); got != http.StatusNotFound {
		t.Errorf("remove through another booth: %d, want 404", got)
	}

	// The rest go with the booth.
	lastFile := env.gposeExampleFile(last["url"].(string))
	if got := status(env.del(t, gposeBoothPath(id, ""))); got != http.StatusNoContent {
		t.Fatalf("delete booth: %d, want 204", got)
	}
	if exists(lastFile) {
		t.Errorf("an example's file outlived its booth")
	}
}

// The image library can't make a category of the examples' folder.
func TestGposeExampleFolderIsNotACategory(t *testing.T) {
	env := newTestEnv(t)
	env.loginAdmin(t)
	resp := env.postJSON(t, "/api/v1/image-categories", map[string]any{"name": "Examples", "dir": "gpose_examples"})
	if got := status(resp); got != http.StatusConflict {
		t.Errorf("a category on gpose_examples: %d, want 409", got)
	}
}
