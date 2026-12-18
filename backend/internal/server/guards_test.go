package server_test

import (
	"net/http"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/danielgtaylor/huma/v2"

	"app-suite/internal/api"
)

// publicOperations are the operations anyone may call, signed in or not. An operation
// added to the API is refused to strangers unless it is named here, on purpose.
// (connect-onedrive sends whoever isn't an admin back to the site itself.)
var publicOperations = []string{
	"begin-passkey-sign-in", "cancel-mcdf-upload", "connect-onedrive", "draw-garapon",
	"enter-gil-lottery", "enter-raffle", "finish-discord-sign-in", "finish-mcdf-upload",
	"finish-passkey-sign-in", "get-active-style", "get-board", "get-config", "get-font-file",
	"get-font-kit", "get-game", "get-garapon-player", "get-google-font-css", "get-google-font-file",
	"get-gpose-photo", "get-me", "get-public-ema-board", "get-public-festival-map", "get-public-form",
	"get-public-gil-lottery", "get-public-gpose-booth", "get-public-mcdf-link", "get-public-style",
	"get-public-tea-room", "get-raffle", "get-settings", "get-stamp-card", "get-version",
	"list-google-fonts", "list-open-stamp-rallies", "list-public-ema-boards", "list-public-festival-maps",
	"list-public-gil-lotteries", "list-public-gpose-booths", "list-public-styles",
	"list-public-tea-rooms", "list-raffles", "look-up-ema-plaques", "look-up-gil-lottery-entry",
	"look-up-gpose-signups", "look-up-raffle-entries", "look-up-stamp-cards", "onedrive-callback",
	"open-discord-invite", "read-festival-dashboard", "request-card", "request-ema-plaque",
	"send-form-response", "send-mcdf-piece", "send-yoever", "sign-in", "sign-out", "sign-up",
	"sign-up-for-stamp-rally", "sign-up-gpose-booth", "stamp-stamp-card", "start-discord-sign-in",
	"start-mcdf-upload", "stream-board-events", "stream-festival-events", "stream-gil-lottery-events",
	"submit-ema-plaque",
}

// accountOperations are the operations any signed-in account may call, whatever its
// permissions: what it knows of itself, and its own credentials.
var accountOperations = []string{
	"add-passkey", "begin-passkey", "change-password", "create-token", "delete-passkey", "get-token",
	"list-passkeys", "revoke-token",
}

// pathParameter is a path's {parameter}.
var pathParameter = regexp.MustCompile(`\{[^}]+\}`)

// TestEveryOperationIsGuarded calls every operation as a stranger and then as an account
// with no permissions: the first gets 401 from all but publicOperations, and the second 403
// from all but those and accountOperations.
func TestEveryOperationIsGuarded(t *testing.T) {
	env := newTestEnv(t)
	addAccount(t, env, "nobody", "correct horse battery", nil)
	seen := map[string]bool{}
	expect := func(want int, open ...string) {
		for path, item := range api.Document().Paths {
			for method, op := range operations(item) {
				seen[op.OperationID] = true
				if slices.Contains(open, op.OperationID) {
					continue
				}
				// A club that isn't there is a 404 before its page's permission is looked at.
				at := api.Prefix + pathParameter.ReplaceAllString(strings.Replace(path, "{club}", "yaoi", 1), "1")
				var body any
				if op.RequestBody != nil {
					body = map[string]any{}
				}
				if got := status(env.reqJSON(t, method, at, body)); got != want {
					t.Errorf("%s (%s %s): %d, want %d", op.OperationID, method, path, got, want)
				}
			}
		}
	}

	expect(http.StatusUnauthorized, publicOperations...)
	env.signIn(t, "nobody", "correct horse battery")
	expect(http.StatusForbidden, slices.Concat(publicOperations, accountOperations)...)

	for _, id := range slices.Concat(publicOperations, accountOperations) {
		if !seen[id] {
			t.Errorf("%s is listed as open, and no operation has that name", id)
		}
	}
}

// operations is a path's operations by method.
func operations(item *huma.PathItem) map[string]*huma.Operation {
	ops := map[string]*huma.Operation{
		http.MethodGet: item.Get, http.MethodPost: item.Post, http.MethodPut: item.Put,
		http.MethodPatch: item.Patch, http.MethodDelete: item.Delete,
	}
	for method, op := range ops {
		if op == nil {
			delete(ops, method)
		}
	}
	return ops
}
