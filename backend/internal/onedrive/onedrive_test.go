package onedrive

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"image"
	"image/color"
	"image/png"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"testing"
	"time"

	"golang.org/x/oauth2"

	"app-suite/internal/db"
	"app-suite/internal/media"
	"app-suite/internal/onedrive/onedrivetest"
	"app-suite/internal/seal"
	"app-suite/internal/store"
	"app-suite/internal/store/storetest"
)

// unit is the smallest piece Microsoft takes, which the tests send pieces of, so a small
// file goes in several.
const unit = 320 << 10

const redirect = "http://localhost:8080/api/v1/onedrive/callback"

// venue is a test's server: the service pointed at a fake Microsoft, over a migrated
// database and a folder of thumbnails, with the waits it was told to make.
type venue struct {
	s       *Service
	fake    *onedrivetest.Fake
	st      *store.Store
	sealer  *seal.Sealer
	thumbs  *media.McdfThumbs
	dir     string
	mu      sync.Mutex
	waits   []time.Duration
	changes int
}

func newVenue(t *testing.T) *venue {
	t.Helper()
	dir := t.TempDir()
	v := &venue{fake: onedrivetest.New(t), st: storetest.Open(t), thumbs: media.NewMcdfThumbs(dir), dir: dir}
	v.sealer = newSealer(t)
	v.s = v.service(t, v.sealer)
	v.exec(t, `INSERT INTO users (id, username, password_hash, is_admin, is_active) VALUES (1, 'owner', 'x', 1, 1)`)
	return v
}

func newSealer(t *testing.T) *seal.Sealer {
	t.Helper()
	s, err := seal.New(seal.NewKey())
	if err != nil {
		t.Fatal(err)
	}
	return s
}

// service is the server's service over the venue's database and thumbnails, sealing
// under sealer.
func (v *venue) service(t *testing.T, sealer *seal.Sealer) *Service {
	t.Helper()
	s := New(t.Context(), v.st, func() *seal.Sealer { return sealer }, v.thumbs, slog.New(slog.NewTextHandler(io.Discard, nil)))
	s.Configure(Config{ClientID: "senpan-test", ClientSecret: "not-a-secret", LoginURL: v.fake.LoginURL,
		GraphURL: v.fake.GraphURL, PieceBytes: unit})
	s.wait = func(_ context.Context, d time.Duration) error {
		v.mu.Lock()
		defer v.mu.Unlock()
		v.waits = append(v.waits, d)
		return nil
	}
	s.Changed = func() {
		v.mu.Lock()
		defer v.mu.Unlock()
		v.changes++
	}
	return s
}

func (v *venue) exec(t *testing.T, query string, args ...any) {
	t.Helper()
	if _, err := v.st.DB().ExecContext(t.Context(), query, args...); err != nil {
		t.Fatal(err)
	}
}

func (v *venue) count(t *testing.T, query string, args ...any) int64 {
	t.Helper()
	var n int64
	if err := v.st.ReadDB().QueryRowContext(t.Context(), query, args...).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

// connect stands for the owner's sign-in: a refresh token the fake takes, sealed and kept.
func (v *venue) connect(t *testing.T) {
	t.Helper()
	err := db.New(v.st.DB()).ConnectOneDrive(t.Context(), db.ConnectOneDriveParams{
		Token:       sql.NullString{String: v.sealer.Seal(v.fake.Grant(), tokenPurpose), Valid: true},
		ConnectedBy: sql.NullInt64{Int64: 1, Valid: true},
		FullAccess:  1,
		DriveID:     "drive-1",
	})
	if err != nil {
		t.Fatal(err)
	}
}

func (v *venue) row(t *testing.T) *db.GetOneDriveRow {
	t.Helper()
	row, err := db.New(v.st.ReadDB()).GetOneDrive(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	return row
}

// folder makes a folder of the library in OneDrive and its record.
func (v *venue) folder(t *testing.T, name string) *db.McdfFolder {
	t.Helper()
	it, err := v.s.MakeFolder(t.Context(), name)
	if err != nil {
		t.Fatal(err)
	}
	id, err := db.New(v.st.DB()).CreateMcdfFolder(t.Context(), db.CreateMcdfFolderParams{Name: name, ItemID: it.ID})
	if err != nil {
		t.Fatal(err)
	}
	f, err := db.New(v.st.ReadDB()).GetMcdfFolder(t.Context(), id)
	if err != nil {
		t.Fatal(err)
	}
	return f
}

// file puts an MCDF, and its screenshot when shot is given, in a folder in OneDrive, and
// records it as bytes long, with the thumbnail named.
func (v *venue) file(t *testing.T, folder *db.McdfFolder, name string, body, shot []byte, bytes int64, thumb string) int64 {
	t.Helper()
	p := db.CreateMcdfFileParams{
		FolderID: folder.ID, Name: name, McdfItemID: v.fake.Put(folder.Name+"/"+name+McdfExt, body), McdfBytes: bytes,
		Thumbnail: thumb,
	}
	if shot != nil {
		p.ScreenshotItemID = v.fake.Put(folder.Name+"/"+name+".png", shot)
		p.ScreenshotBytes, p.ScreenshotType = int64(len(shot)), "image/png"
	}
	id, err := db.New(v.st.DB()).CreateMcdfFile(t.Context(), p)
	if err != nil {
		t.Fatal(err)
	}
	return id
}

func (v *venue) record(t *testing.T, id int64) *db.McdfFile {
	t.Helper()
	f, err := db.New(v.st.ReadDB()).GetMcdfFile(t.Context(), id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		t.Fatal(err)
	}
	return f
}

func hasFile(t *testing.T, fake *onedrivetest.Fake, path string, want []byte) {
	t.Helper()
	got, ok := fake.Files()[path]
	if !ok {
		t.Fatalf("no %q among %v", path, keys(fake.Files()))
	}
	if !bytes.Equal(got, want) {
		t.Fatalf("%q is %d bytes, not the %d sent", path, len(got), len(want))
	}
}

func sameFiles(t *testing.T, fake *onedrivetest.Fake, want ...string) {
	t.Helper()
	got := keys(fake.Files())
	slices.Sort(want)
	if !slices.Equal(got, want) {
		t.Fatalf("files %q, want %q", got, want)
	}
}

func keys(m map[string][]byte) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	slices.Sort(out)
	return out
}

// pngOf is a small picture, as a screenshot in OneDrive is.
func pngOf(t *testing.T) []byte {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, 64, 48))
	for y := range 48 {
		for x := range 64 {
			img.Set(x, y, color.NRGBA{R: uint8(x * 4), G: uint8(y * 5), B: 90, A: 255})
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func isBusy(err error, after time.Duration) bool {
	var b *BusyError
	return errors.As(err, &b) && b.RetryAfter == after
}

// waitFor waits a little for a condition a goroutine brings about.
func waitFor(t *testing.T, what string, ok func() bool) {
	t.Helper()
	for range 200 {
		if ok() {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("%s never happened", what)
}

// An owner connects with PKCE: the sign-in carries the challenge and asks which account,
// the code is redeemed with the verifier, and the refresh token is kept sealed with the
// drive and the app folder. A code is good once, and only with its verifier. Once the
// library has a folder, a connection to another OneDrive is refused and the one kept stays.
func TestConnect(t *testing.T) {
	v := newVenue(t)
	ctx := t.Context()
	verifier := oauth2.GenerateVerifier()
	u, err := url.Parse(v.s.AuthCodeURL(redirect, "state-1", verifier))
	if err != nil {
		t.Fatal(err)
	}
	q := u.Query()
	if q.Get("state") != "state-1" || q.Get("code_challenge") != oauth2.S256ChallengeFromVerifier(verifier) ||
		q.Get("code_challenge_method") != "S256" || q.Get("prompt") != "select_account" || q.Get("redirect_uri") != redirect {
		t.Fatalf("the sign-in's address: %s", u)
	}

	if err := v.s.Connect(ctx, redirect, "code-1", verifier, 1); err == nil {
		t.Fatal("a code Microsoft never issued was taken")
	}
	v.fake.Expect("code-1", oauth2.S256ChallengeFromVerifier(verifier))
	if err := v.s.Connect(ctx, redirect, "code-1", oauth2.GenerateVerifier(), 1); err == nil {
		t.Fatal("a code was taken with another verifier")
	}
	v.fake.Expect("code-1", oauth2.S256ChallengeFromVerifier(verifier))
	if err := v.s.Connect(ctx, redirect, "code-1", verifier, 1); err != nil {
		t.Fatal(err)
	}
	row := v.row(t)
	if !row.Token.Valid || row.DriveID != "drive-1" || row.FolderID == "" || row.FullAccess != 1 || row.ConnectedByName != "owner" {
		t.Fatalf("after connecting: %+v", row)
	}
	if kept, err := v.sealer.Open(row.Token.String, tokenPurpose); err != nil || kept != v.fake.Refresh() {
		t.Fatalf("kept %q, Microsoft takes %q (%v)", kept, v.fake.Refresh(), err)
	}
	if err := v.s.Connect(ctx, redirect, "code-1", verifier, 1); err == nil {
		t.Fatal("a code was taken twice")
	}
	select {
	case <-v.s.Nudged():
	default:
		t.Fatal("connecting didn't ask for the check")
	}
	st, err := v.s.Status(ctx)
	if err != nil || !st.Configured || !st.SealKey || !st.Connected || !st.FullAccess || st.ConnectedBy != "owner" || st.FreeBytes != -1 {
		t.Fatalf("Status = %+v, %v", st, err)
	}

	v.folder(t, "Hair")
	before := v.row(t)
	v.fake.Drive("drive-2")
	v.fake.Expect("code-2", oauth2.S256ChallengeFromVerifier(verifier))
	if err := v.s.Connect(ctx, redirect, "code-2", verifier, 1); !errors.Is(err, ErrOtherDrive) {
		t.Fatalf("another drive: %v", err)
	}
	if after := v.row(t); after.Token != before.Token || after.DriveID != "drive-1" {
		t.Fatal("a connection to another drive replaced the one kept")
	}

	if err := v.s.Disconnect(ctx); err != nil {
		t.Fatal(err)
	}
	if err := v.s.Available(ctx); !errors.Is(err, ErrNotConnected) {
		t.Fatalf("after disconnecting: %v", err)
	}
	if _, err := v.s.MakeFolder(ctx, "Outfits"); !errors.Is(err, ErrNotConnected) {
		t.Fatalf("a page's call after disconnecting: %v", err)
	}
}

// Without the Microsoft application or a seal key, OneDrive is off, and every call says so.
func TestOff(t *testing.T) {
	v := newVenue(t)
	ctx := t.Context()
	v.connect(t)
	off := v.service(t, v.sealer)
	off.Configure(Config{})
	noKey := v.service(t, nil)
	for name, s := range map[string]*Service{"no application": off, "no seal key": noKey} {
		if s.Enabled() || s.AuthCodeURL(redirect, "s", "v") != "" {
			t.Errorf("%s: enabled", name)
		}
		if err := s.Available(ctx); !errors.Is(err, ErrNotConfigured) {
			t.Errorf("%s: Available = %v", name, err)
		}
		if err := s.Connect(ctx, redirect, "code", "v", 1); !errors.Is(err, ErrNotConfigured) {
			t.Errorf("%s: Connect = %v", name, err)
		}
		s.Check(ctx) // prunes the thumbnails alone
	}
	var unset *Service
	if unset.Configured() {
		t.Error("a nil service is configured")
	}
}

// An upload goes to OneDrive a piece at a time and makes the file at the last piece; a
// page doesn't wait on a throttled piece; a piece sent again is told where to carry on; a
// name taken by the last piece is numbered; and a drive with no room refuses the piece it
// can't take, since the session never names the file's size (a personal OneDrive refuses
// one that does: Kindred's finding of 2026-12-07, which the fake holds to).
func TestUploadPassesThrough(t *testing.T) {
	v := newVenue(t)
	v.connect(t)
	ctx := t.Context()
	folder := v.folder(t, "Hair")
	file := bytes.Repeat([]byte("x"), 2*unit+100)
	size := int64(len(file))
	session, err := v.s.OpenUpload(ctx, folder.ItemID, "Look.mcdf")
	if err != nil {
		t.Fatal(err)
	}
	piece := func(session string, offset int64, b []byte) (int64, Item, error) {
		return v.s.SendPiece(ctx, session, offset, size, bytes.NewReader(b), int64(len(b)))
	}

	v.fake.Throttle(1)
	if _, _, err := piece(session, 0, file[:unit]); !isBusy(err, 7*time.Second) || len(v.waits) != 0 {
		t.Fatalf("a piece Microsoft turned away for 7 seconds: %v, waited %v", err, v.waits)
	}
	next, it, err := piece(session, 0, file[:unit])
	if err != nil || next != unit || it.ID != "" {
		t.Fatalf("the first piece: %d %+v %v", next, it, err)
	}
	if at, _, err := piece(session, 0, file[:unit]); !errors.Is(err, ErrOffset) || at != unit {
		t.Fatalf("a piece sent again: %d %v", at, err)
	}
	if at, err := v.s.UploadAt(ctx, session); at != unit || err != nil {
		t.Fatalf("UploadAt = %d, %v", at, err)
	}
	if _, _, err := piece(session, unit, file[unit:2*unit]); err != nil {
		t.Fatal(err)
	}
	next, it, err = piece(session, 2*unit, file[2*unit:])
	if err != nil || next != size || it.ID == "" || it.Name != "Look.mcdf" || it.Size != size {
		t.Fatalf("the last piece: %d %+v %v", next, it, err)
	}
	hasFile(t, v.fake, "Hair/Look.mcdf", file)

	again, err := v.s.OpenUpload(ctx, folder.ItemID, "Look.mcdf")
	if err != nil {
		t.Fatal(err)
	}
	if _, it, err := v.s.SendPiece(ctx, again, 0, 4, bytes.NewReader([]byte("new!")), 4); err != nil || it.Name != "Look 1.mcdf" {
		t.Fatalf("a name taken: %+v %v", it, err)
	}
	hasFile(t, v.fake, "Hair/Look.mcdf", file)

	v.fake.Free(3)
	big, err := v.s.OpenUpload(ctx, folder.ItemID, "Big.mcdf")
	if err != nil {
		t.Fatalf("a session for a file the drive has no room for: %v", err)
	}
	if _, _, err := v.s.SendPiece(ctx, big, 0, 4, bytes.NewReader([]byte("big!")), 4); !errors.Is(err, ErrNoRoom) {
		t.Fatalf("no room: %v", err)
	}
	v.fake.Free(1 << 40)

	dropped, err := v.s.OpenUpload(ctx, folder.ItemID, "Dropped.mcdf")
	if err != nil {
		t.Fatal(err)
	}
	open := v.fake.Sessions()
	v.s.CloseUpload(dropped)
	waitFor(t, "the session's end", func() bool { return v.fake.Sessions() == open-1 })
	if _, _, err := v.s.SendPiece(ctx, dropped, 0, 4, bytes.NewReader([]byte("late")), 4); !errors.Is(err, ErrSession) {
		t.Fatalf("a dropped session: %v", err)
	}
	if _, err := v.s.UploadAt(ctx, "not sealed"); !errors.Is(err, ErrSession) {
		t.Fatalf("a session that doesn't open: %v", err)
	}
	other := v.sealer.Seal("http://elsewhere/upload", "another purpose")
	if _, err := v.s.UploadAt(ctx, other); !errors.Is(err, ErrSession) {
		t.Fatalf("a value sealed for another use: %v", err)
	}
}

// A folder's view-only link is made, replaced (the old one ended first), and refused in
// Microsoft's words when sharing is off. A rename is one call, refused for a name taken;
// a removal is for good, or into the recycle bin when Microsoft refuses that, and an item
// already gone is no error. A download is Microsoft's address, which needs no token.
func TestLibraryCalls(t *testing.T) {
	v := newVenue(t)
	v.connect(t)
	ctx := t.Context()
	folder := v.folder(t, "Hair")
	v.folder(t, "Outfits")

	link, perm, err := v.s.ShareFolder(ctx, folder.ItemID, "")
	if err != nil || link == "" || v.fake.Link("Hair") != link {
		t.Fatalf("a link: %q %q %v", link, perm, err)
	}
	link2, perm2, err := v.s.ShareFolder(ctx, folder.ItemID, perm)
	if err != nil || link2 == link || perm2 == perm || v.fake.Link("Hair") != link2 {
		t.Fatalf("a new link: %q %q %v", link2, perm2, err)
	}
	v.fake.RefuseSharing(true)
	var refused *RefusedError
	if _, _, err := v.s.ShareFolder(ctx, folder.ItemID, ""); !errors.As(err, &refused) || refused.Message == "" {
		t.Fatalf("sharing off: %v", err)
	}
	v.fake.RefuseSharing(false)

	if err := v.s.Rename(ctx, folder.ItemID, "Hair Two"); err != nil {
		t.Fatal(err)
	}
	if err := v.s.Rename(ctx, folder.ItemID, "Outfits"); !errors.Is(err, ErrNameTaken) {
		t.Fatalf("a name taken: %v", err)
	}
	if _, err := v.s.MakeFolder(ctx, "Outfits"); !errors.Is(err, ErrNameTaken) {
		t.Fatalf("a folder of a name taken: %v", err)
	}

	id := v.fake.Put("Hair Two/Look.mcdf", []byte("look"))
	shot, err := v.s.PutFile(ctx, folder.ItemID, "Look.png", "image/png", []byte("shot"))
	if err != nil || shot.Name != "Look.png" || shot.Size != 4 {
		t.Fatalf("PutFile = %+v, %v", shot, err)
	}
	if again, err := v.s.PutFile(ctx, folder.ItemID, "Look.png", "image/png", []byte("again")); err != nil || again.Name != "Look 1.png" {
		t.Fatalf("PutFile over a name taken = %+v, %v", again, err)
	}
	body, it, err := v.s.Download(ctx, shot.ID, 1<<20)
	if err != nil {
		t.Fatal(err)
	}
	got, _ := io.ReadAll(body)
	_ = body.Close()
	if string(got) != "shot" || it.Size != 4 {
		t.Fatalf("Download read %q", got)
	}

	address, err := v.s.DownloadURL(ctx, id)
	if err != nil {
		t.Fatal(err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, http.NoBody)
	if err != nil {
		t.Fatal(err)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	got, _ = io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK || string(got) != "look" {
		t.Fatalf("downloaded %d %q", resp.StatusCode, got)
	}

	if recycled, err := v.s.Remove(ctx, id); recycled || err != nil {
		t.Fatalf("removed: recycled %v, %v", recycled, err)
	}
	if recycled, err := v.s.Remove(ctx, id); recycled || err != nil {
		t.Fatalf("removed again: recycled %v, %v", recycled, err)
	}
	if _, err := v.s.DownloadURL(ctx, id); !errors.Is(err, ErrGone) {
		t.Fatalf("a download of a file gone: %v", err)
	}
	if err := v.s.Rename(ctx, id, "Back.mcdf"); !errors.Is(err, ErrGone) {
		t.Fatalf("a rename of a file gone: %v", err)
	}
	v.fake.Scope("Files.ReadWrite.AppFolder")
	if recycled, err := v.s.Remove(ctx, shot.ID); !recycled || err != nil {
		t.Fatalf("removed under the app folder alone: recycled %v, %v", recycled, err)
	}
	if got := v.fake.Recycled(); !slices.Equal(got, []string{"Hair Two/Look.png"}) {
		t.Fatalf("recycled %q", got)
	}
}

// A page waits on Microsoft only briefly, and shares one renewal of the sign-in with
// every other caller.
func TestPageCalls(t *testing.T) {
	v := newVenue(t)
	ctx := t.Context()
	v.connect(t)
	id := v.fake.Put("Hair/Look.mcdf", []byte("look"))

	var wg sync.WaitGroup
	for range 8 {
		wg.Go(func() {
			if _, err := v.s.DownloadURL(ctx, id); err != nil {
				t.Error(err)
			}
		})
	}
	wg.Wait()
	renewals := 0
	for _, r := range v.fake.Log() {
		if r == "POST /login/token" {
			renewals++
		}
	}
	if renewals != 1 {
		t.Fatalf("the sign-in was renewed %d times", renewals)
	}
	if kept, err := v.sealer.Open(v.row(t).Token.String, tokenPurpose); err != nil || kept != v.fake.Refresh() {
		t.Fatalf("kept %q, Microsoft takes %q (%v)", kept, v.fake.Refresh(), err)
	}

	v.fake.Busy(1, 2)
	if _, err := v.s.DownloadURL(ctx, id); err != nil || !slices.Equal(v.waits, []time.Duration{2 * time.Second}) {
		t.Fatalf("a short wait: %v, waited %v", err, v.waits)
	}
	v.fake.Busy(1, 7)
	if _, err := v.s.DownloadURL(ctx, id); !isBusy(err, 7*time.Second) || len(v.waits) != 1 {
		t.Fatalf("a long wait: %v, waited %v", err, v.waits)
	}
}

// A sign-in Microsoft refuses is dropped and the owner asked to connect again; a refused
// app secret keeps the sign-in and says to make a new one; and a sign-in sealed under
// another key is dropped. The library is left as it was in each.
func TestRefusedSignIn(t *testing.T) {
	for _, c := range []struct {
		name, refuse string
		otherKey     bool
		say          string
		kept         bool
	}{
		{name: "sign-in refused", refuse: "invalid_grant", say: saySignIn},
		{name: "secret refused", refuse: "invalid_client", say: saySecret, kept: true},
		{name: "key changed", otherKey: true, say: sayUnsealed},
	} {
		t.Run(c.name, func(t *testing.T) {
			v := newVenue(t)
			v.connect(t)
			v.exec(t, `INSERT INTO mcdf_folders (name, item_id) VALUES ('Hair', 'item-elsewhere')`)
			v.fake.Refuse(c.refuse)
			s := v.s
			if c.otherKey {
				s = v.service(t, newSealer(t))
			}

			s.Check(t.Context())

			row := v.row(t)
			if row.Error != c.say || row.Token.Valid != c.kept || (row.ConnectedAt != nil) != c.kept || row.Folders != 1 {
				t.Fatalf("after the check: error %q, connected %v, %d folders", row.Error, row.Token.Valid, row.Folders)
			}
			if row.CheckedAt != nil {
				t.Fatal("a check that stopped was recorded as done")
			}
			want := ErrNotConnected
			if c.kept {
				want = ErrSecret
			}
			if _, err := s.MakeFolder(t.Context(), "New"); !errors.Is(err, want) {
				t.Fatalf("a page's call: %v, want %v", err, want)
			}
		})
	}
}

// Microsoft's answer to a check that failed is kept for the owner, after the check has
// waited as long as Microsoft asked.
func TestFailureIsSaid(t *testing.T) {
	v := newVenue(t)
	v.connect(t)
	v.fake.Busy(tries, 7)

	v.s.Check(t.Context())

	want := "OneDrive answered 503 serviceNotAvailable: try later. The server tries again tomorrow, or when an owner connects again."
	if row := v.row(t); row.Error != want || !row.Token.Valid || row.CheckedAt != nil {
		t.Fatalf("after the check: %q", row.Error)
	}
	if len(v.waits) != tries-1 {
		t.Fatalf("waited %d times", len(v.waits))
	}
}

// The daily check holds OneDrive to the record: a folder or file renamed by hand is put
// back, a folder deleted by hand is made again (its link gone with it), a folder's link
// removed by hand is noted, an MCDF deleted or moved away by hand leaves the library with
// its thumbnail, a screenshot deleted by hand leaves its record, a size is corrected, a
// missing thumbnail is made again, an upload left a day is given up on, a thumbnail no
// record names is deleted, and the free space is read. A file put there by hand is left.
func TestCheckKeepsTheLibrary(t *testing.T) {
	v := newVenue(t)
	v.connect(t)
	ctx := t.Context()
	shot := pngOf(t)

	hair := v.folder(t, "Hair")
	_, perm, err := v.s.ShareFolder(ctx, hair.ItemID, "")
	if err != nil {
		t.Fatal(err)
	}
	v.exec(t, `UPDATE mcdf_folders SET share_sealed = 'sealed', share_permission_id = ? WHERE id = ?`, perm, hair.ID)
	v.fake.Unshare("Hair")
	outfits := v.folder(t, "Outfits")
	gone := v.folder(t, "Gone")

	look := v.file(t, hair, "Look", []byte("look"), shot, 1, "")
	v.fake.Move("Hair/Look.mcdf", "Hair/whatever.mcdf")
	noShot := v.file(t, hair, "No Shot", []byte("noshot"), shot, 6, "")
	v.fake.Remove("Hair/No Shot.png")
	deletedThumb, err := v.thumbs.Save([]byte("jpeg"))
	if err != nil {
		t.Fatal(err)
	}
	deleted := v.file(t, hair, "Deleted", []byte("deleted"), nil, 7, deletedThumb)
	v.fake.Remove("Hair/Deleted.mcdf")
	away := v.file(t, hair, "Away", []byte("away"), nil, 4, "")
	v.fake.Move("Hair/Away.mcdf", "Outfits/Away.mcdf")
	oldFile := v.file(t, gone, "Old", []byte("old"), nil, 3, "")
	v.fake.Remove("Gone")
	v.fake.Move("Outfits", "Clothes")
	v.fake.Put("Hair/Mine.mcdf", []byte("the owner's"))

	v.exec(t, `INSERT INTO mcdf_links (id, folder_id, label, token_hash, token_sealed) VALUES (1, ?, 'Lune', 'hash', 'sealed')`, hair.ID)
	idle, err := v.s.OpenUpload(ctx, hair.ItemID, "Idle.mcdf")
	if err != nil {
		t.Fatal(err)
	}
	left := v.fake.Put("Hair/Left.mcdf", []byte("left"))
	v.exec(t, `INSERT INTO mcdf_uploads (folder_id, link_id, file_name, file_modified, bytes, session, updated_at)
		VALUES (?, 1, 'Idle.mcdf', 0, 4, ?, '2026-11-01T00:00:00Z')`, hair.ID, idle)
	v.exec(t, `INSERT INTO mcdf_uploads (folder_id, link_id, file_name, file_modified, bytes, session, received, file_id, item_name, updated_at)
		VALUES (?, 1, 'Left.mcdf', 0, 4, 'not a session', 4, ?, 'Left.mcdf', '2026-11-01T00:00:00Z')`, hair.ID, left)
	v.exec(t, `INSERT INTO mcdf_uploads (folder_id, link_id, file_name, file_modified, bytes, session) VALUES (?, 1, 'Fresh.mcdf', 0, 4, 'fresh')`, hair.ID)
	sessions := v.fake.Sessions()

	orphan, err := v.thumbs.Save([]byte("nobody's"))
	if err != nil {
		t.Fatal(err)
	}
	past := time.Now().Add(-2 * time.Hour)
	for _, n := range []string{orphan, deletedThumb} {
		if err := os.Chtimes(filepath.Join(v.dir, "mcdf-thumbs", n), past, past); err != nil {
			t.Fatal(err)
		}
	}

	v.s.Check(ctx)

	row := v.row(t)
	if row.Error != "" || row.CheckedAt == nil || !row.FreeBytes.Valid || row.FreeBytes.Int64 != 1<<40 || v.changes == 0 {
		t.Fatalf("after the check: %+v, %d changes told", row, v.changes)
	}
	sameFiles(t, v.fake, "Hair/Look.mcdf", "Hair/Look.png", "Hair/Mine.mcdf", "Hair/No Shot.mcdf", "Outfits/Away.mcdf")
	if got := v.fake.Folders(); !slices.Equal(got, []string{"Gone", "Hair", "Outfits"}) {
		t.Fatalf("folders %q", got)
	}

	q := db.New(v.st.ReadDB())
	if f, _ := q.GetMcdfFolder(ctx, hair.ID); f.ShareMissing != 1 {
		t.Error("a link removed by hand wasn't noted")
	}
	if f, _ := q.GetMcdfFolder(ctx, outfits.ID); f.ShareMissing != 0 {
		t.Error("a folder renamed by hand was taken for one made again")
	}
	if f, _ := q.GetMcdfFolder(ctx, gone.ID); f.ItemID == gone.ItemID || f.ItemID != v.fake.ID("Gone") || f.ShareMissing != 1 {
		t.Errorf("a folder deleted by hand: %+v", f)
	}
	if r := v.record(t, look); r.McdfBytes != 4 || r.Thumbnail == "" || !v.thumbs.Has(r.Thumbnail) {
		t.Errorf("Look after the check: %+v", r)
	}
	if r := v.record(t, noShot); r.ScreenshotItemID != "" || r.ScreenshotBytes != 0 || r.Thumbnail != "" {
		t.Errorf("an MCDF whose screenshot was deleted: %+v", r)
	}
	for name, id := range map[string]int64{"deleted": deleted, "moved away": away, "in a folder deleted": oldFile} {
		if v.record(t, id) != nil {
			t.Errorf("an MCDF %s by hand is still in the library", name)
		}
	}
	if v.thumbs.Has(deletedThumb) || v.thumbs.Has(orphan) {
		t.Error("a thumbnail nobody holds was kept")
	}
	if n := v.count(t, `SELECT COUNT(*) FROM mcdf_uploads`); n != 1 {
		t.Errorf("%d uploads kept; want the fresh one", n)
	}
	if v.fake.Sessions() != sessions-1 {
		t.Error("an idle upload's session wasn't ended")
	}

	// A second check finds nothing to do, and keeps the thumbnail it made.
	thumb := v.record(t, look).Thumbnail
	v.s.Check(ctx)
	if r := v.record(t, look); r.Thumbnail != thumb || !v.thumbs.Has(thumb) {
		t.Error("a second check made the thumbnail again")
	}
}

// Without Files.ReadWrite the free space isn't known, and the check still finishes.
func TestCheckWithoutFullAccess(t *testing.T) {
	v := newVenue(t)
	v.connect(t)
	v.fake.Scope("Files.ReadWrite.AppFolder")
	v.s.Check(t.Context())
	if row := v.row(t); row.Error != "" || row.CheckedAt == nil || row.FreeBytes.Valid {
		t.Fatalf("after the check: %+v", row)
	}
}

// A check with nobody connected still gives up on idle uploads and prunes thumbnails.
func TestCheckDisconnected(t *testing.T) {
	v := newVenue(t)
	v.exec(t, `INSERT INTO mcdf_folders (id, name, item_id) VALUES (1, 'Hair', 'item-1')`)
	v.exec(t, `INSERT INTO mcdf_links (id, folder_id, label, token_hash, token_sealed) VALUES (1, 1, 'Lune', 'hash', 'sealed')`)
	v.exec(t, `INSERT INTO mcdf_uploads (folder_id, link_id, file_name, file_modified, bytes, session, updated_at)
		VALUES (1, 1, 'Idle.mcdf', 0, 4, 'not a session', '2026-11-01T00:00:00Z')`)
	v.s.Check(t.Context())
	if n := v.count(t, `SELECT COUNT(*) FROM mcdf_uploads`); n != 0 {
		t.Fatalf("%d idle uploads kept", n)
	}
	if row := v.row(t); row.CheckedAt != nil || row.Error != "" {
		t.Fatalf("after the check: %+v", row)
	}
}
