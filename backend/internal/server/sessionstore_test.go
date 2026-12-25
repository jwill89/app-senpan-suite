package server_test

import (
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"testing"
	"time"

	"github.com/alexedwards/scs/v2"

	"app-suite/internal/api"
	"app-suite/internal/api/apitest"
	"app-suite/internal/live"
	"app-suite/internal/server"
	"app-suite/internal/store"
	"app-suite/internal/store/storetest"
)

const week = 7 * 24 * time.Hour

// A session in use moves its end to a week from now, but only once a day: one moved
// less than a day ago stays as it is.
func TestASessionInUseMovesItsEndOnceADay(t *testing.T) {
	now := time.Date(2026, 12, 7, 18, 0, 0, 0, time.UTC)
	for _, c := range []struct {
		name     string
		deadline time.Time
		moves    bool
	}{
		{"just signed in", now.Add(week), false},
		{"moved 23 hours ago", now.Add(week - 23*time.Hour), false},
		{"moved a day ago", now.Add(week - 24*time.Hour), true},
		{"moved 6 days ago", now.Add(24 * time.Hour), true},
	} {
		t.Run(c.name, func(t *testing.T) {
			until, moved := server.RenewedDeadlineForTest(c.deadline, now)
			if moved != c.moves {
				t.Fatalf("moved = %v, want %v", moved, c.moves)
			}
			want := c.deadline
			if c.moves {
				want = now.Add(week)
			}
			if !until.Equal(want) {
				t.Fatalf("end = %v, want %v", until, want)
			}
		})
	}
}

// Signing in gives a cookie that lasts a week, and using the session a day or more
// later moves its end, in the database and the cookie, to a week from then.
func TestASignInLastsAWeekFromItsLastUse(t *testing.T) {
	e := newTestEnv(t)
	resp := e.postJSON(t, "/api/v1/auth/login", map[string]string{
		"username": adminUser, "password": adminPass,
	})
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("sign-in: %d", resp.StatusCode)
	}
	assertCookieLasts(t, resp, week)

	// Used the same day: the end stays where it is, so nothing is written.
	resp = e.get(t, "/api/v1/me")
	resp.Body.Close()
	if c := sessionSetBy(resp); c != nil {
		t.Fatalf("a session used the day it was signed in sent its cookie again: %v", c)
	}

	// Used two days later: the end moves to a week from now.
	e.ageSession(t, 2*24*time.Hour)
	resp = e.get(t, "/api/v1/me")
	if name := accountName(t, resp); name != adminUser {
		t.Fatalf("who am I = %q, want %q", name, adminUser)
	}
	assertCookieLasts(t, resp, week)
	if end := e.sessionDeadline(t); time.Until(end) < week-time.Minute {
		t.Fatalf("the stored session ends %v from now, want a week", time.Until(end))
	}
}

// A session that no longer signs anyone in keeps the end it has: here the account's
// password changed elsewhere since.
func TestASessionThatSignsNobodyInIsNotRenewed(t *testing.T) {
	e := newTestEnv(t)
	e.loginAdmin(t)
	e.ageSession(t, 2*24*time.Hour)
	before := e.sessionDeadline(t)
	if _, err := e.store.DB().ExecContext(t.Context(),
		`UPDATE users SET password_epoch = password_epoch + 1 WHERE username = ?`, adminUser); err != nil {
		t.Fatal(err)
	}

	resp := e.get(t, "/api/v1/me")
	if c := sessionSetBy(resp); c != nil {
		t.Fatalf("a session signing nobody in sent its cookie again: %v", c)
	}
	if name := accountName(t, resp); name != "" {
		t.Fatalf("who am I = %q, want nobody", name)
	}
	if after := e.sessionDeadline(t); !after.Equal(before) {
		t.Fatalf("the stored session's end moved from %v to %v", before, after)
	}
}

// sessionRow is the sessions table's key for the client's session.
func (e *testEnv) sessionRow(t *testing.T) string {
	t.Helper()
	token := sessionCookie(t, e)
	if token == "" {
		t.Fatal("the client holds no session cookie")
	}
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

// sessionDeadline is the end the client's session has in the database.
func (e *testEnv) sessionDeadline(t *testing.T) time.Time {
	t.Helper()
	var data []byte
	if err := e.store.DB().QueryRowContext(t.Context(),
		`SELECT data FROM sessions WHERE token = ?`, e.sessionRow(t)).Scan(&data); err != nil {
		t.Fatal(err)
	}
	deadline, _, err := scs.GobCodec{}.Decode(data)
	if err != nil {
		t.Fatal(err)
	}
	return deadline
}

// ageSession moves the client's session's end back by d in the database, as though
// it had last been moved d ago.
func (e *testEnv) ageSession(t *testing.T, d time.Duration) {
	t.Helper()
	row := e.sessionRow(t)
	var data []byte
	if err := e.store.DB().QueryRowContext(t.Context(),
		`SELECT data FROM sessions WHERE token = ?`, row).Scan(&data); err != nil {
		t.Fatal(err)
	}
	deadline, values, err := scs.GobCodec{}.Decode(data)
	if err != nil {
		t.Fatal(err)
	}
	deadline = deadline.Add(-d)
	if data, err = (scs.GobCodec{}).Encode(deadline, values); err != nil {
		t.Fatal(err)
	}
	if _, err := e.store.DB().ExecContext(t.Context(),
		`UPDATE sessions SET data = ?, expiry = julianday(?) WHERE token = ?`,
		data, deadline.UTC().Format("2006-01-02T15:04:05.999"), row); err != nil {
		t.Fatal(err)
	}
}

// sessionSetBy is the session cookie an answer sets, or nil.
func sessionSetBy(resp *http.Response) *http.Cookie {
	for _, c := range resp.Cookies() {
		if c.Name == api.SessionCookie {
			return c
		}
	}
	return nil
}

// assertCookieLasts fails unless the answer sets the session cookie to last about d.
func assertCookieLasts(t *testing.T, resp *http.Response, d time.Duration) {
	t.Helper()
	c := sessionSetBy(resp)
	if c == nil {
		t.Fatal("the answer set no session cookie")
	}
	if got := time.Duration(c.MaxAge) * time.Second; got < d-time.Minute || got > d+time.Minute {
		t.Fatalf("the session cookie lasts %v, want %v", got, d)
	}
}

// A sign-in outlives a restart, since sessions live in the database, and the
// database holds only a hash of the session's token, never the cookie's value.
func TestSessionsOutliveARestartAndAreStoredHashed(t *testing.T) {
	path := storetest.Path(t)
	start := func() *testEnv {
		st, err := store.New(t.Context(), path, nil)
		if err != nil {
			t.Fatal(err)
		}
		ts := httptest.NewTLSServer(server.New(t.Context(), st, live.New(), t.TempDir(), nil))
		jar, _ := cookiejar.New(nil)
		client := ts.Client()
		client.Jar = jar
		client.Transport = apitest.Transport(t, client.Transport)
		return &testEnv{ts: ts, client: client, store: st}
	}

	first := start()
	makeAdmin(t, first.store)
	first.loginAdmin(t)
	at, _ := url.Parse(first.ts.URL)
	cookies := first.client.Jar.Cookies(at)
	if len(cookies) == 0 {
		t.Fatal("signing in set no cookie")
	}
	var token string
	for _, c := range cookies {
		if c.Name == api.SessionCookie {
			token = c.Value
		}
	}
	if token == "" {
		t.Fatalf("no session cookie among %v", cookies)
	}

	var stored []string
	rows, err := first.store.DB().QueryContext(t.Context(), `SELECT token FROM sessions`)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var s string
		if err := rows.Scan(&s); err != nil {
			t.Fatal(err)
		}
		stored = append(stored, s)
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	if err := rows.Close(); err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256([]byte(token))
	if len(stored) != 1 || stored[0] != hex.EncodeToString(sum[:]) {
		t.Fatalf("sessions table holds %v; want only the SHA-256 of the cookie's token", stored)
	}

	first.ts.Close()
	if err := first.store.Close(); err != nil {
		t.Fatal(err)
	}

	second := start()
	t.Cleanup(func() { second.ts.Close(); second.store.Close() })
	again, _ := url.Parse(second.ts.URL)
	second.client.Jar.SetCookies(again, cookies)
	if name := second.signedInAs(t); name != adminUser {
		t.Fatalf("the sign-in did not survive the restart (who am I = %q)", name)
	}
}
