package server_test

import (
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"net/http"
	"strings"
	"testing"

	"golang.org/x/crypto/argon2"

	"app-suite/internal/auth"
)

// webhook is an address that passes for a Discord webhook, with a mark to look for.
const webhook = "https://discord.com/api/webhooks/1/MARK"

// dump is every text value of every table, to look for a secret in.
func (e *testEnv) dump(t *testing.T) string {
	t.Helper()
	var out strings.Builder
	tables, err := e.store.ReadDB().QueryContext(t.Context(), `SELECT name FROM sqlite_master WHERE type = 'table'`)
	if err != nil {
		t.Fatal(err)
	}
	defer tables.Close()
	for tables.Next() {
		var name string
		if err := tables.Scan(&name); err != nil {
			t.Fatal(err)
		}
		rows, err := e.store.ReadDB().QueryContext(t.Context(), fmt.Sprintf("SELECT * FROM %q", name))
		if err != nil {
			t.Fatal(err)
		}
		columns, err := rows.Columns()
		if err != nil {
			t.Fatal(err)
		}
		for rows.Next() {
			values := make([]any, len(columns))
			for i := range values {
				values[i] = new(any)
			}
			if err := rows.Scan(values...); err != nil {
				t.Fatal(err)
			}
			for i, v := range values {
				fmt.Fprintf(&out, "%s.%s=%v\n", name, columns[i], *v.(*any))
			}
		}
		if err := rows.Err(); err != nil {
			t.Fatal(err)
		}
		_ = rows.Close()
	}
	if err := tables.Err(); err != nil {
		t.Fatal(err)
	}
	return out.String()
}

// Every webhook and key staff save reads back as they typed it, and the database holds
// none of them as typed.
func TestSecretsAreSealedInTheDatabase(t *testing.T) {
	env := newTestEnv(t)
	env.loginAdmin(t)
	hook := map[string]any{"webhookUrl": webhook}

	for _, path := range []string{"/api/v1/affiliates/webhook", "/api/v1/tea-rooms/webhook", "/api/v1/book-clubs/yaoi/webhook"} {
		var got map[string]any
		decodeInto(t, env.putJSON(t, path, hook), http.StatusOK, &got)
		decodeInto(t, env.get(t, path), http.StatusOK, &got)
		if got["webhookUrl"] != webhook {
			t.Errorf("%s reads %v", path, got["webhookUrl"])
		}
	}
	var keys map[string]any
	decodeInto(t, env.putJSON(t, "/api/v1/settings/integrations", map[string]any{"googleFontsApiKey": "MARK-fonts"}), http.StatusOK, &keys)
	if keys["googleFontsApiKey"] != "MARK-fonts" {
		t.Errorf("the fonts key reads %v", keys["googleFontsApiKey"])
	}

	var made, saved map[string]any
	decodeInto(t, env.postJSON(t, "/api/v1/announcement-types", map[string]any{"name": "News", "webhookUrl": webhook}), http.StatusCreated, &made)
	decodeInto(t, env.putJSON(t, fmt.Sprintf("/api/v1/announcement-types/%v", made["id"]), map[string]any{"name": "Newer", "webhookUrl": webhook}), http.StatusOK, &saved)
	if made["webhookUrl"] != webhook || saved["webhookUrl"] != webhook {
		t.Errorf("an announcement type reads %v, then %v", made["webhookUrl"], saved["webhookUrl"])
	}

	mapID := env.createMap(t, "Obon")
	body := emaBoardBody(mapID, []map[string]any{day(hook)}, nil)
	decodeInto(t, env.postJSON(t, "/api/v1/ema-boards", body), http.StatusCreated, &made)
	first := made["windows"].([]any)[0].(map[string]any)
	body["windows"] = []map[string]any{day(map[string]any{"id": first["id"], "label": "Day one", "webhookUrl": webhook})}
	decodeInto(t, env.putJSON(t, fmt.Sprintf("/api/v1/ema-boards/%v", made["id"]), body), http.StatusOK, &saved)
	if got := saved["windows"].([]any)[0].(map[string]any)["webhookUrl"]; first["webhookUrl"] != webhook || got != webhook {
		t.Errorf("a plaque board's day reads %v, then %v", first["webhookUrl"], got)
	}

	solo := env.createGposeType(t, "Solo")
	env.createGposeBooth(t, map[string]any{"types": []map[string]any{{"typeId": solo, "price": 0}}, "webhookUrl": webhook})

	garapon := env.createGarapon(t, "Drum", nil)
	token, _ := env.issueLink(t, garapon, "Aria Ashwood", 1)["token"].(string)
	if token == "" {
		t.Fatal("a drawing link came without its token")
	}
	var player map[string]any
	decodeInto(t, env.get(t, "/api/v1/garapon-players/"+token), http.StatusOK, &player)

	fontKey, err := env.srv.FontSecretForTest(t.Context())
	if err != nil {
		t.Fatal(err)
	}

	kept := env.dump(t)
	if strings.Contains(kept, hex.EncodeToString(fontKey)) {
		t.Error("the database holds the key font links are made with")
	}
	if strings.Contains(kept, "MARK") {
		t.Error("the database holds a webhook or key as it was typed")
	}
	if strings.Contains(kept, token) {
		t.Error("the database holds a drawing link's token")
	}
}

// Without the host's key nothing that must be sealed is saved, and clearing still works.
func TestNoSecretIsSavedWithoutAKey(t *testing.T) {
	env := newTestEnv(t)
	env.loginAdmin(t)
	garapon := env.createGarapon(t, "Drum", nil)
	env.srv.SetSealer(nil)

	for name, resp := range map[string]*http.Response{
		"a webhook":        env.putJSON(t, "/api/v1/affiliates/webhook", map[string]any{"webhookUrl": webhook}),
		"the fonts key":    env.putJSON(t, "/api/v1/settings/integrations", map[string]any{"googleFontsApiKey": "MARK"}),
		"a type's webhook": env.postJSON(t, "/api/v1/announcement-types", map[string]any{"name": "News", "webhookUrl": webhook}),
		"a drawing link":   env.postJSON(t, fmt.Sprintf("/api/v1/garapons/%d/players", garapon), map[string]any{"playerName": "Aria Ashwood", "world": "", "maxDraws": 1}),
	} {
		if got := status(resp); got != http.StatusInternalServerError {
			t.Errorf("%s without a key: %d, want 500", name, got)
		}
	}
	if got := status(env.putJSON(t, "/api/v1/affiliates/webhook", map[string]any{"webhookUrl": ""})); got != http.StatusOK {
		t.Errorf("clearing a webhook without a key: %d, want 200", got)
	}
	if strings.Contains(env.dump(t), "MARK") {
		t.Error("a secret was saved without a key")
	}
}

// Signing in hashes a password again when its hash was made with weaker parameters, and
// ends no session by it.
func TestSignInStrengthensAnOldHash(t *testing.T) {
	env := newTestEnv(t)
	env.loginAdmin(t)
	// adminPass under weaker parameters, as an earlier release could have hashed it.
	salt := []byte("a salt of 16 byt")
	old := fmt.Sprintf("$argon2id$v=19$m=1024,t=1,p=1$%s$%s", base64.RawStdEncoding.EncodeToString(salt),
		base64.RawStdEncoding.EncodeToString(argon2.IDKey([]byte(adminPass), salt, 1, 1024, 1, 32)))
	if _, err := env.store.DB().ExecContext(t.Context(), `UPDATE users SET password_hash = ? WHERE username = ?`, old, adminUser); err != nil {
		t.Fatal(err)
	}
	login := map[string]any{"username": adminUser, "password": adminPass}
	if got := status(env.postJSON(t, "/api/v1/auth/login", login)); got != http.StatusOK {
		t.Fatalf("signing in on an old hash: %d", got)
	}
	var hash string
	var epoch int
	if err := env.store.ReadDB().QueryRowContext(t.Context(), `SELECT password_hash, password_epoch FROM users WHERE username = ?`, adminUser).Scan(&hash, &epoch); err != nil {
		t.Fatal(err)
	}
	if hash == old || auth.NeedsRehash(hash) {
		t.Errorf("the hash was left as it was: %.30s", hash)
	}
	if ok, err := auth.Verify(adminPass, hash); !ok || err != nil {
		t.Errorf("the new hash doesn't take the password: %v %v", ok, err)
	}
	if got := status(env.get(t, "/api/v1/me")); got != http.StatusOK {
		t.Errorf("the session after it: %d, want 200", got)
	}
}
