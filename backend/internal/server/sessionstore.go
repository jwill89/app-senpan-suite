package server

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"net/http"
	"time"

	"github.com/alexedwards/scs/sqlite3store"
)

// A sign-in lasts sessionLifetime from the last time it was used: each request of a
// signed-in session moves its end to sessionLifetime from now, so staff who use the
// admin pages stay signed in, and a browser left alone for a week is signed out. The
// end is moved at most once every sessionRenewEvery, so a signed-in session is
// written to the database about once a day rather than on every request; it ends
// between 6 and 7 days after its last use.
const (
	sessionLifetime   = 7 * 24 * time.Hour
	sessionRenewEvery = 24 * time.Hour
)

// renewedDeadline is the end a session ending at deadline moves to when it is used
// at now, and whether it moves: only once a fresh end would be at least
// sessionRenewEvery later than the one it has.
func renewedDeadline(deadline, now time.Time) (time.Time, bool) {
	fresh := now.Add(sessionLifetime).UTC()
	if fresh.Sub(deadline) < sessionRenewEvery {
		return deadline, false
	}
	return fresh, true
}

// withSessionRenewal moves a signed-in session's end forward (renewedDeadline), so
// scs saves it and sends the cookie again with the new end. A session that signs
// nobody in (a passkey or Discord sign-in under way, an account deactivated or a
// password changed since) keeps the end it has. It sits inside LoadAndSave and
// withUserCache, so the account it checks is the one the request's guards reuse.
func (s *Server) withSessionRenewal(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if s.sessionUserID(r) != 0 {
			ctx := r.Context()
			if until, ok := renewedDeadline(s.sessions.Deadline(ctx), time.Now()); ok && s.currentUser(r) != nil {
				s.sessions.SetDeadline(ctx, until)
			}
		}
		next.ServeHTTP(w, r)
	})
}

// sessionStore keeps sign-ins in the database (the sessions table) through scs's
// SQLite store, so a deploy or restart signs nobody out. It stores each session
// under a SHA-256 hash of its token, so the
// database, its backups and the dev copies hold nothing that signs anyone in: the
// token itself lives only in the browser's cookie.
type sessionStore struct {
	rows *sqlite3store.SQLite3Store
}

// newSessionStore opens the store on the write pool. Expired sessions are swept
// once an hour.
func newSessionStore(db *sql.DB) sessionStore {
	return sessionStore{rows: sqlite3store.NewWithConfig(db, sqlite3store.Config{
		CleanUpInterval: time.Hour,
		TableName:       "sessions",
	})}
}

func sessionKey(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

func (s sessionStore) Find(token string) ([]byte, bool, error) {
	return s.rows.Find(sessionKey(token))
}

func (s sessionStore) Commit(token string, b []byte, expiry time.Time) error {
	return s.rows.Commit(sessionKey(token), b, expiry)
}

func (s sessionStore) Delete(token string) error {
	return s.rows.Delete(sessionKey(token))
}
