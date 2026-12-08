package onedrive

import (
	"context"
	"errors"
	"io"
	"net/http"

	"app-suite/internal/db"
)

// The library's calls for the pages: brief with Microsoft, and only while OneDrive is
// set up and connected. Each answers what went wrong in the terms the pages answer in
// (classify).

func (s *Service) read() *db.Queries { return db.New(s.store.ReadDB()) }

// keepAppFolder keeps the app folder's id, and the drive it is in.
func (s *Service) keepAppFolder(ctx context.Context, it Item) error {
	return db.New(s.store.DB()).SetOneDriveFolder(ctx, db.SetOneDriveFolderParams{FolderID: it.ID, DriveID: driveOf(it)})
}

// page is a page's way to the library.
func (s *Service) page(ctx context.Context) (*graph, error) {
	if err := s.Available(ctx); err != nil {
		return nil, err
	}
	return s.graph(ctx, false), nil
}

// classify puts what went wrong with a page's call in the terms the pages answer in.
func classify(err error) error {
	if err == nil || errors.Is(err, ErrNotConnected) || errors.Is(err, ErrNotConfigured) || errors.Is(err, ErrSecret) ||
		errors.Is(err, context.Canceled) {
		return err
	}
	var busy *BusyError
	if errors.As(err, &busy) {
		return err
	}
	if errors.Is(err, errDisconnected) {
		return &BusyError{Err: err}
	}
	var ge *graphError
	switch {
	case !errors.As(err, &ge):
		// Microsoft out of reach, or slower than a call waits.
		return &BusyError{Err: err}
	case ge.Status == http.StatusInsufficientStorage:
		return ErrNoRoom
	case ge.Status == http.StatusConflict:
		return ErrNameTaken
	case ge.Status == http.StatusNotFound:
		return ErrGone
	case busyStatus(ge.Status):
		return &BusyError{RetryAfter: ge.RetryAfter, Err: err}
	case ge.Status == http.StatusForbidden || ge.Status == http.StatusBadRequest:
		return &RefusedError{Status: ge.Status, Code: ge.Code, Message: ge.Message}
	}
	return err
}

// MakeFolder makes a folder of that name in the app folder. One of that name there
// already is ErrNameTaken.
func (s *Service) MakeFolder(ctx context.Context, name string) (Item, error) {
	g, err := s.page(ctx)
	if err != nil {
		return Item{}, err
	}
	root, err := g.root(ctx)
	if err != nil {
		return Item{}, classify(err)
	}
	it, err := g.makeFolder(ctx, root, name, "fail")
	return it, classify(err)
}

// Rename gives an item a new name in its folder: ErrNameTaken when another has it,
// ErrGone when the item is no longer there.
func (s *Service) Rename(ctx context.Context, id, name string) error {
	g, err := s.page(ctx)
	if err != nil {
		return err
	}
	return classify(g.rename(ctx, id, name))
}

// Remove deletes an item, a folder with what is in it, from OneDrive for good, or sends
// it to the recycle bin when Microsoft refuses that, and says which. An item already
// gone is not an error.
func (s *Service) Remove(ctx context.Context, id string) (bool, error) {
	g, err := s.page(ctx)
	if err != nil {
		return false, err
	}
	recycled, err := g.remove(ctx, id)
	return recycled, classify(err)
}

// ShareFolder makes a folder's view-only link for anyone who holds it, ending the one it
// had (permission, "" for none) first, since Microsoft would hand that one back. It
// answers the link and its permission's id; a refusal of Microsoft's, such as sharing
// turned off on the account, is a RefusedError.
func (s *Service) ShareFolder(ctx context.Context, id, permission string) (string, string, error) {
	g, err := s.page(ctx)
	if err != nil {
		return "", "", err
	}
	if permission != "" {
		if err := g.deletePermission(ctx, id, permission); err != nil {
			return "", "", classify(err)
		}
	}
	link, perm, err := g.createLink(ctx, id)
	return link, perm, classify(err)
}

// OpenUpload opens an upload session in OneDrive for a new file of that name in a
// folder, which OneDrive numbers when the name is taken by the time the last piece is
// in. It answers the session's address sealed, for the upload's row: it is a key to
// write the file.
func (s *Service) OpenUpload(ctx context.Context, folder, name string) (string, error) {
	g, err := s.page(ctx)
	if err != nil {
		return "", err
	}
	uploadURL, err := g.openSession(ctx, folder, name)
	if err != nil {
		return "", classify(err)
	}
	sealer := s.seal()
	if sealer == nil {
		g.endSession(uploadURL)
		return "", ErrNotConfigured
	}
	return sealer.Seal(uploadURL, sessionPurpose), nil
}

// uploadURL opens a sealed session's address.
func (s *Service) uploadURL(session string) (string, error) {
	sealer := s.seal()
	if sealer == nil {
		return "", ErrSession
	}
	u, err := sealer.Open(session, sessionPurpose)
	if err != nil {
		return "", ErrSession
	}
	return u, nil
}

// UploadAt is how much of an upload OneDrive has: where the next piece starts.
func (s *Service) UploadAt(ctx context.Context, session string) (int64, error) {
	g, err := s.page(ctx)
	if err != nil {
		return 0, err
	}
	uploadURL, err := s.uploadURL(session)
	if err != nil {
		return 0, err
	}
	at, err := g.sessionAt(ctx, uploadURL)
	if isStatus(err, http.StatusNotFound) {
		return 0, ErrSession
	}
	return at, classify(err)
}

// SendPiece streams one piece of an upload on to OneDrive as it is read: n bytes of
// piece, starting at offset in a file of size bytes. It answers how much OneDrive has
// after it, and the file it made once the last piece is in. A piece that is not the one
// Microsoft expects is ErrOffset, with where the next one starts.
func (s *Service) SendPiece(ctx context.Context, session string, offset, size int64, piece io.Reader, n int64) (int64, Item, error) {
	g, err := s.page(ctx)
	if err != nil {
		return 0, Item{}, err
	}
	uploadURL, err := s.uploadURL(session)
	if err != nil {
		return 0, Item{}, err
	}
	next, file, err := g.putPiece(ctx, uploadURL, offset, size, piece, n)
	switch {
	case isStatus(err, http.StatusNotFound):
		return 0, Item{}, ErrSession
	case isStatus(err, http.StatusRequestedRangeNotSatisfiable):
		at, e := g.sessionAt(ctx, uploadURL)
		if e != nil {
			return 0, Item{}, ErrSession
		}
		return at, Item{}, ErrOffset
	case err != nil:
		return 0, Item{}, classify(err)
	}
	return next, file, nil
}

// CloseUpload lets Microsoft drop an upload given up on, without waiting for it: a
// courtesy, since an abandoned session expires on its own.
func (s *Service) CloseUpload(session string) {
	if uploadURL, err := s.uploadURL(session); err == nil {
		go (&graph{s: s, plain: &http.Client{}}).endSession(uploadURL)
	}
}

// PutFile puts a file of a size one request carries in a folder, under the name given
// or, when that is taken, the one OneDrive numbers, and answers the file.
func (s *Service) PutFile(ctx context.Context, folder, name, contentType string, body []byte) (Item, error) {
	g, err := s.page(ctx)
	if err != nil {
		return Item{}, err
	}
	it, err := g.putSmall(ctx, folder, name, contentType, body)
	return it, classify(err)
}

// DownloadURL is Microsoft's address for downloading a file: it lasts a few minutes,
// opens that one file, carries no sign-in, and takes ranges.
func (s *Service) DownloadURL(ctx context.Context, id string) (string, error) {
	g, err := s.page(ctx)
	if err != nil {
		return "", err
	}
	it, err := g.getItem(ctx, id)
	if gone(err) {
		return "", ErrGone
	}
	if err != nil {
		return "", classify(err)
	}
	if it.Download == "" {
		return "", ErrGone
	}
	return it.Download, nil
}

// Download opens a file of at most limit bytes, to pass on.
func (s *Service) Download(ctx context.Context, id string, limit int64) (io.ReadCloser, Item, error) {
	g, err := s.page(ctx)
	if err != nil {
		return nil, Item{}, err
	}
	body, it, err := g.download(ctx, id, limit)
	if gone(err) {
		return nil, Item{}, ErrGone
	}
	return body, it, classify(err)
}

// gone is an item Microsoft no longer has, or will no longer show the server.
func gone(err error) bool {
	return isStatus(err, http.StatusNotFound) || isStatus(err, http.StatusForbidden)
}
