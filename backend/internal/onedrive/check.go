package onedrive

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"slices"
	"time"
	"unicode/utf8"

	"app-suite/internal/db"
	"app-suite/internal/uploads"
)

// What the daily check says on the MCDF Library page when it stops, in the owner's terms.
const (
	saySignIn   = "Microsoft no longer accepts the sign-in: a changed password or withdrawn consent ends it. An owner connects again."
	saySecret   = "Microsoft refused the server's app secret, which has probably expired. Make a new one in the Microsoft app and put it in the env file (docs/ops.md, OneDrive)."
	sayUnsealed = "The saved sign-in could not be opened, since APPSUITE_SEAL_KEY changed after it was saved. An owner connects again."
)

const (
	// maxError is the most of a reason the connection's row keeps.
	maxError = 500
	// UploadIdle is how long an upload nobody sends a piece of is kept before it is
	// given up on, freeing the room it holds.
	UploadIdle = 24 * time.Hour
	// thumbGrace is how old a thumbnail must be before the check counts it as nobody's:
	// one whose upload is still recording it is never caught.
	thumbGrace = time.Hour
	// maxShotRead is the most of a screenshot read from OneDrive: a PNG saved again may
	// come out larger than the 32 MB it was sent at.
	maxShotRead = 128 << 20
)

// Check is the daily check: it gives up on uploads left a day, holds each folder and
// file in OneDrive to its record (putting back a name changed by hand, making a folder
// deleted by hand again, letting go of a file deleted or moved away by hand), notes a
// folder link removed by hand, makes missing thumbnails again from the screenshots,
// deletes thumbnails no record names, and reads the drive's free space. It reaches
// Microsoft even with nothing in the library, which keeps the sign-in from lapsing.
func (s *Service) Check(ctx context.Context) {
	if !s.Enabled() {
		s.pruneThumbnails(ctx)
		return
	}
	row, err := s.read().GetOneDrive(ctx)
	if err != nil {
		s.logger.Error("onedrive check", "error", err)
		return
	}
	g := s.graph(ctx, true)
	s.dropIdleUploads(ctx, g, row.Token.Valid)
	if !row.Token.Valid {
		s.pruneThumbnails(ctx)
		return
	}
	folder, err := g.appFolder(ctx)
	if err != nil {
		s.failed(ctx, "", err)
		return
	}
	if folder.ID != row.FolderID || row.DriveID == "" {
		if err := s.keepAppFolder(ctx, folder); err != nil {
			s.logger.Error("onedrive check", "error", err)
			return
		}
	}
	if err := s.checkFolders(ctx, g, folder.ID); err != nil {
		s.failed(ctx, "Checking the library", err)
		return
	}
	s.pruneThumbnails(ctx)
	free := g.freeSpace(ctx)
	if err := db.New(s.store.DB()).FinishOneDriveCheck(ctx, nullInt(free, free >= 0)); err != nil {
		s.logger.Error("onedrive check", "error", err)
		return
	}
	s.changed()
}

// checkFolders goes through every folder and its files.
func (s *Service) checkFolders(ctx context.Context, g *graph, root string) error {
	q := s.read()
	folders, err := q.ListMcdfFolders(ctx)
	if err != nil {
		return err
	}
	files, err := q.ListMcdfFiles(ctx)
	if err != nil {
		return err
	}
	byFolder := map[int64][]*db.McdfFile{}
	for _, f := range files {
		byFolder[f.FolderID] = append(byFolder[f.FolderID], f)
	}
	for _, f := range folders {
		it, err := g.getItem(ctx, f.ItemID)
		switch {
		case gone(err) || (err == nil && it.Parent.ID != root):
			// Deleted, or moved out of the app folder, by hand: made again, empty, so
			// uploads have somewhere to go. Its files are let go of below.
			if it, err = s.remakeFolder(ctx, g, root, f); err != nil {
				return err
			}
		case err != nil:
			return err
		case it.Name != f.Name:
			if err := s.putRight(ctx, g, it, f.Name); err != nil {
				return err
			}
		}
		if it.ID == f.ItemID && f.SharePermissionID != "" && f.ShareMissing == 0 {
			if err := s.checkShare(ctx, g, f); err != nil {
				return err
			}
		}
		for _, file := range byFolder[f.ID] {
			if err := s.checkFile(ctx, g, it.ID, file); err != nil {
				return err
			}
		}
	}
	return nil
}

// remakeFolder makes a folder deleted by hand again, under its name, or takes one of its
// name made by hand meanwhile. Its link went with the old one.
func (s *Service) remakeFolder(ctx context.Context, g *graph, root string, f *db.McdfFolder) (Item, error) {
	it, err := g.makeFolder(ctx, root, f.Name, "fail")
	if isStatus(err, http.StatusConflict) {
		it, err = g.childNamed(ctx, root, f.Name)
	}
	if err != nil {
		return Item{}, err
	}
	s.logger.Info("onedrive: a folder was gone from onedrive, so it was made again", "folder", f.ID)
	err = db.New(s.store.DB()).SetMcdfFolderItem(ctx, db.SetMcdfFolderItemParams{ItemID: it.ID, ID: f.ID})
	return it, err
}

// checkShare notes a folder whose view-only link was removed by hand in OneDrive, for
// the page to offer a new one.
func (s *Service) checkShare(ctx context.Context, g *graph, f *db.McdfFolder) error {
	ids, err := g.permissions(ctx, f.ItemID)
	if err != nil {
		if gone(err) {
			return nil
		}
		return err
	}
	if slices.Contains(ids, f.SharePermissionID) {
		return nil
	}
	s.logger.Info("onedrive: a folder's link was removed in onedrive", "folder", f.ID)
	return db.New(s.store.DB()).SetMcdfFolderShareMissing(ctx, f.ID)
}

// checkFile holds one MCDF and its screenshot to their record: in its folder, under its
// name, at the sizes OneDrive gives, with a thumbnail.
func (s *Service) checkFile(ctx context.Context, g *graph, folder string, file *db.McdfFile) error {
	it, err := g.getItem(ctx, file.McdfItemID)
	if gone(err) || (err == nil && it.Parent.ID != folder) {
		return s.letGo(ctx, file)
	}
	if err != nil {
		return err
	}
	if err := s.putRight(ctx, g, it, file.Name+McdfExt); err != nil {
		return err
	}
	w := db.New(s.store.DB())
	shotID, shotBytes := file.ScreenshotItemID, file.ScreenshotBytes
	if shotID != "" {
		shot, err := g.getItem(ctx, shotID)
		switch {
		case gone(err) || (err == nil && shot.Parent.ID != folder):
			// Deleted or moved away by hand: the MCDF stays, with the thumbnail it has.
			shotID, shotBytes = "", 0
			if err := w.SetMcdfFileScreenshot(ctx, db.SetMcdfFileScreenshotParams{ID: file.ID}); err != nil {
				return err
			}
		case err != nil:
			return err
		default:
			if err := s.putRight(ctx, g, shot, file.Name+ScreenshotExt(file.ScreenshotType)); err != nil {
				return err
			}
			shotBytes = shot.Size
		}
	}
	if it.Size != file.McdfBytes || shotBytes != file.ScreenshotBytes {
		err := w.SetMcdfFileBytes(ctx, db.SetMcdfFileBytesParams{McdfBytes: it.Size, ScreenshotBytes: shotBytes, ID: file.ID})
		if err != nil {
			return err
		}
	}
	if shotID != "" && !s.thumbs.Has(file.Thumbnail) {
		s.remakeThumbnail(ctx, g, file, shotID)
	}
	return nil
}

// putRight renames an item to the name its record has, when it has another.
func (s *Service) putRight(ctx context.Context, g *graph, it Item, name string) error {
	if it.Name == name {
		return nil
	}
	err := g.rename(ctx, it.ID, name)
	if isStatus(err, http.StatusConflict) {
		// Another item has the name: left as it is, and said in the log, for the owner.
		s.logger.Warn("onedrive: an item could not be put back under its name", "item", it.ID)
		return nil
	}
	return err
}

// remakeThumbnail makes an MCDF's thumbnail again from its screenshot in OneDrive. A
// failure is logged, and the next check tries again.
func (s *Service) remakeThumbnail(ctx context.Context, g *graph, file *db.McdfFile, shotID string) {
	release, err := s.ScreenshotTurn(ctx)
	if err != nil {
		return
	}
	defer release()
	data, err := g.fetch(ctx, shotID, maxShotRead)
	if err != nil {
		s.logger.Warn("onedrive: read a screenshot for its thumbnail", "mcdf", file.ID, "error", err)
		return
	}
	thumb, err := uploads.Thumbnail(data)
	if err != nil {
		s.logger.Warn("onedrive: make a thumbnail", "mcdf", file.ID, "error", err)
		return
	}
	name, err := s.thumbs.Save(thumb)
	if err != nil {
		s.logger.Warn("onedrive: save a thumbnail", "mcdf", file.ID, "error", err)
		return
	}
	if err := db.New(s.store.DB()).SetMcdfFileThumbnail(ctx, db.SetMcdfFileThumbnailParams{Thumbnail: name, ID: file.ID}); err != nil {
		s.thumbs.Remove(name)
		s.logger.Error("onedrive: keep a thumbnail", "mcdf", file.ID, "error", err)
		return
	}
	s.thumbs.Remove(file.Thumbnail)
	s.logger.Info("onedrive: a thumbnail was made again", "mcdf", file.ID)
}

// letGo takes an MCDF whose file was deleted or moved away by hand in OneDrive out of
// the library, with its thumbnail.
func (s *Service) letGo(ctx context.Context, file *db.McdfFile) error {
	if _, err := db.New(s.store.DB()).DeleteMcdfFile(ctx, file.ID); err != nil {
		return err
	}
	s.thumbs.Remove(file.Thumbnail)
	s.logger.Info("onedrive: an mcdf's file is gone from onedrive, so it left the library", "mcdf", file.ID, "folder", file.FolderID)
	return nil
}

// dropIdleUploads gives up on uploads nobody has sent a piece of for UploadIdle:
// Microsoft is let go of each session, and a file that all arrived but was never
// finished is deleted, while the sign-in lasts to delete it with.
func (s *Service) dropIdleUploads(ctx context.Context, g *graph, connected bool) {
	cutoff := time.Now().Add(-UploadIdle).UTC().Format(time.RFC3339)
	dropped, err := db.New(s.store.DB()).DeleteIdleMcdfUploads(ctx, cutoff)
	if err != nil {
		s.logger.Error("onedrive: drop idle uploads", "error", err)
		return
	}
	for _, u := range dropped {
		if uploadURL, err := s.uploadURL(u.Session); err == nil {
			g.endSession(uploadURL)
		}
		if u.FileID != "" && connected {
			if _, err := g.remove(ctx, u.FileID); err != nil {
				s.logger.Warn("onedrive: delete an upload's file never finished", "upload", u.ID, "error", err)
			}
		}
	}
	if len(dropped) > 0 {
		s.logger.Info("onedrive: idle uploads given up on", "count", len(dropped))
	}
}

// pruneThumbnails deletes the thumbnails no record names.
func (s *Service) pruneThumbnails(ctx context.Context) {
	names, err := s.read().ListMcdfThumbnails(ctx)
	if err != nil {
		s.logger.Error("onedrive: list thumbnails", "error", err)
		return
	}
	held := make(map[string]bool, len(names))
	for _, n := range names {
		held[n] = true
	}
	pruned, err := s.thumbs.Prune(held, thumbGrace, time.Now())
	if err != nil {
		s.logger.Warn("onedrive: prune thumbnails", "error", err)
		return
	}
	if pruned > 0 {
		s.logger.Info("onedrive: thumbnails no mcdf names were deleted", "count", pruned)
	}
}

// failed records why the daily check stopped. A sign-in Microsoft refused was dropped,
// and a refused app secret said, as the renewal met them.
func (s *Service) failed(ctx context.Context, what string, err error) {
	switch {
	case errors.Is(err, ErrNotConnected), errors.Is(err, ErrSecret), errors.Is(err, errDisconnected),
		errors.Is(err, ErrNotConfigured), ctx.Err() != nil:
		return
	}
	say := "OneDrive could not be reached"
	var ge *graphError
	if errors.As(err, &ge) {
		say = "OneDrive answered " + ge.Error()
	}
	if what != "" {
		say = what + " stopped: " + say
	}
	s.say(ctx, say+". The server tries again tomorrow, or when an owner connects again.", err)
}

func (s *Service) say(ctx context.Context, say string, err error) {
	s.logger.Warn("onedrive", "error", err)
	if e := db.New(s.store.DB()).SetOneDriveError(ctx, clip(say)); e != nil {
		s.logger.Error("onedrive", "error", e)
	}
	s.changed()
}

func (s *Service) drop(ctx context.Context, sealed, say string, err error) {
	s.logger.Warn("onedrive: sign-in dropped", "error", err)
	_, e := db.New(s.store.DB()).DropOneDriveToken(ctx, db.DropOneDriveTokenParams{
		Error: clip(say), Was: nullString(sealed),
	})
	if e != nil {
		s.logger.Error("onedrive", "error", e)
	}
	s.changed()
}

// clip keeps a reason within what the row holds.
func clip(say string) string {
	if utf8.RuneCountInString(say) <= maxError {
		return say
	}
	r := []rune(say)
	return string(r[:maxError-1]) + "…"
}

func nullInt(v int64, valid bool) sql.NullInt64 { return sql.NullInt64{Int64: v, Valid: valid} }

func nullString(v string) sql.NullString { return sql.NullString{String: v, Valid: v != ""} }
