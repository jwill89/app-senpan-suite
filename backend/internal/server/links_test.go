package server_test

import (
	"context"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"

	"app-suite/internal/auth"
	"app-suite/internal/links"
)

// linkEnv is a test server opening links at /test-link/ from a set of tokens (the
// server opens forms' links at /f/ itself), and a client that stops at each redirect,
// as a test of where a link sends a browser needs.
type linkEnv struct {
	*testEnv
	noFollow *http.Client
	// hashes are the token hashes find was asked for.
	hashes []string
	// page is the page find answers for a link it finds.
	page string
}

func newLinkEnv(t *testing.T, tokens map[string]links.Grant, failing bool) *linkEnv {
	t.Helper()
	env := &linkEnv{testEnv: newTestEnv(t), page: "/forms/7"}
	byHash := make(map[string]links.Grant, len(tokens))
	for token, grant := range tokens {
		byHash[auth.HashToken(token)] = grant
	}
	env.srv.OpenLinksAtForTest("/test-link/", func(_ context.Context, hash string) (links.Grant, string, bool, error) {
		env.hashes = append(env.hashes, hash)
		if failing {
			return links.Grant{}, "", false, errors.New("the database is gone")
		}
		grant, ok := byHash[hash]
		return grant, env.page, ok, nil
	})
	env.srv.ServeGrantsForTest()
	client := *env.client
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	env.noFollow = &client
	return env
}

// open opens path without following its redirect, and answers where it sends the browser.
func (e *linkEnv) open(t *testing.T, path string) string {
	t.Helper()
	resp, err := e.noFollow.Get(e.url(path))
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusSeeOther {
		t.Fatalf("GET %s: %d, want 303", path, resp.StatusCode)
	}
	if got := resp.Header.Get("Cache-Control"); got != "no-store" {
		t.Fatalf("GET %s: Cache-Control %q", path, got)
	}
	return resp.Header.Get("Location")
}

// holds reports whether the client's session holds the grant the path names.
func (e *linkEnv) holds(t *testing.T, kind, id, generation string) bool {
	t.Helper()
	resp := e.get(t, "/test-grants/"+kind+"/"+id+"/"+generation)
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	return string(body) == "held"
}

func newToken(t *testing.T) string {
	t.Helper()
	token, _, err := auth.NewLinkToken()
	if err != nil {
		t.Fatal(err)
	}
	return token
}

func TestALinkFoundGrantsItsPageAndSendsTheBrowserThere(t *testing.T) {
	token := newToken(t)
	env := newLinkEnv(t, map[string]links.Grant{token: {Kind: links.Form, ID: 7, Generation: 2}}, false)
	if env.holds(t, links.Form, "7", "2") {
		t.Fatal("a fresh browser holds the grant")
	}

	if got := env.open(t, "/test-link/"+token); got != "/forms/7" {
		t.Fatalf("the link sent the browser to %q", got)
	}
	if len(env.hashes) != 1 || env.hashes[0] != auth.HashToken(token) {
		t.Fatalf("looked up %v, want the token's hash alone", env.hashes)
	}
	if !env.holds(t, links.Form, "7", "2") {
		t.Fatal("opening the link granted nothing")
	}
	if env.holds(t, links.Form, "7", "1") || env.holds(t, links.Upload, "7", "0") {
		t.Fatal("the grant reaches what the link doesn't open")
	}
}

func TestALinkThatOpensNothingSaysSo(t *testing.T) {
	env := newLinkEnv(t, nil, false)
	for _, path := range []string{
		"/test-link/" + newToken(t),             // no link has it
		"/test-link/short",                      // not a token at all
		"/test-link/" + strings.Repeat("!", 43), // a token's length, not its alphabet
	} {
		if got := env.open(t, path); got != "/link?error=invalid" {
			t.Errorf("%s sent the browser to %q", path, got)
		}
	}
	if len(env.hashes) != 1 {
		t.Fatalf("%d lookups, want 1: a token that can't be one is never looked up", len(env.hashes))
	}
}

func TestALinkWhoseLookupFailsSaysSo(t *testing.T) {
	env := newLinkEnv(t, nil, true)
	if got := env.open(t, "/test-link/"+newToken(t)); got != "/link?error=failed" {
		t.Fatalf("a failed lookup sent the browser to %q", got)
	}
	if env.holds(t, links.Form, "7", "2") {
		t.Fatal("a failed lookup granted something")
	}
}

func TestALinkNeverSendsTheBrowserToAnotherSite(t *testing.T) {
	token := newToken(t)
	env := newLinkEnv(t, map[string]links.Grant{token: {Kind: links.Form, ID: 7, Generation: 2}}, false)
	for _, page := range []string{"https://elsewhere.example/", "//elsewhere.example/", `/\elsewhere.example/`, "forms/7"} {
		env.page = page
		if got := env.open(t, "/test-link/"+token); got != "/link?error=failed" {
			t.Errorf("a link whose page is %q sent the browser to %q", page, got)
		}
	}
	if env.holds(t, links.Form, "7", "2") {
		t.Fatal("a link whose page is elsewhere granted something")
	}
}

// Thirty tokens that open nothing in ten minutes, and the address opens nothing more
// for the rest of them, a working link included; a link that works never counts.
func TestAnAddressGuessingTokensIsStopped(t *testing.T) {
	good := newToken(t)
	env := newLinkEnv(t, map[string]links.Grant{good: {Kind: links.Form, ID: 7}}, false)
	for range 5 {
		if got := env.open(t, "/test-link/"+good); got != "/forms/7" {
			t.Fatalf("the link sent the browser to %q", got)
		}
	}
	for i := range 30 {
		if got := env.open(t, "/test-link/"+newToken(t)); got != "/link?error=invalid" {
			t.Fatalf("miss %d sent the browser to %q", i+1, got)
		}
	}
	looked := len(env.hashes)
	if got := env.open(t, "/test-link/"+good); got != "/link?error=busy" {
		t.Fatalf("past the limit the link sent the browser to %q", got)
	}
	if len(env.hashes) != looked {
		t.Fatal("an address past the limit was still looked up for")
	}
}
