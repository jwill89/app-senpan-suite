package onedrive

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"strings"
	"time"

	"golang.org/x/oauth2"

	"app-suite/internal/db"
	"app-suite/internal/seal"
)

const (
	// renewTimeout bounds one renewal of the sign-in at Microsoft.
	renewTimeout = 20 * time.Second
	// renewEarly is how long before an access token runs out it is renewed, so a call
	// made with it does not outlive it.
	renewEarly = 2 * time.Minute
)

// What each sealed value is bound to (internal/seal): one sealed for one purpose can't
// be opened as another.
const (
	tokenPurpose   seal.Purpose = "onedrive-token"
	sessionPurpose seal.Purpose = "mcdf-upload-session"
)

// access is the owner's access token, which every caller shares: the daily check and
// each page that reaches Microsoft. Microsoft hands back a new refresh token with each
// renewal, and the server saves it only over the one it replaces, so two renewals at
// once would leave one refused; holding the turn, there are never two. sealed is the
// refresh token the database held when the access token was got, so a new connection,
// or none, is seen at the next call.
type access struct {
	sealed string
	token  *oauth2.Token
}

// token is the owner's access token for a call, renewed first when it has run out or is
// about to. A caller waits its turn behind another's renewal, for as long as its own
// context lasts; the renewal runs on the service's context, so one whose caller left
// still saves the token Microsoft handed back.
func (s *Service) token(ctx context.Context) (*oauth2.Token, error) {
	select {
	case s.turn <- struct{}{}:
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	defer func() { <-s.turn }()
	return s.renew()
}

func (s *Service) renew() (*oauth2.Token, error) {
	ctx, cancel := context.WithTimeout(s.ctx, renewTimeout)
	defer cancel()
	sealer := s.seal()
	if sealer == nil || !s.Configured() {
		return nil, ErrNotConfigured
	}
	saved, err := db.New(s.store.ReadDB()).GetOneDriveToken(ctx)
	if err != nil {
		return nil, err
	}
	a := &s.access
	if !saved.Valid {
		*a = access{}
		return nil, ErrNotConnected
	}
	if a.sealed == saved.String && a.token != nil && a.token.Expiry.After(time.Now().Add(renewEarly)) {
		return a.token, nil
	}
	*a = access{}
	refresh, err := sealer.Open(saved.String, tokenPurpose)
	if err != nil {
		s.drop(ctx, saved.String, sayUnsealed, err)
		return nil, ErrNotConnected
	}
	t, err := s.oauth.TokenSource(ctx, &oauth2.Token{RefreshToken: refresh}).Token()
	if err != nil {
		return nil, s.refused(ctx, saved.String, err)
	}
	sealed := saved.String
	if t.RefreshToken != "" && t.RefreshToken != refresh {
		sealed = sealer.Seal(t.RefreshToken, tokenPurpose)
		n, err := db.New(s.store.DB()).ReplaceOneDriveToken(ctx, db.ReplaceOneDriveTokenParams{
			Token: sql.NullString{String: sealed, Valid: true}, Was: saved,
		})
		if err != nil {
			return nil, err
		}
		if n == 0 {
			// Disconnected, or connected anew, while Microsoft answered.
			return nil, errDisconnected
		}
	}
	*a = access{sealed: sealed, token: t}
	return t, nil
}

// refused is a renewal Microsoft turned down or never answered. A sign-in it refuses is
// dropped, since it will never work again; a refused app secret is said on the page, for
// the owner to replace; anything else is Microsoft out of reach for now.
func (s *Service) refused(ctx context.Context, sealed string, err error) error {
	var turnedDown *oauth2.RetrieveError
	byMicrosoft := errors.As(err, &turnedDown)
	switch {
	case byMicrosoft && turnedDown.ErrorCode == "invalid_grant":
		s.drop(ctx, sealed, saySignIn, err)
		return ErrNotConnected
	case byMicrosoft && (turnedDown.ErrorCode == "invalid_client" || turnedDown.ErrorCode == "unauthorized_client"):
		s.say(ctx, saySecret, err)
		return ErrSecret
	case byMicrosoft && turnedDown.Response != nil && busyStatus(turnedDown.Response.StatusCode):
		return &BusyError{Err: err}
	case byMicrosoft:
		return err
	}
	return &BusyError{Err: err}
}

// bearer hands a call's requests the owner's access token, waiting its turn under the
// call's context.
type bearer struct {
	s   *Service
	ctx context.Context
}

func (b bearer) Token() (*oauth2.Token, error) {
	return b.s.token(b.ctx)
}

// graph is a call's way to Graph: patient for the daily check, brief for a page's.
func (s *Service) graph(ctx context.Context, patient bool) *graph {
	return &graph{
		s:       s,
		api:     &http.Client{Transport: &oauth2.Transport{Source: bearer{s: s, ctx: ctx}, Base: http.DefaultTransport}},
		plain:   &http.Client{},
		patient: patient,
	}
}

// grants says whether Microsoft gave Files.ReadWrite, or more, among the permissions it
// names in a token's scope ("Files.ReadWrite.AppFolder Files.ReadWrite"), with or
// without Graph's address before each.
func grants(scope string) bool {
	for _, s := range strings.Fields(scope) {
		s = s[strings.LastIndex(s, "/")+1:]
		if strings.EqualFold(s, "Files.ReadWrite") || strings.EqualFold(s, "Files.ReadWrite.All") {
			return true
		}
	}
	return false
}
