package server_test

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"maps"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"app-suite/internal/api"
	"app-suite/internal/onedrive"
	"app-suite/internal/onedrive/onedrivetest"
)

// -- MCDF Library ----------------------------------------------------------------------

// mcdfPiece is the piece of an MCDF the tests' server takes: Microsoft's unit, the
// smallest a piece may be.
const mcdfPiece = 320 << 10

// mcdfPage is the page connecting OneDrive comes back to.
const mcdfPage = "/admin/atelier/mcdf"

// newMcdfEnv is a test server whose admin is an owner and has connected
// OneDrive, onedrivetest's Microsoft standing in for Microsoft's, through its sign-in.
func newMcdfEnv(t *testing.T) (*testEnv, *onedrivetest.Fake) {
	t.Helper()
	env := newTestEnv(t)
	env.srv.SetOwners([]string{adminUser})
	fake := onedrivetest.New(t)
	env.srv.SetOneDrive(onedrive.Config{
		ClientID: "senpan-test", ClientSecret: "not-a-secret",
		LoginURL: fake.LoginURL, GraphURL: fake.GraphURL, PieceBytes: mcdfPiece,
	})
	env.loginAdmin(t)
	if got := connectOneDrive(t, env, env.stopping(), fake, "code-1"); got != mcdfPage+"?onedrive=connected" {
		t.Fatalf("connecting OneDrive ended on %s", got)
	}
	return env, fake
}

// stopping is the admin's browser, stopping at each redirect.
func (e *testEnv) stopping() *http.Client {
	c := *e.client
	c.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	return &c
}

// redirected opens path as c, which must answer 302, and answers where it sends.
func redirected(t *testing.T, c *http.Client, e *testEnv, path string) *url.URL {
	t.Helper()
	resp, err := c.Get(e.url(path))
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusFound {
		t.Fatalf("GET %s: %d, want 302", path, resp.StatusCode)
	}
	u, err := url.Parse(resp.Header.Get("Location"))
	if err != nil {
		t.Fatal(err)
	}
	return u
}

// oneDriveCallback comes back from Microsoft's sign-in as c with query, and answers the
// page the server sends c to.
func oneDriveCallback(t *testing.T, c *http.Client, e *testEnv, query url.Values) string {
	t.Helper()
	return redirected(t, c, e, "/api/v1/onedrive/callback?"+query.Encode()).String()
}

// connectOneDrive connects OneDrive as c: the start, Microsoft's consent giving code, and
// the way back. It answers the page it ends on.
func connectOneDrive(t *testing.T, e *testEnv, c *http.Client, fake *onedrivetest.Fake, code string) string {
	t.Helper()
	signIn := redirected(t, c, e, "/api/v1/onedrive/connect")
	q := signIn.Query()
	if !strings.HasPrefix(signIn.String(), fake.LoginURL) || q.Get("code_challenge_method") != "S256" ||
		q.Get("redirect_uri") != e.url("/api/v1/onedrive/callback") || q.Get("prompt") != "select_account" {
		t.Fatalf("connecting sent the browser to %s", signIn)
	}
	fake.Expect(code, q.Get("code_challenge"))
	return oneDriveCallback(t, c, e, url.Values{"code": {code}, "state": {q.Get("state")}})
}

// oneDriveStatus reads the connection as c.
func oneDriveStatus(t *testing.T, c *http.Client, e *testEnv) api.OneDriveStatus {
	t.Helper()
	var st api.OneDriveStatus
	decodeInto(t, getAs(t, c, e, "/api/v1/onedrive"), http.StatusOK, &st)
	return st
}

// makeMcdfFolder makes a folder named name (201) and answers it.
func (e *testEnv) makeMcdfFolder(t *testing.T, name string) api.McdfFolder {
	t.Helper()
	var f api.McdfFolder
	decodeInto(t, e.postJSON(t, "/api/v1/mcdf-folders", map[string]any{"name": name}), http.StatusCreated, &f)
	return f
}

// makeMcdfLink gives a folder an upload link labeled label (201) and answers it.
func (e *testEnv) makeMcdfLink(t *testing.T, folder int64, label string) api.McdfUploadLink {
	t.Helper()
	var l api.McdfUploadLink
	resp := e.postJSON(t, fmt.Sprintf("/api/v1/mcdf-folders/%d/links", folder), map[string]any{"label": label})
	decodeInto(t, resp, http.StatusCreated, &l)
	if l.Link == nil {
		t.Fatal("a new upload link has no address")
	}
	return l
}

// mcdfLibrary reads the MCDF Library page as the admin.
func (e *testEnv) mcdfLibrary(t *testing.T) api.McdfLibrary {
	t.Helper()
	var lib api.McdfLibrary
	decodeInto(t, e.get(t, "/api/v1/mcdf-library"), http.StatusOK, &lib)
	return lib
}

// fillMcdfLibrary records an MCDF of n bytes in a folder, as if one had arrived.
func (e *testEnv) fillMcdfLibrary(t *testing.T, folder, n int64) {
	t.Helper()
	_, err := e.store.DB().ExecContext(t.Context(),
		`INSERT INTO mcdf_files (folder_id, name, mcdf_item_id, mcdf_bytes) VALUES (?, 'Filler', 'filler-item', ?)`, folder, n)
	if err != nil {
		t.Fatal(err)
	}
}

// uploader is a browser that opened an upload link, which grants it the link.
func uploader(t *testing.T, e *testEnv, link api.McdfUploadLink) *http.Client {
	t.Helper()
	c := visitor(t, e)
	if to := follow(t, c, e, *link.Link); to != fmt.Sprintf("/mcdf-upload/%d", link.ID) {
		t.Fatalf("the upload link sent the browser to %s", to)
	}
	return c
}

func publicLinkPath(link int64) string { return fmt.Sprintf("/api/v1/mcdf-links/%d/public", link) }

func uploadPath(id int64) string { return fmt.Sprintf("/api/v1/mcdf-uploads/%d", id) }

// mcdfFile is an MCDF n bytes long: lz4net's first chunk, stored as it is, then filler.
func mcdfFile(n int) []byte {
	b := bytes.Repeat([]byte{0x5a}, n)
	copy(b, "\x00\x40MCDF\x01\x00")
	return b
}

// startUpload starts an upload of a file named name, n bytes long, through a link as c.
func startUpload(t *testing.T, c *http.Client, e *testEnv, link int64, name string, n int) *http.Response {
	t.Helper()
	return postAs(t, c, e, fmt.Sprintf("/api/v1/mcdf-links/%d/uploads", link), map[string]any{
		"fileName": name, "fileModified": 1767225600000, "bytes": n,
	})
}

// started starts an upload, or carries one on, which must be taken (200), and answers
// where it stands.
func started(t *testing.T, c *http.Client, e *testEnv, link int64, name string, n int) api.McdfUploadState {
	t.Helper()
	var u api.McdfUploadState
	decodeInto(t, startUpload(t, c, e, link, name, n), http.StatusOK, &u)
	return u
}

// sendPiece sends piece as the part of an upload starting at offset, as c.
func sendPiece(t *testing.T, c *http.Client, e *testEnv, id int64, offset int, piece []byte) *http.Response {
	t.Helper()
	req, err := http.NewRequest(http.MethodPut, e.url(fmt.Sprintf("%s?offset=%d", uploadPath(id), offset)), bytes.NewReader(piece))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/octet-stream")
	resp, err := c.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	return resp
}

// pieceOf is the piece of data starting at offset.
func pieceOf(data []byte, offset int) []byte {
	return data[offset:min(offset+mcdfPiece, len(data))]
}

// sendRest sends the rest of data from where an upload stands, each piece taken.
func sendRest(t *testing.T, c *http.Client, e *testEnv, u api.McdfUploadState, data []byte) api.McdfUploadState {
	t.Helper()
	for offset := int(u.Received); offset < len(data); offset += mcdfPiece {
		decodeInto(t, sendPiece(t, c, e, u.ID, offset, pieceOf(data, offset)), http.StatusOK, &u)
	}
	return u
}

// finishUpload sends an upload's screenshot and comment as c.
func finishUpload(t *testing.T, c *http.Client, e *testEnv, id int64, shot []byte, comment string) *http.Response {
	t.Helper()
	return uploadAs(t, c, e, uploadPath(id)+"/finish", map[string]string{"comment": comment},
		filePart{field: "screenshot", name: "shot.png", data: shot, kind: "image/png"})
}

// mcdfProblem is a refusal's status and its detail.
func mcdfProblem(t *testing.T, resp *http.Response) (int, string) {
	t.Helper()
	defer resp.Body.Close()
	var p struct {
		Detail string `json:"detail"`
	}
	if resp.StatusCode >= 400 {
		if err := json.NewDecoder(resp.Body).Decode(&p); err != nil {
			t.Fatalf("a %d with no problem: %v", resp.StatusCode, err)
		}
	}
	return resp.StatusCode, p.Detail
}

// waitUntil waits a little for what a goroutine of the server brings about.
func waitUntil(t *testing.T, what string, ok func() bool) {
	t.Helper()
	for range 200 {
		if ok() {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("%s never happened", what)
}

// sessionsEnd waits for Microsoft to hold want upload sessions, as the server lets go of
// the others.
func sessionsEnd(t *testing.T, fake *onedrivetest.Fake, want int) {
	t.Helper()
	waitUntil(t, fmt.Sprintf("OneDrive holding %d upload sessions", want), func() bool { return fake.Sessions() == want })
}

// An MCDF sent through an upload link arrives in its folder in OneDrive, its screenshot
// beside it, and shows on the MCDF Library page with what came with it. Staff read its
// thumbnail and screenshot, download it from Microsoft, and delete it.
func TestMcdfUpload(t *testing.T) {
	env, fake := newMcdfEnv(t)
	folder := env.makeMcdfFolder(t, "Lune")
	if folder.ShareLink == nil || *folder.ShareLink != fake.Link("Lune") || fake.Link("Lune") == "" {
		t.Fatalf("the new folder's view-only link: %v", folder.ShareLink)
	}
	link := env.makeMcdfLink(t, folder.ID, "Tara")
	c := uploader(t, env, link)

	var page api.PublicMcdfLink
	decodeInto(t, getAs(t, c, env, publicLinkPath(link.ID)), http.StatusOK, &page)
	if page.FolderName != "Lune" || page.Label != "Tara" || !page.UploadsOpen || !page.Available || page.PieceBytes != mcdfPiece ||
		page.MaxMcdfBytes != onedrive.MaxMcdfBytes {
		t.Fatalf("the link's page: %+v", page)
	}

	data := mcdfFile(2*mcdfPiece + 1000)
	u := started(t, c, env, link.ID, "Lune.mcdf", len(data))
	if u.Received != 0 || u.Bytes != int64(len(data)) || u.PieceBytes != mcdfPiece {
		t.Fatalf("a new upload: %+v", u)
	}
	decodeInto(t, sendPiece(t, c, env, u.ID, 0, pieceOf(data, 0)), http.StatusOK, &u)
	// A piece sent again, as after its answer was lost on the way, is taken as had.
	decodeInto(t, sendPiece(t, c, env, u.ID, 0, pieceOf(data, 0)), http.StatusOK, &u)
	if u.Received != mcdfPiece {
		t.Fatalf("after the first piece twice: %+v", u)
	}
	if code := status(finishUpload(t, c, env, u.ID, realPNG(t, 64, 48), "")); code != http.StatusConflict {
		t.Fatalf("finished before it all arrived: %d", code)
	}
	if u = sendRest(t, c, env, u, data); u.Received != u.Bytes {
		t.Fatalf("after every piece: %+v", u)
	}

	for name, shot := range map[string]string{
		"isn't a picture": "not a picture",
		// Its header is whole, so only making its thumbnail finds nothing to draw.
		"is an animated WebP": "RIFF\x16\x00\x00\x00WEBPVP8X\x0a\x00\x00\x00\x02\x00\x00\x00\x3f\x00\x00\x2f\x00\x00",
	} {
		if !problemAt(t, finishUpload(t, c, env, u.ID, []byte(shot), ""), http.StatusUnprocessableEntity, "body.screenshot") {
			t.Fatalf("a screenshot that %s was not refused at body.screenshot", name)
		}
	}
	var done api.McdfFinished
	decodeInto(t, finishUpload(t, c, env, u.ID, realPNG(t, 960, 540), "Hair from the\r\nfestival "), http.StatusCreated, &done)
	if done.Name != "Lune" {
		t.Fatalf("arrived as %q", done.Name)
	}
	files := fake.Files()
	if !bytes.Equal(files["Lune/Lune.mcdf"], data) || len(files["Lune/Lune.png"]) == 0 || len(files) != 2 {
		t.Fatalf("OneDrive holds %v", slices.Sorted(maps.Keys(files)))
	}
	if code := status(sendPiece(t, c, env, u.ID, 0, pieceOf(data, 0))); code != http.StatusNotFound {
		t.Fatalf("a piece of a finished upload: %d", code)
	}

	lib := env.mcdfLibrary(t)
	if len(lib.Folders) != 1 || len(lib.Folders[0].Files) != 1 || len(lib.Folders[0].Links) != 1 {
		t.Fatalf("the library: %+v", lib)
	}
	file, l := lib.Folders[0].Files[0], lib.Folders[0].Links[0]
	if file.Name != "Lune" || file.McdfBytes != int64(len(data)) || file.ScreenshotBytes != int64(len(files["Lune/Lune.png"])) ||
		!file.HasScreenshot || !file.HasThumbnail || file.Comment != "Hair from the\nfestival" || file.Via != "Tara" ||
		file.LinkID == nil || *file.LinkID != link.ID {
		t.Fatalf("the MCDF: %+v", file)
	}
	if lib.UsedBytes != file.McdfBytes+file.ScreenshotBytes || lib.LimitBytes != onedrive.LibraryBytes ||
		l.Files != 1 || l.LastUsedAt == nil || !lib.OneDrive.Connected {
		t.Fatalf("the library: used %d of %d, the link %+v", lib.UsedBytes, lib.LimitBytes, l)
	}

	// The thumbnail is the server's, cached by its tag; the screenshot is OneDrive's.
	thumbPath := fmt.Sprintf("/api/v1/mcdf-files/%d/thumbnail", file.ID)
	resp := env.get(t, thumbPath)
	thumb, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	tag := resp.Header.Get("ETag")
	if resp.StatusCode != http.StatusOK || resp.Header.Get("Content-Type") != "image/jpeg" || len(thumb) == 0 || tag == "" {
		t.Fatalf("the thumbnail: %d %q, %d bytes", resp.StatusCode, resp.Header.Get("Content-Type"), len(thumb))
	}
	if code := status(env.getWithHeaders(t, thumbPath, map[string]string{"If-None-Match": tag})); code != http.StatusNotModified {
		t.Fatalf("the thumbnail again by its tag: %d", code)
	}
	resp = env.get(t, fmt.Sprintf("/api/v1/mcdf-files/%d/screenshot", file.ID))
	shot, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK || resp.Header.Get("Content-Type") != "image/png" || !bytes.Equal(shot, files["Lune/Lune.png"]) {
		t.Fatalf("the screenshot: %d %q", resp.StatusCode, resp.Header.Get("Content-Type"))
	}
	// The download is Microsoft's own address for the file.
	to := redirected(t, env.stopping(), env, fmt.Sprintf("/api/v1/mcdf-files/%d/download", file.ID))
	if to.String() != fake.DownloadURL(fake.ID("Lune/Lune.mcdf")) {
		t.Fatalf("the download went to %s", to)
	}

	// The link reaches none of the staff's operations.
	for _, path := range []string{"/api/v1/mcdf-library", thumbPath, "/api/v1/onedrive"} {
		if code := status(getAs(t, c, env, path)); code != http.StatusUnauthorized {
			t.Errorf("GET %s with an upload link: %d", path, code)
		}
	}

	var removed api.McdfRemoved
	decodeInto(t, env.del(t, fmt.Sprintf("/api/v1/mcdf-files/%d", file.ID)), http.StatusOK, &removed)
	if removed.Recycled || len(fake.Files()) != 0 {
		t.Fatalf("after the delete: recycled %v, OneDrive holds %v", removed.Recycled, slices.Sorted(maps.Keys(fake.Files())))
	}
	if code := status(env.get(t, thumbPath)); code != http.StatusNotFound {
		t.Fatalf("a deleted MCDF's thumbnail: %d", code)
	}
	if lib := env.mcdfLibrary(t); lib.UsedBytes != 0 || len(lib.Folders[0].Files) != 0 {
		t.Fatalf("the library after the delete: %+v", lib)
	}
}

// The same file chosen again carries on where OneDrive is; an upload whose session
// Microsoft let go starts again, from the start or from the piece that found it gone.
func TestMcdfUploadCarriesOn(t *testing.T) {
	env, fake := newMcdfEnv(t)
	folder := env.makeMcdfFolder(t, "Lune")
	link := env.makeMcdfLink(t, folder.ID, "Tara")
	c := uploader(t, env, link)

	data := mcdfFile(3 * mcdfPiece)
	u := started(t, c, env, link.ID, "Lune.mcdf", len(data))
	decodeInto(t, sendPiece(t, c, env, u.ID, 0, pieceOf(data, 0)), http.StatusOK, &u)
	again := started(t, c, env, link.ID, "Lune.mcdf", len(data))
	if again.ID != u.ID || again.Received != mcdfPiece {
		t.Fatalf("the same file again: %+v, the first %+v", again, u)
	}
	sendRest(t, c, env, again, data)
	// Once it has all arrived, choosing it again goes straight to the screenshot.
	if again = started(t, c, env, link.ID, "Lune.mcdf", len(data)); again.ID != u.ID || again.Received != again.Bytes {
		t.Fatalf("an upload all arrived, chosen again: %+v", again)
	}
	decodeInto(t, finishUpload(t, c, env, u.ID, realPNG(t, 64, 48), ""), http.StatusCreated, nil)

	// Microsoft let the session go, as it does one left too long: the file starts again.
	other := mcdfFile(2 * mcdfPiece)
	v := started(t, c, env, link.ID, "Sol.mcdf", len(other))
	decodeInto(t, sendPiece(t, c, env, v.ID, 0, pieceOf(other, 0)), http.StatusOK, &v)
	fake.ForgetSessions()
	w := started(t, c, env, link.ID, "Sol.mcdf", len(other))
	if w.ID == v.ID || w.Received != 0 {
		t.Fatalf("a file whose session was let go, chosen again: %+v", w)
	}
	if code := status(sendPiece(t, c, env, v.ID, mcdfPiece, pieceOf(other, mcdfPiece))); code != http.StatusNotFound {
		t.Fatalf("a piece of the upload let go: %d", code)
	}

	// A piece that finds its session gone ends the upload, and choosing it again starts afresh.
	decodeInto(t, sendPiece(t, c, env, w.ID, 0, pieceOf(other, 0)), http.StatusOK, &w)
	fake.ForgetSessions()
	if code, detail := mcdfProblem(t, sendPiece(t, c, env, w.ID, mcdfPiece, pieceOf(other, mcdfPiece))); code != http.StatusNotFound ||
		!strings.Contains(detail, "Start it again") {
		t.Fatalf("a piece of a session let go: %d %q", code, detail)
	}
	x := started(t, c, env, link.ID, "Sol.mcdf", len(other))
	if x.ID == w.ID || x.Received != 0 {
		t.Fatalf("started again after the session went: %+v", x)
	}
	sendRest(t, c, env, x, other)
	decodeInto(t, finishUpload(t, c, env, x.ID, realPNG(t, 64, 48), ""), http.StatusCreated, nil)
	if files := fake.Files(); !bytes.Equal(files["Lune/Sol.mcdf"], other) || !bytes.Equal(files["Lune/Lune.mcdf"], data) {
		t.Fatalf("OneDrive holds %v", slices.Sorted(maps.Keys(files)))
	}
	if lib := env.mcdfLibrary(t); len(lib.Folders[0].Files) != 2 || lib.UsedBytes != int64(len(data)+len(other))+
		lib.Folders[0].Files[0].ScreenshotBytes+lib.Folders[0].Files[1].ScreenshotBytes {
		t.Fatalf("the library: %+v", lib)
	}
}

// A piece is the next one OneDrive expects, at a multiple of the piece size and of its
// length; a paused link takes none, nor starts an upload, until it is opened again.
func TestMcdfPieces(t *testing.T) {
	env, _ := newMcdfEnv(t)
	folder := env.makeMcdfFolder(t, "Lune")
	link := env.makeMcdfLink(t, folder.ID, "Tara")
	c := uploader(t, env, link)

	data := mcdfFile(2*mcdfPiece + 10)
	u := started(t, c, env, link.ID, "Lune.mcdf", len(data))
	for _, p := range []struct {
		name   string
		offset int
		piece  []byte
		want   int
	}{
		{"off a piece's start", 100, pieceOf(data, 100), http.StatusUnprocessableEntity},
		{"short of a piece", 0, data[:1000], http.StatusUnprocessableEntity},
		{"the last too long", 2 * mcdfPiece, data[:mcdfPiece], http.StatusUnprocessableEntity},
		{"past the end", 3 * mcdfPiece, data[:10], http.StatusUnprocessableEntity},
		{"past what OneDrive has", mcdfPiece, pieceOf(data, mcdfPiece), http.StatusConflict},
	} {
		if code := status(sendPiece(t, c, env, u.ID, p.offset, p.piece)); code != p.want {
			t.Errorf("a piece %s: %d, want %d", p.name, code, p.want)
		}
	}
	decodeInto(t, sendPiece(t, c, env, u.ID, 0, pieceOf(data, 0)), http.StatusOK, &u)

	var l api.McdfUploadLink
	decodeInto(t, env.patchJSON(t, fmt.Sprintf("/api/v1/mcdf-links/%d", link.ID), map[string]any{"uploadsOpen": false}), http.StatusOK, &l)
	if l.UploadsOpen || l.Label != "Tara" {
		t.Fatalf("the paused link: %+v", l)
	}
	var page api.PublicMcdfLink
	decodeInto(t, getAs(t, c, env, publicLinkPath(link.ID)), http.StatusOK, &page)
	if page.UploadsOpen {
		t.Fatal("a paused link's page says it takes uploads")
	}
	if code, detail := mcdfProblem(t, sendPiece(t, c, env, u.ID, mcdfPiece, pieceOf(data, mcdfPiece))); code != http.StatusConflict ||
		!strings.Contains(detail, "isn't taking uploads") {
		t.Fatalf("a piece through a paused link: %d %q", code, detail)
	}
	if code := status(startUpload(t, c, env, link.ID, "Sol.mcdf", 1000)); code != http.StatusConflict {
		t.Fatalf("an upload started through a paused link: %d", code)
	}

	decodeInto(t, env.patchJSON(t, fmt.Sprintf("/api/v1/mcdf-links/%d", link.ID), map[string]any{"uploadsOpen": true, "label": "Tara's"}), http.StatusOK, &l)
	if u = sendRest(t, c, env, u, data); u.Received != u.Bytes || !l.UploadsOpen || l.Label != "Tara's" {
		t.Fatalf("carried on once opened again: %+v, the link %+v", u, l)
	}
}

// A file that doesn't begin like an MCDF is refused at its first piece, and its upload
// ended at Microsoft.
func TestMcdfOnlyMcdfs(t *testing.T) {
	env, fake := newMcdfEnv(t)
	folder := env.makeMcdfFolder(t, "Lune")
	link := env.makeMcdfLink(t, folder.ID, "Tara")
	c := uploader(t, env, link)

	if !problemAt(t, startUpload(t, c, env, link.ID, "Lune.png", 1000), http.StatusUnprocessableEntity, "body.fileName") {
		t.Fatal("a file not named .mcdf was not refused at body.fileName")
	}
	notMcdf := bytes.Repeat([]byte("PNG "), 250)
	u := started(t, c, env, link.ID, "Lune.mcdf", len(notMcdf))
	if code, detail := mcdfProblem(t, sendPiece(t, c, env, u.ID, 0, notMcdf)); code != http.StatusUnprocessableEntity ||
		!strings.Contains(detail, "isn't an MCDF") {
		t.Fatalf("a file that isn't an MCDF: %d %q", code, detail)
	}
	if code := status(sendPiece(t, c, env, u.ID, 0, notMcdf)); code != http.StatusNotFound {
		t.Fatalf("the refused upload, again: %d", code)
	}
	sessionsEnd(t, fake, 0)
	if len(fake.Files()) != 0 {
		t.Fatalf("OneDrive holds %v", slices.Sorted(maps.Keys(fake.Files())))
	}
}

// Kindred's finding of 2026-12-07: a personal OneDrive refuses an upload session that
// names the file's size, so none is named; a drive without the room refuses the first
// piece instead (507), and the upload ends.
func TestMcdfOneDriveWithoutRoom(t *testing.T) {
	env, fake := newMcdfEnv(t)
	folder := env.makeMcdfFolder(t, "Lune")
	link := env.makeMcdfLink(t, folder.ID, "Tara")
	c := uploader(t, env, link)
	fake.Free(1000)

	data := mcdfFile(2 * mcdfPiece)
	// The fake, as Microsoft, refuses a session that names a size: this one opens.
	u := started(t, c, env, link.ID, "Lune.mcdf", len(data))
	if code, detail := mcdfProblem(t, sendPiece(t, c, env, u.ID, 0, pieceOf(data, 0))); code != http.StatusConflict ||
		!strings.Contains(detail, "no room") {
		t.Fatalf("a piece OneDrive has no room for: %d %q", code, detail)
	}
	if code := status(sendPiece(t, c, env, u.ID, 0, pieceOf(data, 0))); code != http.StatusNotFound {
		t.Fatalf("the ended upload, again: %d", code)
	}
	sessionsEnd(t, fake, 0)
	if lib := env.mcdfLibrary(t); lib.UsedBytes != 0 {
		t.Fatalf("the ended upload still holds %d bytes", lib.UsedBytes)
	}
}

// The library holds 20 GiB: an upload is refused when its MCDF and the room held for
// its screenshot don't fit, and taken when they just do.
func TestMcdfLibraryFull(t *testing.T) {
	env, fake := newMcdfEnv(t)
	folder := env.makeMcdfFolder(t, "Lune")
	link := env.makeMcdfLink(t, folder.ID, "Tara")
	c := uploader(t, env, link)
	const size = 1 << 20
	env.fillMcdfLibrary(t, folder.ID, onedrive.LibraryBytes-onedrive.ScreenshotReserve-size+1)

	if code, detail := mcdfProblem(t, startUpload(t, c, env, link.ID, "Lune.mcdf", size)); code != http.StatusConflict ||
		!strings.Contains(detail, "full") {
		t.Fatalf("an upload a byte over the room: %d %q", code, detail)
	}
	if fake.Sessions() != 0 {
		t.Fatal("an upload refused for room opened a session")
	}
	started(t, c, env, link.ID, "Lune.mcdf", size-1)
	if lib := env.mcdfLibrary(t); lib.UsedBytes != onedrive.LibraryBytes {
		t.Fatalf("the library holds %d, want all of it", lib.UsedBytes)
	}
	if code := status(startUpload(t, c, env, link.ID, "Sol.mcdf", 1)); code != http.StatusConflict {
		t.Fatalf("an upload into a full library: %d", code)
	}
}

// Two uploads started at once for the last of the room: one is taken, the other refused,
// and the session opened for it let go.
func TestMcdfLastRoomRace(t *testing.T) {
	env, fake := newMcdfEnv(t)
	folder := env.makeMcdfFolder(t, "Lune")
	link := env.makeMcdfLink(t, folder.ID, "Tara")
	c := uploader(t, env, link)
	const size = 1 << 20
	// Room for one MCDF of size with its screenshot's, a byte short of two.
	env.fillMcdfLibrary(t, folder.ID, onedrive.LibraryBytes-2*(onedrive.ScreenshotReserve+size)+1)

	codes := make([]int, 2)
	start := make(chan struct{})
	var wg sync.WaitGroup
	for i := range codes {
		body, _ := json.Marshal(map[string]any{"fileName": fmt.Sprintf("Look %d.mcdf", i), "fileModified": 1, "bytes": size})
		wg.Go(func() {
			<-start
			resp, err := c.Post(env.url(fmt.Sprintf("/api/v1/mcdf-links/%d/uploads", link.ID)), "application/json", bytes.NewReader(body))
			if err != nil {
				t.Error(err)
				return
			}
			codes[i] = resp.StatusCode
			resp.Body.Close()
		})
	}
	close(start)
	wg.Wait()

	slices.Sort(codes)
	if !slices.Equal(codes, []int{http.StatusOK, http.StatusConflict}) {
		t.Fatalf("two uploads for the last room: %v", codes)
	}
	sessionsEnd(t, fake, 1)
	if lib := env.mcdfLibrary(t); lib.UsedBytes > onedrive.LibraryBytes {
		t.Fatalf("the library holds %d, over its %d", lib.UsedBytes, onedrive.LibraryBytes)
	}
}

// Revoking a link mid-upload ends its uploads: the next piece finds nothing, the session
// is let go, an MCDF that all arrived but was never finished goes from OneDrive, and the
// link opens nothing. The MCDFs that came through it stay, with its label.
func TestMcdfLinkRevokedMidUpload(t *testing.T) {
	env, fake := newMcdfEnv(t)
	folder := env.makeMcdfFolder(t, "Lune")
	link := env.makeMcdfLink(t, folder.ID, "Tara")
	c := uploader(t, env, link)

	kept := mcdfFile(1000)
	k := started(t, c, env, link.ID, "Kept.mcdf", len(kept))
	sendRest(t, c, env, k, kept)
	decodeInto(t, finishUpload(t, c, env, k.ID, realPNG(t, 64, 48), ""), http.StatusCreated, nil)

	data := mcdfFile(2 * mcdfPiece)
	u := started(t, c, env, link.ID, "Lune.mcdf", len(data))
	decodeInto(t, sendPiece(t, c, env, u.ID, 0, pieceOf(data, 0)), http.StatusOK, &u)
	whole := mcdfFile(1000)
	w := started(t, c, env, link.ID, "Sol.mcdf", len(whole))
	sendRest(t, c, env, w, whole)
	if _, ok := fake.Files()["Lune/Sol.mcdf"]; !ok || fake.Sessions() != 1 {
		t.Fatalf("before the revoke: OneDrive holds %v and %d sessions", slices.Sorted(maps.Keys(fake.Files())), fake.Sessions())
	}

	if code := status(env.del(t, fmt.Sprintf("/api/v1/mcdf-links/%d", link.ID))); code != http.StatusNoContent {
		t.Fatalf("revoking the link: %d", code)
	}
	if code := status(sendPiece(t, c, env, u.ID, mcdfPiece, pieceOf(data, mcdfPiece))); code != http.StatusNotFound {
		t.Fatalf("a piece after the revoke: %d", code)
	}
	if code := status(finishUpload(t, c, env, w.ID, realPNG(t, 64, 48), "")); code != http.StatusNotFound {
		t.Fatalf("finishing after the revoke: %d", code)
	}
	if code := status(getAs(t, c, env, publicLinkPath(link.ID))); code != http.StatusNotFound {
		t.Fatalf("the revoked link's page: %d", code)
	}
	sessionsEnd(t, fake, 0)
	files := fake.Files()
	if _, ok := files["Lune/Sol.mcdf"]; ok || len(files["Lune/Kept.mcdf"]) == 0 {
		t.Fatalf("after the revoke OneDrive holds %v", slices.Sorted(maps.Keys(files)))
	}
	if to := follow(t, visitor(t, env), env, *link.Link); to != "/link?error=invalid" {
		t.Fatalf("the revoked link sent the browser to %s", to)
	}

	lib := env.mcdfLibrary(t)
	f := lib.Folders[0]
	if len(f.Links) != 0 || len(f.Files) != 1 || f.Files[0].LinkID != nil || f.Files[0].Via != "Tara" ||
		lib.UsedBytes != f.Files[0].McdfBytes+f.Files[0].ScreenshotBytes {
		t.Fatalf("the library after the revoke: %+v", lib)
	}
}

// A browser that never opened the link reaches none of it, nor an upload through it.
func TestMcdfNeedsItsLink(t *testing.T) {
	env, _ := newMcdfEnv(t)
	folder := env.makeMcdfFolder(t, "Lune")
	link := env.makeMcdfLink(t, folder.ID, "Tara")
	u := started(t, uploader(t, env, link), env, link.ID, "Lune.mcdf", 1000)

	for name, c := range map[string]*http.Client{"a stranger": visitor(t, env), "the admin": env.client} {
		for what, resp := range map[string]*http.Response{
			"the page":   getAs(t, c, env, publicLinkPath(link.ID)),
			"a start":    startUpload(t, c, env, link.ID, "Sol.mcdf", 1000),
			"a piece":    sendPiece(t, c, env, u.ID, 0, mcdfFile(1000)),
			"the finish": finishUpload(t, c, env, u.ID, realPNG(t, 64, 48), ""),
			"a cancel":   reqAs(t, c, env, http.MethodDelete, uploadPath(u.ID), nil),
		} {
			if code := status(resp); code != http.StatusNotFound {
				t.Errorf("%s, by %s without the link: %d", what, name, code)
			}
		}
	}
}

// An upload given up frees the room it held and its session.
func TestMcdfUploadCanceled(t *testing.T) {
	env, fake := newMcdfEnv(t)
	folder := env.makeMcdfFolder(t, "Lune")
	link := env.makeMcdfLink(t, folder.ID, "Tara")
	c := uploader(t, env, link)

	u := started(t, c, env, link.ID, "Lune.mcdf", 1<<20)
	if lib := env.mcdfLibrary(t); lib.UsedBytes != 1<<20+onedrive.ScreenshotReserve {
		t.Fatalf("an upload under way holds %d", lib.UsedBytes)
	}
	if code := status(reqAs(t, c, env, http.MethodDelete, uploadPath(u.ID), nil)); code != http.StatusNoContent {
		t.Fatalf("giving up: %d", code)
	}
	if lib := env.mcdfLibrary(t); lib.UsedBytes != 0 {
		t.Fatalf("an upload given up holds %d", lib.UsedBytes)
	}
	sessionsEnd(t, fake, 0)
	if code := status(reqAs(t, c, env, http.MethodDelete, uploadPath(u.ID), nil)); code != http.StatusNotFound {
		t.Fatalf("giving up again: %d", code)
	}
}

// Folders are named uniquely ignoring case and as OneDrive allows, renamed there too,
// given a new view-only link on asking, and deleted there with their uploads under way.
func TestMcdfFolders(t *testing.T) {
	env, fake := newMcdfEnv(t)
	lune := env.makeMcdfFolder(t, "Lune")
	if code := status(env.postJSON(t, "/api/v1/mcdf-folders", map[string]any{"name": "LUNE"})); code != http.StatusConflict {
		t.Fatalf("a second folder named lune: %d", code)
	}
	if !problemAt(t, env.postJSON(t, "/api/v1/mcdf-folders", map[string]any{"name": "Why?"}), http.StatusUnprocessableEntity, "body.name") {
		t.Fatal("a name OneDrive refuses was not refused at body.name")
	}

	var f api.McdfFolder
	decodeInto(t, env.patchJSON(t, fmt.Sprintf("/api/v1/mcdf-folders/%d", lune.ID), map[string]any{"name": "Lune Hair"}), http.StatusOK, &f)
	sol := env.makeMcdfFolder(t, "Sol")
	if f.Name != "Lune Hair" || !slices.Equal(fake.Folders(), []string{"Lune Hair", "Sol"}) {
		t.Fatalf("after the rename: %q, OneDrive holds %v", f.Name, fake.Folders())
	}
	if code := status(env.patchJSON(t, fmt.Sprintf("/api/v1/mcdf-folders/%d", sol.ID), map[string]any{"name": "lune hair"})); code != http.StatusConflict {
		t.Fatalf("renamed to another's name: %d", code)
	}

	old := fake.Link("Lune Hair")
	var share api.McdfShareLink
	decodeInto(t, env.postJSON(t, fmt.Sprintf("/api/v1/mcdf-folders/%d/share-link", lune.ID), nil), http.StatusOK, &share)
	if share.Link == old || share.Link != fake.Link("Lune Hair") {
		t.Fatalf("a new view-only link %q, was %q, OneDrive has %q", share.Link, old, fake.Link("Lune Hair"))
	}

	link := env.makeMcdfLink(t, sol.ID, "Tara")
	c := uploader(t, env, link)
	started(t, c, env, link.ID, "Sol.mcdf", 1000)
	var removed api.McdfRemoved
	decodeInto(t, env.del(t, fmt.Sprintf("/api/v1/mcdf-folders/%d", sol.ID)), http.StatusOK, &removed)
	if removed.Recycled || !slices.Equal(fake.Folders(), []string{"Lune Hair"}) {
		t.Fatalf("after deleting a folder: recycled %v, OneDrive holds %v", removed.Recycled, fake.Folders())
	}
	sessionsEnd(t, fake, 0)
	if code := status(getAs(t, c, env, publicLinkPath(link.ID))); code != http.StatusNotFound {
		t.Fatalf("a deleted folder's link: %d", code)
	}
	if lib := env.mcdfLibrary(t); len(lib.Folders) != 1 || lib.Folders[0].Name != "Lune Hair" || *lib.Folders[0].ShareLink != share.Link {
		t.Fatalf("the library: %+v", lib)
	}
}

// Microsoft refusing the sign-in (a withdrawn consent, a changed password) disconnects
// OneDrive and says so; refusing the app secret keeps the connection and says that.
// Either way the library can't be reached, and connecting again brings it back.
func TestMcdfRefusedSignIn(t *testing.T) {
	for _, r := range []struct {
		name, refuse, say string
		connected         bool
	}{
		{"sign-in refused", "invalid_grant", "no longer accepts the sign-in", false},
		{"secret refused", "invalid_client", "app secret", true},
	} {
		t.Run(r.name, func(t *testing.T) {
			env, fake := newMcdfEnv(t)
			folder := env.makeMcdfFolder(t, "Lune")
			link := env.makeMcdfLink(t, folder.ID, "Tara")
			c := uploader(t, env, link)
			// Connected afresh, so no access token is held from before.
			if got := connectOneDrive(t, env, env.stopping(), fake, "code-2"); got != mcdfPage+"?onedrive=connected" {
				t.Fatalf("connecting again ended on %s", got)
			}
			fake.Refuse(r.refuse)

			if code := status(env.postJSON(t, "/api/v1/mcdf-folders", map[string]any{"name": "Sol"})); code != http.StatusServiceUnavailable {
				t.Fatalf("a folder made after Microsoft refused: %d", code)
			}
			lib := env.mcdfLibrary(t)
			if lib.OneDrive.Connected != r.connected || !strings.Contains(lib.OneDrive.Error, r.say) || len(lib.Folders) != 1 {
				t.Fatalf("the library says %+v", lib.OneDrive)
			}
			var page api.PublicMcdfLink
			decodeInto(t, getAs(t, c, env, publicLinkPath(link.ID)), http.StatusOK, &page)
			if page.Available != r.connected {
				t.Fatalf("the link's page says available %v", page.Available)
			}
			if code := status(startUpload(t, c, env, link.ID, "Lune.mcdf", 1000)); code != http.StatusServiceUnavailable {
				t.Fatalf("an upload after Microsoft refused: %d", code)
			}
			if fake.Sessions() != 0 {
				t.Fatal("an upload Microsoft couldn't be reached for opened a session")
			}

			fake.Refuse("")
			if got := connectOneDrive(t, env, env.stopping(), fake, "code-3"); got != mcdfPage+"?onedrive=connected" {
				t.Fatalf("connecting once more ended on %s", got)
			}
			if lib := env.mcdfLibrary(t); !lib.OneDrive.Connected || lib.OneDrive.Error != "" {
				t.Fatalf("connected once more, the library says %+v", lib.OneDrive)
			}
			env.makeMcdfFolder(t, "Sol")
		})
	}
}

// Only an owner signed in by a session connects or disconnects OneDrive; the way back
// from Microsoft answers once, for the start that sent the browser; and the library
// stays in the drive it was made in.
func TestMcdfConnecting(t *testing.T) {
	env, fake := newMcdfEnv(t)
	admin := env.stopping()
	st := oneDriveStatus(t, env.client, env)
	if !st.Configured || !st.SealKey || !st.Connected || !st.FullAccess || st.ConnectedAt == nil ||
		st.ConnectedBy == nil || *st.ConnectedBy != adminUser || !st.CanConnect || st.Error != "" {
		t.Fatalf("connected: %+v", st)
	}

	// Nobody is sent to sign in first.
	if to := redirected(t, visitor(t, env), env, "/api/v1/onedrive/connect"); to.String() != "/admin/login?redirect="+mcdfPage {
		t.Fatalf("connecting signed in as nobody went to %s", to)
	}
	// Staff of the page who aren't an owner see it, and may not connect or disconnect.
	staff := makeActiveUser(t, env, "tara", "tara-password", []string{"atelier-mcdf"})
	staff.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	if st := oneDriveStatus(t, staff, env); st.CanConnect || !st.Connected {
		t.Fatalf("staff see %+v", st)
	}
	if to := redirected(t, staff, env, "/api/v1/onedrive/connect"); to.String() != mcdfPage+"?onedrive=forbidden" {
		t.Fatalf("staff connecting went to %s", to)
	}
	if code := status(reqAs(t, staff, env, http.MethodDelete, "/api/v1/onedrive", nil)); code != http.StatusForbidden {
		t.Fatalf("staff disconnecting: %d", code)
	}

	// A way back with no start, Microsoft's refusal, or another state connects nothing,
	// and the start answers once.
	if to := oneDriveCallback(t, admin, env, url.Values{"code": {"x"}, "state": {"y"}}); to != mcdfPage+"?onedrive=failed" {
		t.Fatalf("a way back with no start: %s", to)
	}
	signIn := redirected(t, admin, env, "/api/v1/onedrive/connect").Query()
	if to := oneDriveCallback(t, admin, env, url.Values{"error": {"access_denied"}, "state": {signIn.Get("state")}}); to != mcdfPage+"?onedrive=denied" {
		t.Fatalf("consent refused: %s", to)
	}
	signIn = redirected(t, admin, env, "/api/v1/onedrive/connect").Query()
	fake.Expect("code-2", signIn.Get("code_challenge"))
	if to := oneDriveCallback(t, admin, env, url.Values{"code": {"code-2"}, "state": {"another"}}); to != mcdfPage+"?onedrive=failed" {
		t.Fatalf("another state: %s", to)
	}
	if to := oneDriveCallback(t, admin, env, url.Values{"code": {"code-2"}, "state": {signIn.Get("state")}}); to != mcdfPage+"?onedrive=failed" {
		t.Fatalf("the start's state, a second time: %s", to)
	}

	// Once the library has a folder, a connection to another OneDrive is refused.
	env.makeMcdfFolder(t, "Lune")
	fake.Drive("drive-2")
	if got := connectOneDrive(t, env, admin, fake, "code-3"); got != mcdfPage+"?onedrive=otherdrive" {
		t.Fatalf("connecting another drive ended on %s", got)
	}
	if st := oneDriveStatus(t, env.client, env); !st.Connected || st.Error != "" {
		t.Fatalf("after another drive was refused: %+v", st)
	}

	if code := status(env.del(t, "/api/v1/onedrive")); code != http.StatusNoContent {
		t.Fatalf("disconnecting: %d", code)
	}
	if st := oneDriveStatus(t, env.client, env); st.Connected || !st.Configured {
		t.Fatalf("disconnected: %+v", st)
	}
	if code := status(env.postJSON(t, "/api/v1/mcdf-folders", map[string]any{"name": "Kai"})); code != http.StatusServiceUnavailable {
		t.Fatalf("a folder made while disconnected: %d", code)
	}
	if lib := env.mcdfLibrary(t); len(lib.Folders) != 1 {
		t.Fatalf("disconnecting forgot the library: %+v", lib)
	}
}

// Without the Microsoft application, or without a seal key to keep the sign-in under,
// OneDrive can't be connected and the library can't be reached.
func TestMcdfOneDriveUnset(t *testing.T) {
	for _, r := range []struct {
		name         string
		app, sealKey bool
	}{
		{"no application", false, true},
		{"no seal key", true, false},
	} {
		t.Run(r.name, func(t *testing.T) {
			env := newTestEnv(t)
			if !r.sealKey {
				env.srv.SetSealer(nil)
			}
			if r.app {
				env.srv.SetOneDrive(onedrive.Config{ClientID: "senpan-test", ClientSecret: "not-a-secret"})
			}
			env.srv.SetOwners([]string{adminUser})
			env.loginAdmin(t)

			if st := oneDriveStatus(t, env.client, env); st.Configured != r.app || st.SealKey != r.sealKey || st.Connected {
				t.Fatalf("unset: %+v", st)
			}
			if to := redirected(t, env.stopping(), env, "/api/v1/onedrive/connect"); to.String() != mcdfPage+"?onedrive=unset" {
				t.Fatalf("connecting went to %s", to)
			}
			if code := status(env.postJSON(t, "/api/v1/mcdf-folders", map[string]any{"name": "Lune"})); code != http.StatusServiceUnavailable {
				t.Fatalf("a folder made without OneDrive: %d", code)
			}
		})
	}
}

// Every upload started from an address counts, carrying on included: thirty in ten
// minutes, then the next waits.
func TestMcdfUploadStartsAreLimited(t *testing.T) {
	env := newTestEnv(t)
	c := visitor(t, env)
	for range 30 {
		if code := status(startUpload(t, c, env, 999, "Lune.mcdf", 1000)); code != http.StatusNotFound {
			t.Fatalf("a start through no link: %d", code)
		}
	}
	resp := startUpload(t, c, env, 999, "Lune.mcdf", 1000)
	resp.Body.Close()
	if resp.StatusCode != http.StatusTooManyRequests || resp.Header.Get("Retry-After") == "" {
		t.Fatalf("the 31st start: %d, Retry-After %q", resp.StatusCode, resp.Header.Get("Retry-After"))
	}
}
