package server_test

import (
	"net/http"
	"slices"
	"strings"
	"testing"
)

// historyEntry is an entry as these tests read it.
type historyEntry struct {
	by, action, subject string
	byToken             bool
	changes             []string // "field: before -> after"
}

// history reads the whole history as the admin env is signed in as, newest first.
func history(t *testing.T, e *testEnv) []historyEntry {
	t.Helper()
	data := decodeBody(t, e.get(t, "/api/v1/history?perPage=200"))
	entries, _ := data["entries"].([]any)
	out := make([]historyEntry, 0, len(entries))
	for _, raw := range entries {
		m, _ := raw.(map[string]any)
		entry := historyEntry{}
		entry.by, _ = m["by"].(string)
		entry.action, _ = m["action"].(string)
		entry.subject, _ = m["subject"].(string)
		entry.byToken, _ = m["byToken"].(bool)
		changes, _ := m["changes"].([]any)
		for _, c := range changes {
			cm, _ := c.(map[string]any)
			field, _ := cm["field"].(string)
			before, _ := cm["before"].(string)
			after, _ := cm["after"].(string)
			entry.changes = append(entry.changes, field+": "+before+" -> "+after)
		}
		out = append(out, entry)
	}
	return out
}

// newest is the newest entry, failing unless it is action.
func newest(t *testing.T, e *testEnv, action string) historyEntry {
	t.Helper()
	all := history(t, e)
	if len(all) == 0 || all[0].action != action {
		t.Fatalf("newest entry = %+v; want a %s", all, action)
	}
	return all[0]
}

// Every change to an account names who made it and what changed, and never a password.
func TestHistory_Accounts(t *testing.T) {
	env := newTestEnv(t)
	account := map[string]string{"username": "newcomer", "password": "long-enough-1"}
	if resp := env.postJSON(t, "/api/v1/auth/register", account); resp.StatusCode != http.StatusAccepted {
		t.Fatalf("sign up: %d; want 202", resp.StatusCode)
	}
	env.loginAdmin(t)
	if got := newest(t, env, "account-made"); got.by != "newcomer" || got.subject != "newcomer" {
		t.Errorf("sign-up = %+v; want newcomer's own", got)
	}

	id := findUserID(t, env, "newcomer")
	path := "/api/v1/users/" + itoa(id)
	resp := env.patchJSON(t, path, map[string]any{
		"username": "mai", "isActive": true, "permissions": []string{"bingo-cards"}, "password": "a-brand-new-1",
	})
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("change: %d; want 200", resp.StatusCode)
	}
	got := newest(t, env, "account-changed")
	want := []string{"isActive: no -> yes", "permissions:  -> bingo-cards", "username: newcomer -> mai", "password: set -> replaced"}
	if got.by != adminUser || got.byToken || got.subject != "newcomer" || !slices.Equal(got.changes, want) {
		t.Errorf("change = %+v; want %s's, with %q", got, adminUser, want)
	}

	// Asking for what it has already changes nothing, and says nothing.
	before := len(history(t, env))
	resp = env.patchJSON(t, path, map[string]any{"isActive": true})
	resp.Body.Close()
	if after := len(history(t, env)); after != before {
		t.Errorf("a change of nothing left %d entries; want %d", after, before)
	}

	user := newClient(t, env)
	signInAs(t, user, env, "mai", "a-brand-new-1")
	createToken(t, user, env)
	if got := newest(t, env, "token-made"); got.by != "mai" {
		t.Errorf("token = %+v; want mai's own", got)
	}
	resp = reqAs(t, user, env, http.MethodPut, "/api/v1/me/password",
		map[string]string{"currentPassword": "a-brand-new-1", "newPassword": "another-new-one"})
	resp.Body.Close()
	if got := newest(t, env, "password-changed"); got.by != "mai" || got.subject != "mai" {
		t.Errorf("password change = %+v; want mai's own", got)
	}

	env.del(t, path).Body.Close()
	if got := newest(t, env, "account-deleted"); got.by != adminUser || got.subject != "mai" {
		t.Errorf("delete = %+v; want %s's, of mai", got, adminUser)
	}
	for _, entry := range history(t, env) {
		if text := strings.Join(entry.changes, " "); strings.Contains(text, "brand-new") || strings.Contains(text, "argon2") {
			t.Errorf("an entry holds a password: %+v", entry)
		}
	}
}

// Settings say what changed; a key or a webhook only that it did, whoever sent it.
func TestHistory_Settings(t *testing.T) {
	env := newTestEnv(t)
	env.loginAdmin(t)
	s := decodeBody(t, env.get(t, "/api/v1/settings"))
	delete(s, "uploadedFonts")
	delete(s, "$schema")
	s["appTitle"], s["hideBingo"] = "Teahouse", true
	resp := env.putJSON(t, "/api/v1/settings", s)
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("save: %d; want 200", resp.StatusCode)
	}
	got := newest(t, env, "settings-changed")
	if len(got.changes) != 2 || !strings.HasSuffix(got.changes[0], "-> Teahouse") || got.changes[1] != "hideBingo: no -> yes" {
		t.Errorf("settings = %+v; want the title and hideBingo", got)
	}

	const key = "a-google-fonts-key"
	token := createToken(t, env.client, env)
	req, _ := http.NewRequestWithContext(t.Context(), http.MethodPut, env.url("/api/v1/settings/integrations"),
		strings.NewReader(`{"googleFontsApiKey": "`+key+`"}`))
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")
	resp, err := (&http.Client{Transport: env.client.Transport}).Do(req)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("save the key: %d; want 200", resp.StatusCode)
	}
	got = newest(t, env, "integrations-changed")
	if !got.byToken || !slices.Equal(got.changes, []string{"googleFontsApiKey: not set -> set"}) {
		t.Errorf("integrations = %+v; want the key set, by token", got)
	}
	resp = env.putJSON(t, "/api/v1/tea-rooms/webhook", map[string]string{"webhookUrl": "https://discord.com/api/webhooks/1/secret-part"})
	resp.Body.Close()
	if got := newest(t, env, "webhook-changed"); got.subject != "Tea Rooms" || strings.Contains(strings.Join(got.changes, ""), "secret-part") {
		t.Errorf("webhook = %+v; want Tea Rooms', without its address", got)
	}
}

// A refused change leaves no entry, and only an admin reads the history.
func TestHistory_RefusedAndGuarded(t *testing.T) {
	env := newTestEnv(t)
	addAccount(t, env, "staff", "password123", []string{"system-settings"})
	user := newClient(t, env)
	signInAs(t, user, env, "staff", "password123")
	if resp := getAs(t, user, env, "/api/v1/history"); resp.StatusCode != http.StatusForbidden {
		t.Errorf("history without the admin role: %d; want 403", resp.StatusCode)
	}
	if resp := reqAs(t, user, env, http.MethodDelete, "/api/v1/me/token", nil); resp.StatusCode != http.StatusNotFound {
		t.Errorf("revoking no token: %d; want 404", resp.StatusCode)
	}
	env.loginAdmin(t)
	// Only the admin's own, made by the server's command line, which names nobody.
	all := history(t, env)
	if len(all) != 1 || all[0].by != "" || all[0].action != "account-made" || all[0].subject != adminUser {
		t.Errorf("history = %+v; want the command line's admin alone", all)
	}
}
