package server

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"

	"app-suite/internal/auth"
	"app-suite/internal/db"
	"app-suite/internal/links"
)

// Opening a secret link (internal/links): GET /f/<token> opens a form, /u/<token> an
// MCDF upload page. The token is looked up by its hash; a link found adds its grant to
// the browser's session and answers 303 to its page, so the token leaves the address
// bar, the history and any Referer. Every other outcome answers 303 to linkProblemPage
// with the reason, as Discord sign-in sends its failures to the sign-in page. Neither
// path reaches the app's access log (the site layer has none) or Apache's (the vhost
// leaves them out).

// linkProblemPage is the SPA's page that says why a link opened nothing.
const linkProblemPage = "/link"

// The reasons linkProblemPage is sent, as its error query (frontend/src/views/LinkView.vue).
const (
	linkInvalid = "invalid" // no link has the token: mistyped, replaced or revoked
	linkBusy    = "busy"    // the address has tried too many tokens that open nothing
	linkFailed  = "failed"  // the lookup failed
)

// linkFinder finds the link whose token hashes to hash (auth.HashToken): what it
// grants and the page it opens. found is false when no link has it.
type linkFinder func(ctx context.Context, hash string) (grant links.Grant, page string, found bool, err error)

// openLinksAt answers GET <prefix><token> by opening the link find finds. prefix is
// "/f/" or "/u/", which the service worker leaves to the server (vite.config.ts) and
// the vhost leaves out of its log.
func (s *Server) openLinksAt(prefix string, find linkFinder) {
	s.siteMux.Handle("GET "+prefix+"{token}", s.sessions.LoadAndSave(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		page := s.openLink(r, find)
		http.Redirect(w, r, page, http.StatusSeeOther) //nolint:gosec // G710: page is the problem page or one openLink checked is on this site (onThisSite)
	})))
}

// openLink opens the link r names and answers the page to send the browser to.
func (s *Server) openLink(r *http.Request, find linkFinder) string {
	ip := clientIP(r)
	if s.linkOpenLimiter.RetryAfter(ip) > 0 {
		return linkProblemPage + "?error=" + linkBusy
	}
	token := r.PathValue("token")
	if !links.WellFormed(token) {
		s.linkOpenLimiter.Fail(ip)
		return linkProblemPage + "?error=" + linkInvalid
	}
	grant, page, found, err := find(r.Context(), auth.HashToken(token))
	if err != nil {
		slog.ErrorContext(r.Context(), "open a link", "path", redactSensitivePath(r.URL.Path), "error", err)
		return linkProblemPage + "?error=" + linkFailed
	}
	if !found {
		// A link that works never counts, nor resets the count: one link held can't be
		// used to clear the way for guesses.
		s.linkOpenLimiter.Fail(ip)
		return linkProblemPage + "?error=" + linkInvalid
	}
	if !onThisSite(page) {
		slog.ErrorContext(r.Context(), "open a link: its page is not on this site", "path", redactSensitivePath(r.URL.Path), "page", page)
		return linkProblemPage + "?error=" + linkFailed
	}
	ctx := r.Context()
	links.Add(ctx, s.sessions, grant)
	// A session that signs nobody in keeps the end it was made with, so one made days
	// ago, for a passkey's sign-in or another link, is given the full time again.
	if s.sessionUserID(r) == 0 {
		s.sessions.SetDeadline(ctx, time.Now().Add(sessionLifetime))
	}
	return page
}

// onThisSite reports whether page is a path on this site: one slash first, since a
// browser reads "//host" and "/\host" as another site.
func onThisSite(page string) bool {
	return strings.HasPrefix(page, "/") && !strings.HasPrefix(page, "//") && !strings.HasPrefix(page, "/\\")
}

// findFormLink finds the form whose link's token hashes to hash, which opens its page,
// /forms/<id>, for answering. The grant names the link's generation, so a new link, or
// none, ends what this one granted.
func (s *Server) findFormLink(ctx context.Context, hash string) (links.Grant, string, bool, error) {
	f, err := db.New(s.store.ReadDB()).FindFormLink(ctx, sql.NullString{String: hash, Valid: true})
	if errors.Is(err, sql.ErrNoRows) {
		return links.Grant{}, "", false, nil
	}
	if err != nil {
		return links.Grant{}, "", false, err
	}
	return links.Grant{Kind: links.Form, ID: f.ID, Generation: f.LinkGeneration}, "/forms/" + strconv.FormatInt(f.ID, 10), true, nil
}

// findUploadLink is the MCDF upload link whose token has hash, and its upload page.
// Opening one notes that it was used, for the MCDF Library page.
func (s *Server) findUploadLink(ctx context.Context, hash string) (links.Grant, string, bool, error) {
	id, err := db.New(s.store.ReadDB()).FindMcdfLink(ctx, hash)
	if errors.Is(err, sql.ErrNoRows) {
		return links.Grant{}, "", false, nil
	}
	if err != nil {
		return links.Grant{}, "", false, err
	}
	if err := db.New(s.store.DB()).TouchMcdfLink(context.WithoutCancel(ctx), id); err != nil {
		slog.Warn("note an upload link's use", "link", id, "error", err)
	}
	return links.Grant{Kind: links.Upload, ID: id}, "/mcdf-upload/" + strconv.FormatInt(id, 10), true, nil
}
