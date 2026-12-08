package server

import (
	"context"
	"net/http"
	"net/url"
	"strconv"

	"app-suite/internal/links"
)

// RouteAnilistForTest points the server's AniList client at targetURL (a test
// server) by rewriting each outbound request's scheme and host, so a test can keep a
// valid, allowlisted anilist_api_url setting - exercising the allowlist end to end -
// while still reaching its local mock.
func (s *Server) RouteAnilistForTest(targetURL string) error {
	target, err := url.Parse(targetURL)
	if err != nil {
		return err
	}
	s.anilist.HTTP.Transport = rewriteHostRoundTripper{scheme: target.Scheme, host: target.Host}
	return nil
}

// rewriteHostRoundTripper redirects every request to a fixed scheme+host,
// leaving the path/query intact (test-only; see RouteAnilistForTest).
type rewriteHostRoundTripper struct{ scheme, host string }

func (rt rewriteHostRoundTripper) RoundTrip(req *http.Request) (*http.Response, error) {
	req.URL.Scheme = rt.scheme
	req.URL.Host = rt.host
	return http.DefaultTransport.RoundTrip(req)
}

// RouteDiscordSignInForTest turns Discord sign-in on with test credentials and points
// it at a stand-in for Discord at baseURL, which answers /authorize, /token and /me.
func (s *Server) RouteDiscordSignInForTest(baseURL string) {
	s.discordOAuth.ClientID = "senpan-test"
	s.discordOAuth.ClientSecret = "not-a-secret"
	s.discordOAuth.AuthURL = baseURL + "/authorize"
	s.discordOAuth.TokenURL = baseURL + "/token"
	s.discordOAuth.MeURL = baseURL + "/me"
}

// RouteGoogleFontsForTest points the Google Fonts fetches at a stand-in at baseURL,
// which answers the CSS API at /css2 and serves the font files under /s/.
func (s *Server) RouteGoogleFontsForTest(baseURL string) {
	s.googleFonts.CSSURL = baseURL + "/css2"
	s.googleFonts.FileURL = baseURL + "/s/"
}

// OpenLinksAtForTest opens the links find finds at prefix, as a feature opens its own.
func (s *Server) OpenLinksAtForTest(prefix string, find func(ctx context.Context, hash string) (links.Grant, string, bool, error)) {
	s.openLinksAt(prefix, find)
}

// ServeGrantsForTest answers GET /test-grants/{kind}/{id}/{generation} with "held" when
// the session holds that grant and "not held" when it doesn't, as a page's reads will
// check it.
func (s *Server) ServeGrantsForTest() {
	s.siteMux.Handle("GET /test-grants/{kind}/{id}/{generation}", s.sessions.LoadAndSave(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
		generation, _ := strconv.ParseInt(r.PathValue("generation"), 10, 64)
		if links.Holds(r.Context(), s.sessions, links.Grant{Kind: r.PathValue("kind"), ID: id, Generation: generation}) {
			_, _ = w.Write([]byte("held"))
			return
		}
		_, _ = w.Write([]byte("not held"))
	})))
}

// The following expose pure, unexported helpers to the external server_test
// package so their logic can be unit-tested without spinning up the HTTP server.
var (
	// AdminMutationResourceForTest maps a write's path to the resource_changed
	// resource it tells, including the deliberate exclusion of the public
	// ".../enter" and ".../draw" paths.
	AdminMutationResourceForTest = adminMutationResource
	// AccountMutationForTest reports whether a write's path has the staff streams
	// check their accounts again.
	AccountMutationForTest = accountMutation
	// LogClientIPForTest exposes the client-address extraction used for the
	// request log's ip field.
	LogClientIPForTest = logClientIP
	// ExpireDueTeaRoomLocksForTest runs ONE pass of the lock-expiry sweep, so what
	// the scheduler decides - unlock and announce, or leave the lock alone - can be
	// exercised without waiting on its ticker.
	ExpireDueTeaRoomLocksForTest = (*Server).expireDueTeaRoomLocks
	// ExpireGposePhotosForTest runs the gpose photo sweep as at the time given.
	ExpireGposePhotosForTest = (*Server).expireGposePhotos
	// RenewedDeadlineForTest is the end a session in use moves to, and whether it
	// moves.
	RenewedDeadlineForTest = renewedDeadline
)

// DataDirForTest exposes the server's dataDir so external tests can seed
// upload files mid-test (e.g. adding a font after the env is built).
func (s *Server) DataDirForTest() string { return s.dataDir }

// FontSecretForTest is the key the font link tokens are made with, so a test can make
// a token of an earlier time bucket.
func (s *Server) FontSecretForTest(ctx context.Context) ([]byte, error) { return s.fonts.Secret(ctx) }
