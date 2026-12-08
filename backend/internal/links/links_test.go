package links

import (
	"context"
	"strings"
	"testing"

	"github.com/alexedwards/scs/v2"

	"app-suite/internal/auth"
)

func session(t *testing.T) (context.Context, *scs.SessionManager) {
	t.Helper()
	sessions := scs.New()
	ctx, err := sessions.Load(t.Context(), "")
	if err != nil {
		t.Fatal(err)
	}
	return ctx, sessions
}

func TestATokenIsWellFormedAsALinkTokenIsMade(t *testing.T) {
	token, _, err := auth.NewLinkToken()
	if err != nil {
		t.Fatal(err)
	}
	if !WellFormed(token) {
		t.Fatalf("a made token is refused: %q", token)
	}
	for _, bad := range []string{
		"",
		token[:42],
		token + "A",
		strings.Repeat("A", 42) + "=",
		strings.Repeat("A", 42) + "/",
		strings.Repeat("A", 42) + ".",
	} {
		if WellFormed(bad) {
			t.Errorf("WellFormed(%q)", bad)
		}
	}
}

func TestAGrantHoldsForItsKindIdAndGeneration(t *testing.T) {
	ctx, sessions := session(t)
	form := Grant{Kind: Form, ID: 7, Generation: 2}
	if Holds(ctx, sessions, form) {
		t.Fatal("an empty session holds a grant")
	}
	Add(ctx, sessions, form)
	Add(ctx, sessions, Grant{Kind: Upload, ID: 3})
	if !Holds(ctx, sessions, form) || !Holds(ctx, sessions, Grant{Kind: Upload, ID: 3}) {
		t.Fatal("a grant added isn't held")
	}
	for _, other := range []Grant{
		{Kind: Form, ID: 7, Generation: 1}, // a link the form has replaced
		{Kind: Form, ID: 8, Generation: 2},
		{Kind: Upload, ID: 7, Generation: 2},
	} {
		if Holds(ctx, sessions, other) {
			t.Errorf("holds %+v", other)
		}
	}

	// The form's new link replaces what its old one granted.
	Add(ctx, sessions, Grant{Kind: Form, ID: 7, Generation: 3})
	if Holds(ctx, sessions, form) || !Holds(ctx, sessions, Grant{Kind: Form, ID: 7, Generation: 3}) {
		t.Fatal("a new link's grant didn't replace the old one")
	}
	if got := len(read(ctx, sessions)); got != 2 {
		t.Fatalf("%d grants kept, want 2", got)
	}
}

func TestASessionKeepsTheNewestFiftyGrants(t *testing.T) {
	ctx, sessions := session(t)
	for id := int64(1); id <= maxGrants+5; id++ {
		Add(ctx, sessions, Grant{Kind: Upload, ID: id})
	}
	if got := len(read(ctx, sessions)); got != maxGrants {
		t.Fatalf("%d grants kept, want %d", got, maxGrants)
	}
	if Holds(ctx, sessions, Grant{Kind: Upload, ID: 5}) || !Holds(ctx, sessions, Grant{Kind: Upload, ID: 6}) {
		t.Fatal("the oldest grants weren't the ones dropped")
	}
}

func TestUnreadableGrantsHoldNothing(t *testing.T) {
	ctx, sessions := session(t)
	sessions.Put(ctx, sessionKey, "not json")
	if Holds(ctx, sessions, Grant{Kind: Form, ID: 1}) {
		t.Fatal("garbled grants hold a grant")
	}
	Add(ctx, sessions, Grant{Kind: Form, ID: 1})
	if !Holds(ctx, sessions, Grant{Kind: Form, ID: 1}) {
		t.Fatal("a grant added over garbled ones isn't held")
	}
}
