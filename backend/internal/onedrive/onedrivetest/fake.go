// Package onedrivetest is a stand-in for Microsoft for tests: as much of its sign-in and of
// Graph's OneDrive as the MCDF library uses, at the paths the server asks for them,
// keeping what it is sent in memory. It is Kindred Nights' fake of the same name, with
// the folder links, the permissions and the conflict behavior "rename" added.
package onedrivetest

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"path"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

// The app folder, as OneDrive names it after the application.
const appFolder = "Senpan"

// FullScope is what a sign-in gives when the owner grants everything the server asks for.
const FullScope = "Files.ReadWrite.AppFolder Files.ReadWrite"

// Fake is Microsoft. Its sign-in is at LoginURL and Graph at GraphURL.
type Fake struct {
	LoginURL string
	GraphURL string

	srv    *httptest.Server
	mu     sync.Mutex
	issued int
	// refresh is the one refresh token it takes now; each renewal hands back another.
	refresh string
	access  string
	// codes are the sign-in codes it takes, each with the PKCE challenge it was asked with.
	codes map[string]string
	// scope is what a sign-in grants, which decides whether a delete for good, the free
	// space and a link are allowed.
	scope    string
	refuse   string
	drive    string
	free     int64
	items    map[string]*Item
	root     string
	uploads  map[string]*upload
	links    map[string]link
	noShare  bool
	nextID   int
	recycled []string
	// throttle is how many more upload pieces it turns away with a 429, and busy how many
	// more Graph calls it turns away with a 503 and busyAfter's Retry-After.
	throttle  int
	busy      int
	busyAfter int
	log       []string
}

// Item is a file or a folder in the fake OneDrive.
type Item struct {
	ID      string
	Name    string
	Parent  string
	Folder  bool
	Body    []byte
	Created time.Time
}

type upload struct {
	parent, name string
	rename       bool
	size         int
	body         []byte
}

// link is a folder's view-only link: the permission's id and its address.
type link struct {
	perm, url string
}

// New starts the fake for the length of the test.
func New(t testing.TB) *Fake {
	t.Helper()
	f := &Fake{
		codes: map[string]string{}, items: map[string]*Item{}, uploads: map[string]*upload{}, links: map[string]link{},
		scope: FullScope, drive: "drive-1", free: 1 << 40,
	}
	f.srv = httptest.NewServer(http.HandlerFunc(f.serve))
	t.Cleanup(f.srv.Close)
	f.LoginURL = f.srv.URL + "/login"
	f.GraphURL = f.srv.URL + "/graph"
	return f
}

// Grant is a refresh token the fake takes, as a sign-in would have given.
func (f *Fake) Grant() string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.mint()
}

func (f *Fake) mint() string {
	f.issued++
	f.refresh = "rt-" + strconv.Itoa(f.issued)
	f.access = "at-" + strconv.Itoa(f.issued)
	return f.refresh
}

// Expect makes code a sign-in code the fake exchanges, for the verifier whose S256
// challenge is the one given.
func (f *Fake) Expect(code, challenge string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.codes[code] = challenge
}

// Scope is what the sign-in grants from now on: FullScope, or "Files.ReadWrite.AppFolder"
// alone, under which a delete for good, the free space and a link are refused.
func (f *Fake) Scope(scope string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.scope = scope
}

// Drive makes the signed-in account's OneDrive the one with that id, as signing in with
// another Microsoft account does.
func (f *Fake) Drive(id string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.drive = id
}

// Free is how much room the OneDrive has; a piece of a file bigger than it is refused.
func (f *Fake) Free(n int64) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.free = n
}

// Refuse makes every renewal of the sign-in fail with Microsoft's error code, such as
// invalid_grant or invalid_client; "" takes it back.
func (f *Fake) Refuse(code string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.refuse = code
}

// RefuseSharing turns sharing off on the account, so a link is refused, or back on.
func (f *Fake) RefuseSharing(off bool) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.noShare = off
}

// Throttle turns away the next n upload pieces with a 429, as Microsoft does when busy.
func (f *Fake) Throttle(n int) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.throttle = n
}

// Busy turns away the next n Graph calls with a 503, asking for retryAfter seconds.
func (f *Fake) Busy(n, retryAfter int) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.busy, f.busyAfter = n, retryAfter
}

// Refresh is the refresh token the fake takes now.
func (f *Fake) Refresh() string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.refresh
}

// Files are the files in the app folder by their paths below it ("Lune/Lune.mcdf").
func (f *Fake) Files() map[string][]byte {
	f.mu.Lock()
	defer f.mu.Unlock()
	out := map[string][]byte{}
	for _, it := range f.items {
		if !it.Folder {
			out[f.pathOf(it)] = it.Body
		}
	}
	return out
}

// Folders are the folders below the app folder.
func (f *Fake) Folders() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	var out []string
	for _, it := range f.items {
		if it.Folder && it.ID != f.root {
			out = append(out, f.pathOf(it))
		}
	}
	slices.Sort(out)
	return out
}

// Recycled are the paths of the items sent to the recycle bin rather than deleted for good.
func (f *Fake) Recycled() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]string(nil), f.recycled...)
}

// Sessions is how many upload sessions are open.
func (f *Fake) Sessions() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return len(f.uploads)
}

// ForgetSessions drops every upload session, as Microsoft does one that expired.
func (f *Fake) ForgetSessions() {
	f.mu.Lock()
	defer f.mu.Unlock()
	clear(f.uploads)
}

// Link is the view-only link of the folder at a path below the app folder, or "".
func (f *Fake) Link(pathBelow string) string {
	f.mu.Lock()
	defer f.mu.Unlock()
	if it := f.at(pathBelow); it != nil {
		return f.links[it.ID].url
	}
	return ""
}

// Unshare removes a folder's link, as the owner might in OneDrive.
func (f *Fake) Unshare(pathBelow string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if it := f.at(pathBelow); it != nil {
		delete(f.links, it.ID)
	}
}

// ID is the id of the item at a path below the app folder, or "".
func (f *Fake) ID(pathBelow string) string {
	f.mu.Lock()
	defer f.mu.Unlock()
	if it := f.at(pathBelow); it != nil {
		return it.ID
	}
	return ""
}

// Put puts a file at a path below the app folder, making its folders, as the owner might,
// and returns its id.
func (f *Fake) Put(pathBelow string, body []byte) string {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.ensureRoot()
	parent := f.root
	parts := strings.Split(pathBelow, "/")
	for _, name := range parts[:len(parts)-1] {
		folder := f.childNamed(parent, name)
		if folder == nil {
			folder = f.add(parent, name, true, nil)
		}
		parent = folder.ID
	}
	return f.put(parent, parts[len(parts)-1], body).ID
}

// Remove deletes an item and what is in it, as the owner might in OneDrive.
func (f *Fake) Remove(pathBelow string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if it := f.at(pathBelow); it != nil {
		f.drop(it)
	}
}

// Move puts an item at a new path below the app folder, whose folder is there already, as
// the owner might in OneDrive; a new name alone renames it.
func (f *Fake) Move(from, to string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	it := f.at(from)
	parent := f.root
	if dir := path.Dir(to); dir != "." {
		parent = f.at(dir).ID
	}
	it.Parent, it.Name = parent, path.Base(to)
}

// Log is every request the fake has had, as "METHOD path".
func (f *Fake) Log() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]string(nil), f.log...)
}

func (f *Fake) at(pathBelow string) *Item {
	for _, it := range f.items {
		if it.ID != f.root && f.pathOf(it) == pathBelow {
			return it
		}
	}
	return nil
}

func (f *Fake) pathOf(it *Item) string {
	var parts []string
	for it != nil && it.ID != f.root {
		parts = append([]string{it.Name}, parts...)
		it = f.items[it.Parent]
	}
	return strings.Join(parts, "/")
}

// view is an item as Graph describes it.
func (f *Fake) view(it *Item) map[string]any {
	v := map[string]any{
		"id": it.ID, "name": it.Name, "size": len(it.Body), "createdDateTime": it.Created.UTC().Format(time.RFC3339),
		"parentReference": map[string]string{"id": it.Parent, "driveId": f.drive},
	}
	if it.Folder {
		v["folder"] = map[string]any{"childCount": 0}
	} else {
		v["file"] = map[string]any{}
		v["@microsoft.graph.downloadUrl"] = f.srv.URL + "/download/" + it.ID
	}
	return v
}

func (f *Fake) full() bool {
	return slices.Contains(strings.Fields(f.scope), "Files.ReadWrite")
}

func (f *Fake) serve(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.log = append(f.log, r.Method+" "+r.URL.Path)
	switch {
	case r.URL.Path == "/login/token":
		f.token(w, r)
	case strings.HasPrefix(r.URL.Path, "/upload/"):
		f.session(w, r, strings.TrimPrefix(r.URL.Path, "/upload/"))
	case strings.HasPrefix(r.URL.Path, "/download/"):
		f.download(w, r, strings.TrimPrefix(r.URL.Path, "/download/"))
	case r.URL.Path == "/graph/me/drive" || strings.HasPrefix(r.URL.Path, "/graph/me/drive/"):
		if r.Header.Get("Authorization") != "Bearer "+f.access || f.access == "" {
			refuse(w, http.StatusUnauthorized, "InvalidAuthenticationToken", "the token is not the one issued")
			return
		}
		if f.busy > 0 {
			f.busy--
			w.Header().Set("Retry-After", strconv.Itoa(f.busyAfter))
			refuse(w, http.StatusServiceUnavailable, "serviceNotAvailable", "try later")
			return
		}
		f.graph(w, r, strings.TrimPrefix(strings.TrimPrefix(r.URL.Path, "/graph/me/drive"), "/"))
	default:
		http.NotFound(w, r)
	}
}

func refuse(w http.ResponseWriter, status int, code, message string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]any{"error": map[string]string{"code": code, "message": message}})
}

func answer(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

func (f *Fake) token(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseForm(); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	turnDown := func(code string) {
		answer(w, http.StatusBadRequest, map[string]string{"error": code, "error_description": "AADSTS: turned down"})
	}
	switch r.PostForm.Get("grant_type") {
	case "authorization_code":
		challenge, ok := f.codes[r.PostForm.Get("code")]
		sum := sha256.Sum256([]byte(r.PostForm.Get("code_verifier")))
		if !ok || base64.RawURLEncoding.EncodeToString(sum[:]) != challenge {
			turnDown("invalid_grant")
			return
		}
		delete(f.codes, r.PostForm.Get("code"))
	case "refresh_token":
		if f.refuse != "" {
			turnDown(f.refuse)
			return
		}
		if r.PostForm.Get("refresh_token") != f.refresh || f.refresh == "" {
			turnDown("invalid_grant")
			return
		}
	default:
		turnDown("unsupported_grant_type")
		return
	}
	if r.PostForm.Get("client_secret") == "" {
		turnDown("invalid_client")
		return
	}
	refresh := f.mint()
	answer(w, http.StatusOK, map[string]any{"token_type": "Bearer", "access_token": f.access, "expires_in": 3600,
		"refresh_token": refresh, "scope": f.scope})
}

func (f *Fake) ensureRoot() {
	if f.root == "" {
		f.root = "app-root"
		f.items[f.root] = &Item{ID: f.root, Name: appFolder, Parent: "root", Folder: true, Created: time.Now()}
	}
}

func (f *Fake) graph(w http.ResponseWriter, r *http.Request, rest string) {
	switch {
	case rest == "" && r.Method == http.MethodGet:
		if !f.full() {
			refuse(w, http.StatusForbidden, "accessDenied", "the drive's quota needs Files.Read")
			return
		}
		answer(w, http.StatusOK, map[string]any{"id": f.drive, "quota": map[string]any{"remaining": f.free}})
		return
	case rest == "special/approot" && r.Method == http.MethodGet:
		f.ensureRoot()
		answer(w, http.StatusOK, f.view(f.items[f.root]))
		return
	}
	rest, ok := strings.CutPrefix(rest, "items/")
	if !ok {
		http.NotFound(w, r)
		return
	}
	// By path below an item: items/{parent}:/{name}, with an action after another ":/".
	if parent, below, ok := strings.Cut(rest, ":/"); ok {
		name, action, _ := strings.Cut(below, ":/")
		f.byPath(w, r, parent, name, action)
		return
	}
	id, action, _ := strings.Cut(rest, "/")
	it := f.items[id]
	if it == nil {
		refuse(w, http.StatusNotFound, "itemNotFound", "no such item")
		return
	}
	switch {
	case action == "children" && r.Method == http.MethodPost:
		f.makeFolder(w, r, id)
	case action == "" && r.Method == http.MethodGet:
		answer(w, http.StatusOK, f.view(it))
	case action == "" && r.Method == http.MethodPatch:
		f.patch(w, r, it)
	case action == "" && r.Method == http.MethodDelete:
		f.recycled = append(f.recycled, f.pathOf(it))
		f.drop(it)
		w.WriteHeader(http.StatusNoContent)
	case action == "permanentDelete" && r.Method == http.MethodPost:
		if !f.full() {
			refuse(w, http.StatusForbidden, "accessDenied", "a delete for good needs Files.ReadWrite")
			return
		}
		f.drop(it)
		w.WriteHeader(http.StatusNoContent)
	case action == "createLink" && r.Method == http.MethodPost:
		f.createLink(w, r, it)
	case action == "permissions" && r.Method == http.MethodGet:
		values := []any{}
		if l, ok := f.links[it.ID]; ok {
			values = append(values, map[string]any{"id": l.perm, "link": map[string]string{"webUrl": l.url}})
		}
		answer(w, http.StatusOK, map[string]any{"value": values})
	case strings.HasPrefix(action, "permissions/") && r.Method == http.MethodDelete:
		if l, ok := f.links[it.ID]; !ok || l.perm != strings.TrimPrefix(action, "permissions/") {
			refuse(w, http.StatusNotFound, "itemNotFound", "no such permission")
			return
		}
		delete(f.links, it.ID)
		w.WriteHeader(http.StatusNoContent)
	default:
		http.NotFound(w, r)
	}
}

// createLink makes a folder's view-only link for anyone, or hands back the one it has.
func (f *Fake) createLink(w http.ResponseWriter, r *http.Request, it *Item) {
	var body struct {
		Type  string `json:"type"`
		Scope string `json:"scope"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	switch {
	case body.Type != "view" || body.Scope != "anonymous":
		refuse(w, http.StatusBadRequest, "invalidRequest", "not a link the fake makes")
		return
	case !f.full() || f.noShare:
		refuse(w, http.StatusForbidden, "accessDenied", "sharing is turned off for this account")
		return
	}
	status := http.StatusOK
	l, ok := f.links[it.ID]
	if !ok {
		f.nextID++
		l = link{perm: "perm-" + strconv.Itoa(f.nextID), url: "https://1drv.ms/f/s!share-" + strconv.Itoa(f.nextID)}
		f.links[it.ID] = l
		status = http.StatusCreated
	}
	answer(w, status, map[string]any{"id": l.perm, "link": map[string]string{"type": "view", "scope": "anonymous", "webUrl": l.url}})
}

func (f *Fake) makeFolder(w http.ResponseWriter, r *http.Request, parent string) {
	var body map[string]any
	_ = json.NewDecoder(r.Body).Decode(&body)
	name, _ := body["name"].(string)
	if f.childNamed(parent, name) != nil {
		if body["@microsoft.graph.conflictBehavior"] != "rename" {
			refuse(w, http.StatusConflict, "nameAlreadyExists", "an item of that name is there")
			return
		}
		name = f.numbered(parent, name, true)
	}
	answer(w, http.StatusCreated, f.view(f.add(parent, name, true, nil)))
}

// patch renames an item, moves it to another folder, or both.
func (f *Fake) patch(w http.ResponseWriter, r *http.Request, it *Item) {
	var body struct {
		Name   string `json:"name"`
		Parent *struct {
			ID string `json:"id"`
		} `json:"parentReference"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	parent, name := it.Parent, it.Name
	if body.Parent != nil && body.Parent.ID != "" {
		if f.items[body.Parent.ID] == nil {
			refuse(w, http.StatusNotFound, "itemNotFound", "no such folder")
			return
		}
		parent = body.Parent.ID
	}
	if body.Name != "" {
		name = body.Name
	}
	if other := f.childNamed(parent, name); other != nil && other != it {
		refuse(w, http.StatusConflict, "nameAlreadyExists", "an item of that name is there")
		return
	}
	it.Parent, it.Name = parent, name
	answer(w, http.StatusOK, f.view(it))
}

func (f *Fake) byPath(w http.ResponseWriter, r *http.Request, parent, name, action string) {
	if f.items[parent] == nil {
		refuse(w, http.StatusNotFound, "itemNotFound", "no such folder")
		return
	}
	switch {
	case action == "" && r.Method == http.MethodGet:
		if it := f.childNamed(parent, name); it != nil {
			answer(w, http.StatusOK, f.view(it))
			return
		}
		refuse(w, http.StatusNotFound, "itemNotFound", "no such item")
	case action == "content" && r.Method == http.MethodPut:
		body, _ := io.ReadAll(r.Body)
		if f.childNamed(parent, name) != nil {
			if r.URL.Query().Get("@microsoft.graph.conflictBehavior") != "rename" {
				refuse(w, http.StatusConflict, "nameAlreadyExists", "an item of that name is there")
				return
			}
			name = f.numbered(parent, name, false)
		}
		answer(w, http.StatusCreated, f.view(f.put(parent, name, body)))
	case action == "createUploadSession" && r.Method == http.MethodPost:
		f.openSession(w, r, &upload{parent: parent, name: name})
	default:
		http.NotFound(w, r)
	}
}

// openSession opens an upload session, refusing at once, with the conflict behavior fail, a
// name already taken. It refuses one that gives the file's size, as a personal OneDrive
// does (Kindred's finding of 2026-12-07), though Graph's reference lists it.
func (f *Fake) openSession(w http.ResponseWriter, r *http.Request, up *upload) {
	var body struct {
		Item struct {
			Conflict string `json:"@microsoft.graph.conflictBehavior"`
			FileSize *int64 `json:"fileSize"`
		} `json:"item"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	if body.Item.FileSize != nil {
		refuse(w, http.StatusBadRequest, "invalidRequest", "Invalid request")
		return
	}
	if body.Item.Conflict == "fail" && f.childNamed(up.parent, up.name) != nil {
		refuse(w, http.StatusConflict, "nameAlreadyExists", "an item of that name is there")
		return
	}
	up.rename = body.Item.Conflict == "rename"
	f.nextID++
	id := "s" + strconv.Itoa(f.nextID)
	f.uploads[id] = up
	answer(w, http.StatusOK, map[string]any{"uploadUrl": f.srv.URL + "/upload/" + id, "nextExpectedRanges": []string{"0-"}})
}

// session takes one piece of an upload session, which must come in order and carry no token,
// answers how far it has got, or ends it.
func (f *Fake) session(w http.ResponseWriter, r *http.Request, id string) {
	up := f.uploads[id]
	if up == nil {
		refuse(w, http.StatusNotFound, "itemNotFound", "no such upload session")
		return
	}
	if r.Header.Get("Authorization") != "" {
		refuse(w, http.StatusUnauthorized, "unauthenticated", "an upload session's address takes no token")
		return
	}
	switch r.Method {
	case http.MethodDelete:
		delete(f.uploads, id)
		w.WriteHeader(http.StatusNoContent)
		return
	case http.MethodGet:
		answer(w, http.StatusOK, map[string]any{"nextExpectedRanges": []string{strconv.Itoa(len(up.body)) + "-"}})
		return
	}
	if f.throttle > 0 {
		f.throttle--
		w.Header().Set("Retry-After", "7")
		refuse(w, http.StatusTooManyRequests, "activityLimitReached", "slow down")
		return
	}
	var start, end, size int
	if _, err := fmt.Sscanf(r.Header.Get("Content-Range"), "bytes %d-%d/%d", &start, &end, &size); err != nil || start != len(up.body) {
		refuse(w, http.StatusRequestedRangeNotSatisfiable, "invalidRange", "the piece is not the next")
		return
	}
	body, _ := io.ReadAll(r.Body)
	last := end+1 == size
	if len(body) != end-start+1 || len(body) > 60<<20 || (!last && len(body)%(320<<10) != 0) || (up.size != 0 && size != up.size) {
		refuse(w, http.StatusBadRequest, "invalidRequest", "the piece is not one Microsoft takes")
		return
	}
	// The session learns the file's size from its first piece, and a drive without the room
	// refuses the piece.
	up.size = size
	if int64(size) > f.free {
		refuse(w, http.StatusInsufficientStorage, "quotaLimitReached", "insufficient space")
		return
	}
	up.body = append(up.body, body...)
	if !last {
		answer(w, http.StatusAccepted, map[string]any{"nextExpectedRanges": []string{strconv.Itoa(len(up.body)) + "-"}})
		return
	}
	delete(f.uploads, id)
	name := up.name
	if f.childNamed(up.parent, name) != nil {
		if !up.rename {
			refuse(w, http.StatusConflict, "nameAlreadyExists", "an item of that name is there")
			return
		}
		name = f.numbered(up.parent, name, false)
	}
	answer(w, http.StatusCreated, f.view(f.put(up.parent, name, up.body)))
}

// download serves a file from the address Graph gives for it, with no token, honoring ranges.
func (f *Fake) download(w http.ResponseWriter, r *http.Request, id string) {
	it := f.items[id]
	if it == nil || it.Folder {
		http.NotFound(w, r)
		return
	}
	if r.Header.Get("Authorization") != "" {
		http.Error(w, "a download address takes no token", http.StatusUnauthorized)
		return
	}
	w.Header().Set("Content-Disposition", `attachment; filename="`+it.Name+`"`)
	http.ServeContent(w, r, it.Name, it.Created, bytes.NewReader(it.Body))
}

// DownloadURL is the address the fake gives for downloading the file of that id.
func (f *Fake) DownloadURL(id string) string {
	return f.srv.URL + "/download/" + id
}

func (f *Fake) childNamed(parent, name string) *Item {
	for _, it := range f.items {
		if it.Parent == parent && strings.EqualFold(it.Name, name) {
			return it
		}
	}
	return nil
}

// numbered is the name OneDrive gives an item whose name is taken in parent under the
// conflict behavior rename: a number after the name, before a file's extension
// ("Lune 1.mcdf").
func (f *Fake) numbered(parent, name string, folder bool) string {
	ext := path.Ext(name)
	if folder {
		ext = ""
	}
	base := strings.TrimSuffix(name, ext)
	candidate := name
	for n := 1; f.childNamed(parent, candidate) != nil; n++ {
		candidate = base + " " + strconv.Itoa(n) + ext
	}
	return candidate
}

func (f *Fake) add(parent, name string, folder bool, body []byte) *Item {
	f.nextID++
	it := &Item{ID: fmt.Sprintf("item-%03d", f.nextID), Name: name, Parent: parent, Folder: folder, Body: body, Created: time.Now()}
	f.items[it.ID] = it
	return it
}

// drop deletes an item and what is in it, with its link.
func (f *Fake) drop(it *Item) {
	delete(f.items, it.ID)
	delete(f.links, it.ID)
	for _, kid := range f.items {
		if kid.Parent == it.ID {
			f.drop(kid)
		}
	}
}

// put makes a file, or puts the body in the one of that name.
func (f *Fake) put(parent, name string, body []byte) *Item {
	it := f.childNamed(parent, name)
	if it == nil {
		it = f.add(parent, name, false, nil)
	}
	it.Body = body
	return it
}
