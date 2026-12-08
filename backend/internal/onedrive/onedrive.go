// Package onedrive keeps the MCDF library in the owner's OneDrive, adapted from Kindred
// Nights' package of the same name. An owner signs in with Microsoft once, from the MCDF
// Library page, and the server keeps the refresh token sealed in the database. It works
// in its own app folder, Apps/Senpan: a folder there for each of the library's folders,
// and in each, every MCDF as <name>.mcdf beside its screenshot. The server keeps the
// record of each and none of the file, save a thumbnail of the screenshot.
//
// The pages reach Microsoft as they need to: an upload passes through, a piece at a time;
// a download is sent to Microsoft; a rename or a removal is a call. One renewal of the
// sign-in runs at a time (token.go), and a daily check (check.go) holds the library to
// its records, which also keeps the sign-in from lapsing.
package onedrive

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"golang.org/x/oauth2"

	"app-suite/internal/db"
	"app-suite/internal/media"
	"app-suite/internal/seal"
	"app-suite/internal/store"
)

const (
	// Microsoft's sign-in for personal accounts, which is what the owner's OneDrive is on.
	loginURL = "https://login.microsoftonline.com/consumers/oauth2/v2.0"
	graphURL = "https://graph.microsoft.com/v1.0"
)

// scopes are what the server asks of Microsoft: its own folder in the owner's OneDrive;
// the owner's files, for a delete past the recycle bin, the drive's free space and a
// folder's view-only link, which on a personal account Microsoft gives under nothing
// narrower; and a refresh token to go on while the owner is away. The server works in
// its own folder alone.
var scopes = []string{"Files.ReadWrite.AppFolder", "Files.ReadWrite", "offline_access"}

// The library's limits.
const (
	// LibraryBytes is the most the library may take in OneDrive: its files' two sizes,
	// and every upload under way's size with ScreenshotReserve for its screenshot.
	LibraryBytes = 20 << 30
	// MaxMcdfBytes is the largest MCDF taken.
	MaxMcdfBytes = 2 << 30
	// MaxScreenshotBytes is the largest screenshot taken, and ScreenshotReserve the room
	// an upload under way holds for its screenshot.
	MaxScreenshotBytes = 32 << 20
	ScreenshotReserve  = MaxScreenshotBytes
	// MaxComment is the most characters a comment on an MCDF holds.
	MaxComment = 2000
)

var (
	// ErrNotConfigured is OneDrive asked for on a server without the Microsoft
	// application, or without a seal key to keep the sign-in under.
	ErrNotConfigured = errors.New("onedrive is not set up")
	// ErrNotConnected is OneDrive asked for while no owner's sign-in is kept, or after
	// Microsoft refused the one that was.
	ErrNotConnected = errors.New("onedrive is not connected")
	// ErrSecret is Microsoft refusing the server's app secret, which the page then says.
	ErrSecret = errors.New("microsoft refused the server's app secret")
	// ErrNoRoom is an upload the owner's OneDrive has no room for (Microsoft's 507).
	ErrNoRoom = errors.New("onedrive has no room for the file")
	// ErrNameTaken is an item of that name already in the folder.
	ErrNameTaken = errors.New("onedrive has an item of that name")
	// ErrGone is an item no longer in OneDrive.
	ErrGone = errors.New("the item is no longer in onedrive")
	// ErrSession is an upload session Microsoft no longer has: the upload starts again.
	ErrSession = errors.New("onedrive no longer has the upload")
	// ErrOffset is a piece that is not the one Microsoft expects next.
	ErrOffset = errors.New("onedrive expects another piece")
	// ErrOtherDrive is a connection to another OneDrive than the one the library is in.
	ErrOtherDrive = errors.New("onedrive: another drive than the library's")
	// errDisconnected is a renewal that outlived its connection: the owner disconnected,
	// or connected anew, while it ran.
	errDisconnected = errors.New("onedrive: the connection changed during the call")
)

// RefusedError is Microsoft refusing a call for a reason of the account's, such as
// sharing turned off, in its own words.
type RefusedError struct {
	Status  int
	Code    string
	Message string
}

func (e *RefusedError) Error() string {
	return fmt.Sprintf("microsoft refused: %d %s: %s", e.Status, e.Code, e.Message)
}

// BusyError is Microsoft asking a page's call to wait longer than a page waits, or out
// of reach. RetryAfter is what Microsoft asked for, when it said.
type BusyError struct {
	RetryAfter time.Duration
	Err        error
}

func (b *BusyError) Error() string { return "onedrive is busy: " + b.Err.Error() }
func (b *BusyError) Unwrap() error { return b.Err }

// Config is the Microsoft application the server signs in through.
type Config struct {
	// ClientID and ClientSecret are the application's (APPSUITE_ONEDRIVE_CLIENT_ID and
	// APPSUITE_ONEDRIVE_CLIENT_SECRET); without both, OneDrive is off.
	ClientID, ClientSecret string
	// LoginURL and GraphURL are Microsoft's when empty; a test points them at
	// onedrivetest's stand-in.
	LoginURL, GraphURL string
	// PieceBytes is the most one piece of an upload carries; 0 is PieceBytes. A test
	// shrinks it.
	PieceBytes int64
}

// Service is the owner's connection to OneDrive, the library's calls to it, and its
// daily check.
type Service struct {
	ctx    context.Context
	store  *store.Store
	logger *slog.Logger
	sealer func() *seal.Sealer
	thumbs *media.McdfThumbs
	// oauth is the application's sign-in, nil until Configure is given one; the redirect
	// is set on each sign-in, from the site it was started on.
	oauth      *oauth2.Config
	graphURL   string
	pieceBytes int64
	// Changed tells the pages the connection or the daily check's outcome changed.
	Changed func()
	// wait is how a refused request waits before it is sent again; tests shorten it.
	wait func(ctx context.Context, d time.Duration) error

	// turn is held by whoever reads or renews the access token, so one renewal runs at a
	// time; access is the token it keeps.
	turn   chan struct{}
	access access
	// shots is held while a screenshot is decoded, so one is at a time.
	shots chan struct{}
	// nudge asks for the daily check now.
	nudge chan struct{}
}

// New is the service over the database, the seal key and the thumbnails, which renews
// the sign-in on ctx (the process's). It reaches nothing until Configure gives it the
// Microsoft application.
func New(ctx context.Context, st *store.Store, sealer func() *seal.Sealer, thumbs *media.McdfThumbs, logger *slog.Logger) *Service {
	if logger == nil {
		logger = slog.Default()
	}
	return &Service{
		ctx: ctx, store: st, logger: logger, sealer: sealer, thumbs: thumbs, graphURL: graphURL, pieceBytes: PieceBytes,
		wait: sleep, turn: make(chan struct{}, 1), shots: make(chan struct{}, 1), nudge: make(chan struct{}, 1),
	}
}

// Configure gives the service the Microsoft application, before the server serves.
// Without the client's id and secret, OneDrive stays off.
func (s *Service) Configure(cfg Config) {
	s.graphURL = orDefault(cfg.GraphURL, graphURL)
	if cfg.PieceBytes > 0 {
		s.pieceBytes = cfg.PieceBytes
	}
	id, secret := strings.TrimSpace(cfg.ClientID), strings.TrimSpace(cfg.ClientSecret)
	if id == "" || secret == "" {
		s.oauth = nil
		return
	}
	login := orDefault(cfg.LoginURL, loginURL)
	s.oauth = &oauth2.Config{
		ClientID:     id,
		ClientSecret: secret,
		Scopes:       scopes,
		Endpoint:     oauth2.Endpoint{AuthURL: login + "/authorize", TokenURL: login + "/token", AuthStyle: oauth2.AuthStyleInParams},
	}
}

func orDefault(v, fallback string) string {
	if v == "" {
		return fallback
	}
	return strings.TrimRight(v, "/")
}

func sleep(ctx context.Context, d time.Duration) error {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-t.C:
		return nil
	}
}

// Configured reports whether the server has the Microsoft application.
func (s *Service) Configured() bool {
	return s != nil && s.oauth != nil
}

// seal is the sealer on the host's key, nil without one.
func (s *Service) seal() *seal.Sealer {
	if s.sealer == nil {
		return nil
	}
	return s.sealer()
}

// Enabled reports whether OneDrive can be reached at all: the Microsoft application,
// and a seal key to keep the sign-in under.
func (s *Service) Enabled() bool {
	return s.Configured() && s.seal() != nil
}

// PieceBytes is the most one piece of an upload carries, which the upload page is told.
func (s *Service) PieceBytes() int64 {
	return s.pieceBytes
}

// Status is how the connection stands, for the MCDF Library page.
type Status struct {
	// Configured is whether the server has the Microsoft application, and SealKey
	// whether it has a seal key; OneDrive is reached only with both.
	Configured, SealKey bool
	Connected           bool
	ConnectedAt         string
	ConnectedBy         string
	// FullAccess is whether the owner gave Files.ReadWrite: without it a removal goes to
	// the recycle bin, the free space is not known and no folder link is made.
	FullAccess bool
	CheckedAt  string
	// FreeBytes is what the drive had free at the last check, or -1 when it is not known.
	FreeBytes int64
	Error     string
}

// Status reads how the connection stands.
func (s *Service) Status(ctx context.Context) (Status, error) {
	row, err := db.New(s.store.ReadDB()).GetOneDrive(ctx)
	if err != nil {
		return Status{}, err
	}
	st := Status{
		Configured: s.Configured(), SealKey: s.seal() != nil, Connected: row.Token.Valid, ConnectedAt: deref(row.ConnectedAt),
		ConnectedBy: row.ConnectedByName, FullAccess: row.FullAccess == 1, CheckedAt: deref(row.CheckedAt),
		FreeBytes: -1, Error: row.Error,
	}
	if row.FreeBytes.Valid {
		st.FreeBytes = row.FreeBytes.Int64
	}
	return st, nil
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

// Available says whether a page can reach the library: OneDrive set up and connected.
func (s *Service) Available(ctx context.Context) error {
	if !s.Enabled() {
		return ErrNotConfigured
	}
	token, err := db.New(s.store.ReadDB()).GetOneDriveToken(ctx)
	if err != nil {
		return err
	}
	if !token.Valid {
		return ErrNotConnected
	}
	return nil
}

// config is the application's sign-in coming back to redirectURL.
func (s *Service) config(redirectURL string) *oauth2.Config {
	c := *s.oauth
	c.RedirectURL = redirectURL
	return &c
}

// AuthCodeURL is Microsoft's sign-in for an owner connecting, coming back to redirectURL
// with state and carrying the S256 challenge of verifier. It asks which account to use,
// since the owner may be signed in to more than one. "" when OneDrive is off.
func (s *Service) AuthCodeURL(redirectURL, state, verifier string) string {
	if !s.Enabled() {
		return ""
	}
	return s.config(redirectURL).AuthCodeURL(state, oauth2.S256ChallengeOption(verifier),
		oauth2.SetAuthURLParam("prompt", "select_account"))
}

// Connect redeems the code Microsoft sent back, proving with verifier that it comes from
// the sign-in that asked, and keeps the refresh token sealed, as connected by the
// account userID. redirectURL is the one AuthCodeURL was given. A connection to another
// OneDrive than the one the library's folders are in is ErrOtherDrive.
func (s *Service) Connect(ctx context.Context, redirectURL, code, verifier string, userID int64) error {
	sealer := s.seal()
	if !s.Configured() || sealer == nil {
		return ErrNotConfigured
	}
	if code == "" {
		return errors.New("onedrive: no code")
	}
	xctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	tok, err := s.config(redirectURL).Exchange(xctx, code, oauth2.VerifierOption(verifier))
	if err != nil {
		return fmt.Errorf("exchange: %w", err)
	}
	if tok.RefreshToken == "" {
		return errors.New("onedrive: no refresh token, since offline_access was not granted")
	}
	scope, _ := tok.Extra("scope").(string)
	// Which OneDrive this is, from the server's folder in it, asked with the new token.
	g := &graph{s: s, api: s.config(redirectURL).Client(xctx, tok), plain: &http.Client{}}
	folder, err := g.appFolder(xctx)
	if err != nil {
		return fmt.Errorf("app folder: %w", err)
	}
	drive := driveOf(folder)
	err = s.write(ctx, func(q *db.Queries, was *db.GetOneDriveRow) error {
		if was.DriveID != "" && drive != was.DriveID && was.Folders > 0 {
			return ErrOtherDrive
		}
		return q.ConnectOneDrive(ctx, db.ConnectOneDriveParams{
			Token:       sql.NullString{String: sealer.Seal(tok.RefreshToken, tokenPurpose), Valid: true},
			ConnectedBy: sql.NullInt64{Int64: userID, Valid: userID > 0},
			FullAccess:  boolInt(grants(scope)),
			DriveID:     drive,
			FolderID:    folder.ID,
		})
	})
	if err != nil {
		return err
	}
	s.Nudge()
	return nil
}

// Disconnect forgets the owner's sign-in. The consent stays on the Microsoft account
// until the owner withdraws it there, and the library's records stay.
func (s *Service) Disconnect(ctx context.Context) error {
	return s.write(ctx, func(q *db.Queries, _ *db.GetOneDriveRow) error {
		return q.DisconnectOneDrive(ctx)
	})
}

// write changes the connection's row in one transaction, given the row as it stood, and
// tells the pages once it has committed.
func (s *Service) write(ctx context.Context, change func(q *db.Queries, was *db.GetOneDriveRow) error) error {
	tx, err := s.store.DB().BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	q := db.New(tx)
	was, err := q.GetOneDrive(ctx)
	if err != nil {
		return errors.Join(err, tx.Rollback())
	}
	if err := change(q, was); err != nil {
		return errors.Join(err, tx.Rollback())
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	s.changed()
	return nil
}

// changed tells the pages the connection or the daily check's outcome changed.
func (s *Service) changed() {
	if s.Changed != nil {
		s.Changed()
	}
}

func boolInt(b bool) int64 {
	if b {
		return 1
	}
	return 0
}

// Nudge asks for the daily check now. Nudges that come before it starts are the one check.
func (s *Service) Nudge() {
	select {
	case s.nudge <- struct{}{}:
	default:
	}
}

// Nudged is where a nudge for the daily check arrives.
func (s *Service) Nudged() <-chan struct{} {
	return s.nudge
}

// ScreenshotTurn waits for the one turn at decoding a screenshot, which the server's
// memory cap was measured for, and answers the function that hands it back.
func (s *Service) ScreenshotTurn(ctx context.Context) (func(), error) {
	select {
	case s.shots <- struct{}{}:
		return func() { <-s.shots }, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}
