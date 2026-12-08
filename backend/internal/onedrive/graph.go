package onedrive

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// PieceBytes is how much of an MCDF one request of an upload session carries: 96 of the
// 320 KiB units Microsoft counts pieces in, well under the 60 MiB a request may hold, the
// 100 MB Cloudflare takes and the 48 MB Apache takes on the upload route
// (deploy/apache-vhost.conf), and little to send again when one fails.
const PieceBytes = 96 * 320 << 10

const (
	// callTimeout bounds one call to Graph, and pieceTimeout one piece of an MCDF.
	callTimeout  = time.Minute
	pieceTimeout = 10 * time.Minute
	// The daily check sends a request Microsoft turns away for now (429, or a 5xx) again
	// after its Retry-After, up to tries times in all, waiting no longer than longestWait
	// at once.
	tries       = 5
	firstWait   = 30 * time.Second
	longestWait = 10 * time.Minute
	// A page's call waits once, and only when Microsoft asks for no more than pageWait.
	pageWait = 3 * time.Second
	// maxAnswer is the most of an answer read.
	maxAnswer = 1 << 20
)

// graph is a call's way to the owner's OneDrive. api carries the owner's token; plain is
// for an upload session's address and a download's, which carry their own authority and
// must not be sent the token. patient is the daily check, which waits as long as
// Microsoft asks; a page's call does not.
type graph struct {
	s       *Service
	api     *http.Client
	plain   *http.Client
	patient bool
}

// Item is what Graph says of a file or folder.
type Item struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Size    int64  `json:"size"`
	Created string `json:"createdDateTime"`
	Parent  struct {
		ID      string `json:"id"`
		DriveID string `json:"driveId"`
	} `json:"parentReference"`
	Folder   *struct{} `json:"folder"`
	Download string    `json:"@microsoft.graph.downloadUrl"`
}

// graphError is a refusal from Graph, with the code and words it gave.
type graphError struct {
	Status     int
	Code       string
	Message    string
	RetryAfter time.Duration
}

func (e *graphError) Error() string {
	if e.Code == "" {
		return strconv.Itoa(e.Status)
	}
	return fmt.Sprintf("%d %s: %s", e.Status, e.Code, e.Message)
}

func isStatus(err error, status int) bool {
	var ge *graphError
	return errors.As(err, &ge) && ge.Status == status
}

// busyStatus is an answer that asks to be tried again later. 507, a full drive, is not one.
func busyStatus(status int) bool {
	switch status {
	case http.StatusTooManyRequests, http.StatusInternalServerError, http.StatusBadGateway,
		http.StatusServiceUnavailable, http.StatusGatewayTimeout:
		return true
	}
	return false
}

// request is one call: a JSON body, raw bytes, or a stream read once of length bytes,
// and where its JSON answer goes.
type request struct {
	method      string
	url         string
	client      *http.Client
	json        any
	raw         []byte
	stream      io.Reader
	length      int64
	contentType string
	header      http.Header
	timeout     time.Duration
	out         any
}

// send makes the call, sending it again while Microsoft says to wait: the daily check as
// long as it asks, a page's call once and briefly. A stream is sent once, since it can't
// be read again.
func (g *graph) send(ctx context.Context, r request) (int, error) {
	if r.json != nil {
		b, err := json.Marshal(r.json)
		if err != nil {
			return 0, err
		}
		r.raw, r.contentType = b, "application/json"
	}
	if r.timeout == 0 {
		r.timeout = callTimeout
	}
	for try := 1; ; try++ {
		status, err := g.once(ctx, r)
		var ge *graphError
		if !errors.As(err, &ge) || !busyStatus(ge.Status) || r.stream != nil {
			return status, err
		}
		wait := ge.RetryAfter
		if g.patient {
			if try >= tries {
				return status, err
			}
			if wait <= 0 {
				wait = firstWait * time.Duration(try)
			}
			wait = min(wait, longestWait)
		} else if try >= 2 || wait <= 0 || wait > pageWait {
			return status, err
		}
		if err := g.s.wait(ctx, wait); err != nil {
			return 0, err
		}
	}
}

func (g *graph) once(ctx context.Context, r request) (int, error) {
	ctx, cancel := context.WithTimeout(ctx, r.timeout)
	defer cancel()
	var body io.Reader = bytes.NewReader(r.raw)
	if r.stream != nil {
		body = r.stream
	}
	req, err := http.NewRequestWithContext(ctx, r.method, r.url, body)
	if err != nil {
		return 0, err
	}
	if r.stream != nil {
		req.ContentLength = r.length
	}
	if r.contentType != "" {
		req.Header.Set("Content-Type", r.contentType)
	}
	maps.Copy(req.Header, r.header)
	client := r.client
	if client == nil {
		client = g.api
	}
	resp, err := client.Do(req)
	if err != nil {
		return 0, err
	}
	defer func() { _ = resp.Body.Close() }() // read to the end: closing it has nothing to report
	answer, err := io.ReadAll(io.LimitReader(resp.Body, maxAnswer))
	if err != nil {
		return resp.StatusCode, err
	}
	if resp.StatusCode >= 300 {
		ge := &graphError{Status: resp.StatusCode}
		if secs, err := strconv.Atoi(resp.Header.Get("Retry-After")); err == nil && secs >= 0 {
			ge.RetryAfter = time.Duration(secs) * time.Second
		}
		var said struct {
			Error struct {
				Code    string `json:"code"`
				Message string `json:"message"`
			} `json:"error"`
		}
		if json.Unmarshal(answer, &said) == nil {
			ge.Code, ge.Message = said.Error.Code, said.Error.Message
		}
		return resp.StatusCode, ge
	}
	if r.out != nil && len(answer) > 0 {
		if err := json.Unmarshal(answer, r.out); err != nil {
			return resp.StatusCode, fmt.Errorf("graph answer: %w", err)
		}
	}
	return resp.StatusCode, nil
}

func (g *graph) at(path string) string {
	return g.s.graphURL + path
}

// itemPath is the address of an item by its id, and child of a name inside it, to which
// an action on it adds ":/" and the action.
func itemPath(id string) string {
	return "/me/drive/items/" + url.PathEscape(id)
}

func child(parent, name string) string {
	return itemPath(parent) + ":/" + url.PathEscape(name)
}

// act is the address of an action on an item: after ":/" on one named by its path, after
// "/" on one named by its id.
func act(path, action string) string {
	if strings.Contains(path, ":/") {
		return path + ":/" + action
	}
	return path + "/" + action
}

// appFolder is the server's own folder, Apps/Senpan, which OneDrive makes the first time
// it is asked for.
func (g *graph) appFolder(ctx context.Context) (Item, error) {
	var it Item
	_, err := g.send(ctx, request{method: http.MethodGet, url: g.at("/me/drive/special/approot"), out: &it})
	return it, err
}

// root is the app folder's id: the one the connection kept, or asked for again.
func (g *graph) root(ctx context.Context) (string, error) {
	row, err := g.s.read().GetOneDrive(ctx)
	if err != nil {
		return "", err
	}
	if row.FolderID != "" {
		return row.FolderID, nil
	}
	it, err := g.appFolder(ctx)
	if err != nil {
		return "", err
	}
	return it.ID, g.s.keepAppFolder(ctx, it)
}

// driveOf is the OneDrive an item is in: its parent's drive, or the part of a personal
// account's item id before the "!".
func driveOf(it Item) string {
	if it.Parent.DriveID != "" {
		return it.Parent.DriveID
	}
	drive, _, _ := strings.Cut(it.ID, "!")
	return drive
}

// getItem is what Graph says of an item, by its id.
func (g *graph) getItem(ctx context.Context, id string) (Item, error) {
	var it Item
	_, err := g.send(ctx, request{method: http.MethodGet, url: g.at(itemPath(id)), out: &it})
	return it, err
}

// childNamed is the item of that name in a folder.
func (g *graph) childNamed(ctx context.Context, parent, name string) (Item, error) {
	var it Item
	_, err := g.send(ctx, request{method: http.MethodGet, url: g.at(child(parent, name)), out: &it})
	return it, err
}

// makeFolder makes a folder of that name in parent; one of that name there already is a
// 409, or numbered by OneDrive under the conflict behavior rename.
func (g *graph) makeFolder(ctx context.Context, parent, name, conflict string) (Item, error) {
	var it Item
	_, err := g.send(ctx, request{method: http.MethodPost, url: g.at(itemPath(parent) + "/children"),
		json: map[string]any{"name": name, "folder": map[string]any{}, "@microsoft.graph.conflictBehavior": conflict}, out: &it})
	return it, err
}

// rename gives an item a new name in its folder.
func (g *graph) rename(ctx context.Context, id, name string) error {
	_, err := g.send(ctx, request{method: http.MethodPatch, url: g.at(itemPath(id)), json: map[string]string{"name": name}})
	return err
}

// putSmall puts a file of a size one request carries in a folder, numbered by OneDrive
// when one of that name is there, and answers the file.
func (g *graph) putSmall(ctx context.Context, folder, name, contentType string, body []byte) (Item, error) {
	var it Item
	_, err := g.send(ctx, request{method: http.MethodPut,
		url: g.at(act(child(folder, name), "content")) + "?@microsoft.graph.conflictBehavior=rename",
		raw: body, contentType: contentType, out: &it})
	return it, err
}

// openSession opens an upload session for a new file of that name in a folder, which
// OneDrive numbers when one of that name is there by the time the last piece is in. It
// never gives Microsoft the file's size, which a personal OneDrive refuses (400
// invalidRequest, Kindred's finding of 2026-12-07), so a drive without the room refuses
// the piece it cannot take (507) instead.
func (g *graph) openSession(ctx context.Context, folder, name string) (string, error) {
	var session struct {
		UploadURL string `json:"uploadUrl"`
	}
	_, err := g.send(ctx, request{method: http.MethodPost, url: g.at(act(child(folder, name), "createUploadSession")),
		json: map[string]any{"item": map[string]any{"@microsoft.graph.conflictBehavior": "rename"}}, out: &session})
	if err != nil {
		return "", err
	}
	if session.UploadURL == "" {
		return "", errors.New("graph: an upload session with no address")
	}
	return session.UploadURL, nil
}

// sessionAt is how far an upload session has got: the start of the first range
// Microsoft still expects.
func (g *graph) sessionAt(ctx context.Context, uploadURL string) (int64, error) {
	var status struct {
		Next []string `json:"nextExpectedRanges"`
	}
	if _, err := g.send(ctx, request{method: http.MethodGet, url: uploadURL, client: g.plain, out: &status}); err != nil {
		return 0, err
	}
	return rangeStart(status.Next)
}

// rangeStart reads the first of Microsoft's expected ranges ("26214400-" or "0-1023").
func rangeStart(ranges []string) (int64, error) {
	if len(ranges) == 0 {
		return 0, errors.New("graph: an upload session that expects nothing")
	}
	start, _, _ := strings.Cut(ranges[0], "-")
	return strconv.ParseInt(start, 10, 64)
}

// putPiece sends one piece of an upload session, n bytes read from piece as they come.
// Microsoft answers with the ranges it still expects, or with the file once the last
// piece is in.
func (g *graph) putPiece(ctx context.Context, uploadURL string, offset, size int64, piece io.Reader, n int64) (int64, Item, error) {
	var answer struct {
		Item
		Next []string `json:"nextExpectedRanges"`
	}
	header := http.Header{"Content-Range": {fmt.Sprintf("bytes %d-%d/%d", offset, offset+n-1, size)}}
	status, err := g.send(ctx, request{method: http.MethodPut, url: uploadURL, client: g.plain, stream: piece, length: n,
		contentType: "application/octet-stream", header: header, timeout: pieceTimeout, out: &answer})
	if err != nil {
		return 0, Item{}, err
	}
	if status == http.StatusOK || status == http.StatusCreated {
		if answer.ID == "" {
			return 0, Item{}, errors.New("graph: an upload that finished with no file")
		}
		return size, answer.Item, nil
	}
	next, err := rangeStart(answer.Next)
	return next, Item{}, err
}

// endSession lets Microsoft drop the pieces of an upload given up on. It is a courtesy:
// an abandoned session expires on its own.
func (g *graph) endSession(uploadURL string) {
	ctx, cancel := context.WithTimeout(context.Background(), callTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodDelete, uploadURL, nil)
	if err != nil {
		return
	}
	if resp, err := g.plain.Do(req); err == nil {
		_ = resp.Body.Close()
	}
}

// remove deletes an item, and what is in a folder, for good, past the recycle bin, and
// when Microsoft refuses that, as it does a sign-in without Files.ReadWrite, sends it to
// the recycle bin instead, saying so. An item already gone is not an error.
func (g *graph) remove(ctx context.Context, id string) (bool, error) {
	_, err := g.send(ctx, request{method: http.MethodPost, url: g.at(itemPath(id) + "/permanentDelete")})
	var ge *graphError
	refused := errors.As(err, &ge)
	switch {
	case err == nil, isStatus(err, http.StatusNotFound):
		return false, nil
	case !refused || busyStatus(ge.Status):
		return false, err
	}
	g.s.logger.Info("onedrive: a delete for good was refused, so the item goes to the recycle bin", "status", ge.Status, "code", ge.Code)
	_, err = g.send(ctx, request{method: http.MethodDelete, url: g.at(itemPath(id))})
	if isStatus(err, http.StatusNotFound) {
		return false, nil
	}
	return err == nil, err
}

// createLink is a folder's view-only link for anyone who holds it, and the id of the
// permission that is the link at Microsoft. Microsoft hands back the link already there
// when the item has one of this kind.
func (g *graph) createLink(ctx context.Context, id string) (string, string, error) {
	var perm struct {
		ID   string `json:"id"`
		Link struct {
			WebURL string `json:"webUrl"`
		} `json:"link"`
	}
	_, err := g.send(ctx, request{method: http.MethodPost, url: g.at(itemPath(id) + "/createLink"),
		json: map[string]string{"type": "view", "scope": "anonymous"}, out: &perm})
	if err != nil {
		return "", "", err
	}
	if perm.ID == "" || perm.Link.WebURL == "" {
		return "", "", errors.New("graph: a link with no address")
	}
	return perm.Link.WebURL, perm.ID, nil
}

// deletePermission ends one of an item's permissions, such as a link. One already gone
// is not an error.
func (g *graph) deletePermission(ctx context.Context, id, permission string) error {
	_, err := g.send(ctx, request{method: http.MethodDelete, url: g.at(itemPath(id) + "/permissions/" + url.PathEscape(permission))})
	if isStatus(err, http.StatusNotFound) {
		return nil
	}
	return err
}

// permissions are the ids of an item's permissions.
func (g *graph) permissions(ctx context.Context, id string) ([]string, error) {
	var list struct {
		Value []struct {
			ID string `json:"id"`
		} `json:"value"`
	}
	if _, err := g.send(ctx, request{method: http.MethodGet, url: g.at(itemPath(id) + "/permissions"), out: &list}); err != nil {
		return nil, err
	}
	ids := make([]string, 0, len(list.Value))
	for _, p := range list.Value {
		ids = append(ids, p.ID)
	}
	return ids, nil
}

// freeSpace is what the owner's OneDrive has free, or -1 when Microsoft does not say, as
// it does not to a sign-in without Files.ReadWrite.
func (g *graph) freeSpace(ctx context.Context) int64 {
	var drive struct {
		Quota *struct {
			Remaining int64 `json:"remaining"`
		} `json:"quota"`
	}
	if _, err := g.send(ctx, request{method: http.MethodGet, url: g.at("/me/drive?$select=quota"), out: &drive}); err != nil || drive.Quota == nil {
		if err != nil {
			g.s.logger.Info("onedrive: the free space was not given", "error", err)
		}
		return -1
	}
	return drive.Quota.Remaining
}

// download opens a file from the address Microsoft gives for downloading it, which
// carries no sign-in, refusing one past limit bytes.
func (g *graph) download(ctx context.Context, id string, limit int64) (io.ReadCloser, Item, error) {
	it, err := g.getItem(ctx, id)
	if err != nil {
		return nil, Item{}, err
	}
	if it.Download == "" {
		return nil, Item{}, &graphError{Status: http.StatusNotFound}
	}
	if it.Size > limit {
		return nil, Item{}, fmt.Errorf("graph: a file of %d bytes, past %d", it.Size, limit)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, it.Download, nil)
	if err != nil {
		return nil, Item{}, err
	}
	resp, err := g.plain.Do(req)
	if err != nil {
		return nil, Item{}, err
	}
	if resp.StatusCode != http.StatusOK {
		_ = resp.Body.Close() // refused: nothing to read
		return nil, Item{}, &graphError{Status: resp.StatusCode}
	}
	return readCloser{Reader: io.LimitReader(resp.Body, limit), Closer: resp.Body}, it, nil
}

type readCloser struct {
	io.Reader
	io.Closer
}

// fetch reads a file whole, up to limit bytes.
func (g *graph) fetch(ctx context.Context, id string, limit int64) ([]byte, error) {
	ctx, cancel := context.WithTimeout(ctx, callTimeout)
	defer cancel()
	body, _, err := g.download(ctx, id, limit)
	if err != nil {
		return nil, err
	}
	defer func() { _ = body.Close() }() // read to the end: closing it has nothing to report
	return io.ReadAll(body)
}
