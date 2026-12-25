package audit_test

import (
	"reflect"
	"strings"
	"testing"

	"app-suite/internal/audit"
	"app-suite/internal/db"
	"app-suite/internal/store/storetest"
)

type account struct {
	Name        string   `json:"name"`
	IsAdmin     bool     `json:"isAdmin"`
	Permissions []string `json:"permissions"`
	Cost        int      `json:"cost"`
	Note        string   `json:"note,omitempty"`
}

func TestDiff(t *testing.T) {
	before := account{Name: "mai", Permissions: []string{"a"}, Cost: 5, Note: "old"}
	after := account{Name: "mai", IsAdmin: true, Permissions: []string{"a", "b"}, Cost: 1000000}
	want := []audit.Change{
		{Field: "cost", Before: "5", After: "1000000"},
		{Field: "isAdmin", Before: "no", After: "yes"},
		{Field: "note", Before: "old", After: ""},
		{Field: "permissions", Before: "a", After: "a, b"},
	}
	if got := audit.Diff(before, after); !reflect.DeepEqual(got, want) {
		t.Errorf("Diff = %v; want %v", got, want)
	}
	if got := audit.Diff(before, before); len(got) != 0 {
		t.Errorf("Diff of a value with itself = %v; want none", got)
	}
}

// A secret's change says that it changed, never what it is.
func TestSecret(t *testing.T) {
	for _, tt := range []struct {
		before, after string
		want          audit.Change
		changed       bool
	}{
		{"", "hush", audit.Change{Field: "key", Before: "not set", After: "set"}, true},
		{"hush", "", audit.Change{Field: "key", Before: "set", After: "not set"}, true},
		{"hush", "quiet", audit.Change{Field: "key", Before: "set", After: "replaced"}, true},
		{"", "", audit.Change{Field: "key", Before: "not set", After: "not set"}, false},
	} {
		got, changed := audit.Secret("key", tt.before, tt.after)
		if got != tt.want || changed != tt.changed {
			t.Errorf("Secret(%q, %q) = %v, %v; want %v, %v", tt.before, tt.after, got, changed, tt.want, tt.changed)
		}
	}
}

func TestRecord(t *testing.T) {
	st := storetest.Open(t)
	q := db.New(st.DB())
	long := strings.Repeat("é", 600)
	if err := audit.Record(t.Context(), q, audit.Entry{
		By: audit.Actor{Name: "mai", ByToken: true}, Action: audit.SettingsChanged,
		Changes: []audit.Change{{Field: "appTitle", Before: "Senpan", After: long}},
	}); err != nil {
		t.Fatal(err)
	}
	rows, err := q.ListHistory(t.Context(), db.ListHistoryParams{PageSize: 10})
	if err != nil || len(rows) != 1 {
		t.Fatalf("ListHistory = %v, %v; want one entry", rows, err)
	}
	if rows[0].ByName != "mai" || rows[0].ByToken != 1 || rows[0].Action != "settings-changed" {
		t.Errorf("entry = %+v", rows[0])
	}
	changes := audit.Changes(rows[0].Changes)
	if len(changes) != 1 || len([]rune(changes[0].After)) != 500 {
		t.Errorf("changes = %v; want one, its value cut to 500 characters", changes)
	}
	if got := audit.Changes("not json"); got == nil || len(got) != 0 {
		t.Errorf("Changes of a broken entry = %v; want none", got)
	}
}
