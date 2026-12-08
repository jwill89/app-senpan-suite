package forms

import "time"

// The statuses a form takes.
const (
	// StatusDraft is a form being built: its link opens it, but it takes no responses.
	StatusDraft = "draft"
	// StatusOpen takes responses inside its window until it is full.
	StatusOpen = "open"
	// StatusClosed takes none.
	StatusClosed = "closed"
)

// The reasons a form takes no responses, as Refusal answers them.
const (
	// RefusedDraft is a form staff haven't opened yet.
	RefusedDraft = "draft"
	// RefusedClosed is a form staff closed.
	RefusedClosed = "closed"
	// RefusedUpcoming is an open form whose window hasn't begun.
	RefusedUpcoming = "upcoming"
	// RefusedEnded is an open form whose window is over.
	RefusedEnded = "ended"
	// RefusedFull is an open form holding the most responses it takes.
	RefusedFull = "full"
)

// Refusal is why a form takes no response at now, or "" when it takes one. from and to
// are its window's ends in the stored form ("" for no limit), maxResponses the most
// responses it takes (0 for no limit) and responses how many it holds.
func Refusal(status, from, to string, maxResponses, responses int64, now time.Time) string {
	switch status {
	case StatusOpen:
	case StatusDraft:
		return RefusedDraft
	default:
		return RefusedClosed
	}
	if t, err := time.Parse(time.RFC3339, from); err == nil && now.Before(t) {
		return RefusedUpcoming
	}
	if t, err := time.Parse(time.RFC3339, to); err == nil && now.After(t) {
		return RefusedEnded
	}
	if maxResponses > 0 && responses >= maxResponses {
		return RefusedFull
	}
	return ""
}

// RefusalMessage says a refusal to the person filling the form in.
func RefusalMessage(reason string) string {
	switch reason {
	case RefusedDraft:
		return "This form isn't open yet."
	case RefusedUpcoming:
		return "This form isn't taking responses yet."
	case RefusedEnded:
		return "This form is no longer taking responses."
	case RefusedFull:
		return "This form has all the responses it can take."
	case "":
		return ""
	}
	return "This form is closed."
}
