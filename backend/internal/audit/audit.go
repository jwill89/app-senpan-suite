// Package audit keeps the history of who changed the site's accounts, permissions and
// settings, for the admins to read (the History page). An entry is written in the
// transaction of the change it describes, so neither lands without the other.
package audit

import (
	"context"
	"encoding/json"
	"reflect"
	"slices"
	"strconv"
	"strings"

	"app-suite/internal/db"
)

// The actions an entry can name.
const (
	AccountMade          = "account-made"
	AccountChanged       = "account-changed"
	AccountDeleted       = "account-deleted"
	PasswordChanged      = "password-changed"
	PasskeyAdded         = "passkey-added"
	PasskeyRemoved       = "passkey-removed"
	TokenMade            = "token-made"
	TokenRevoked         = "token-revoked"
	DiscordLinkMade      = "discord-link-made"
	DiscordLinked        = "discord-linked"
	DiscordUnlinked      = "discord-unlinked"
	SettingsChanged      = "settings-changed"
	IntegrationsChanged  = "integrations-changed"
	WebhookChanged       = "webhook-changed"
	OneDriveConnected    = "onedrive-connected"
	OneDriveDisconnected = "onedrive-disconnected"
)

// Actor is who made a change, by the username it had then. The zero Actor is the
// server's own command line.
type Actor struct {
	Name string
	// ByToken is whether it came with the account's access token instead of a sign-in.
	ByToken bool
}

// Change is one field's value before and after, as people read it. A secret's value
// never goes in: a field that holds one says only Set, NotSet or Replaced.
type Change struct {
	Field  string `json:"field"`
	Before string `json:"before"`
	After  string `json:"after"`
}

// What a secret's field says in place of its value.
const (
	Set      = "set"
	NotSet   = "not set"
	Replaced = "replaced"
)

// Entry is one change. Subject is what it changed: an account's username, or the page
// a webhook belongs to; empty when the action says it all.
type Entry struct {
	By      Actor
	Action  string
	Subject string
	Changes []Change
}

// maxValue is the longest value an entry keeps, in characters.
const maxValue = 500

// Record writes e with q, which is bound to the change's own transaction.
func Record(ctx context.Context, q *db.Queries, e Entry) error {
	changes := make([]Change, 0, len(e.Changes))
	for _, c := range e.Changes {
		changes = append(changes, Change{Field: c.Field, Before: cut(c.Before), After: cut(c.After)})
	}
	encoded, err := json.Marshal(changes)
	if err != nil {
		return err
	}
	byToken := int64(0)
	if e.By.ByToken {
		byToken = 1
	}
	return q.AddHistory(ctx, db.AddHistoryParams{
		ByName: e.By.Name, ByToken: byToken, Action: e.Action, Subject: e.Subject, Changes: string(encoded),
	})
}

// Changes is what a stored entry changed. One that can't be read has none.
func Changes(stored string) []Change {
	var out []Change
	if err := json.Unmarshal([]byte(stored), &out); err != nil || out == nil {
		return []Change{}
	}
	return out
}

// Secret is the change to a secret's field from before to after, and whether there is
// one, without either value.
func Secret(field, before, after string) (Change, bool) {
	c := Change{Field: field, Before: NotSet, After: NotSet}
	if before != "" {
		c.Before = Set
	}
	if after != "" {
		c.After = Set
		if before != "" {
			c.After = Replaced
		}
	}
	return c, before != after
}

// Diff is the fields whose values differ between two flat structs of one type, by their
// JSON names, in the order of the names.
func Diff(before, after any) []Change {
	b, a := fields(before), fields(after)
	names := make([]string, 0, len(a))
	for name := range a {
		names = append(names, name)
	}
	for name := range b {
		if _, ok := a[name]; !ok {
			names = append(names, name)
		}
	}
	slices.Sort(names)
	var out []Change
	for _, name := range names {
		if !reflect.DeepEqual(b[name], a[name]) {
			out = append(out, Change{Field: name, Before: text(b[name]), After: text(a[name])})
		}
	}
	return out
}

func fields(v any) map[string]any {
	data, err := json.Marshal(v)
	if err != nil {
		return nil
	}
	var m map[string]any
	_ = json.Unmarshal(data, &m)
	return m
}

// text is a JSON value as people read it.
func text(v any) string {
	switch v := v.(type) {
	case nil:
		return ""
	case string:
		return v
	case bool:
		if v {
			return "yes"
		}
		return "no"
	case float64:
		return strconv.FormatFloat(v, 'f', -1, 64)
	case []any:
		parts := make([]string, len(v))
		for i, item := range v {
			parts[i] = text(item)
		}
		return strings.Join(parts, ", ")
	}
	data, _ := json.Marshal(v)
	return string(data)
}

func cut(s string) string {
	if r := []rune(s); len(r) > maxValue {
		return string(r[:maxValue-3]) + "..."
	}
	return s
}
