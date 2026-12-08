// Package links holds what the secret links staff hand out share: a form's link
// (/f/<token>) and an MCDF folder's upload link (/u/<token>). The server opens a link
// by its token's hash, records a Grant in the browser's session and sends the browser
// on to the page, so the token leaves the address bar, the history and any Referer.
// The page's reads and writes then check the session for the grant.
package links

import (
	"context"
	"encoding/json"
	"slices"

	"github.com/alexedwards/scs/v2"
)

// The kinds of link.
const (
	// Form opens a form, for answering.
	Form = "form"
	// Upload opens an MCDF folder's upload page.
	Upload = "upload"
)

// tokenLength is the length of a link's token: 32 random bytes in base64url without
// padding, as auth.NewLinkToken makes.
const tokenLength = 43

// maxGrants is the most grants one session keeps; the oldest goes first.
const maxGrants = 50

// sessionKey is the session value the grants are kept under, as JSON.
const sessionKey = "link_grants"

// A Grant is what opening a link let this browser reach.
type Grant struct {
	Kind string `json:"k"`
	// ID is the form's or the upload link's id.
	ID int64 `json:"i"`
	// Generation is the form link's generation when it was opened: making a form a new
	// link ends what the old one granted. Upload links leave it 0, since revoking one
	// deletes it.
	Generation int64 `json:"g,omitempty"`
}

// WellFormed reports whether token could be a link's token, which the server checks
// before looking it up.
func WellFormed(token string) bool {
	if len(token) != tokenLength {
		return false
	}
	for _, c := range []byte(token) {
		switch {
		case c >= 'A' && c <= 'Z', c >= 'a' && c <= 'z', c >= '0' && c <= '9', c == '-', c == '_':
		default:
			return false
		}
	}
	return true
}

// Add records g in the session, replacing a grant of the same kind and id, and keeps
// the newest maxGrants.
func Add(ctx context.Context, sessions *scs.SessionManager, g Grant) {
	grants := slices.DeleteFunc(read(ctx, sessions), func(held Grant) bool {
		return held.Kind == g.Kind && held.ID == g.ID
	})
	grants = append(grants, g)
	if len(grants) > maxGrants {
		grants = grants[len(grants)-maxGrants:]
	}
	b, err := json.Marshal(grants)
	if err != nil {
		return // a slice of plain structs always marshals
	}
	sessions.Put(ctx, sessionKey, string(b))
}

// Holds reports whether the session holds g: the same kind and id, from a link of the
// same generation.
func Holds(ctx context.Context, sessions *scs.SessionManager, g Grant) bool {
	return slices.Contains(read(ctx, sessions), g)
}

// read is the session's grants, none when it has none or they can't be read.
func read(ctx context.Context, sessions *scs.SessionManager) []Grant {
	raw := sessions.GetString(ctx, sessionKey)
	if raw == "" {
		return nil
	}
	var grants []Grant
	if err := json.Unmarshal([]byte(raw), &grants); err != nil {
		return nil
	}
	return grants
}
