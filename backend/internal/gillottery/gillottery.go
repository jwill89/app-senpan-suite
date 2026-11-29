// Package gillottery holds the rules of a gil lottery that need no database, clock or
// network of their own: what an entry has paid and still owes, how many chances it
// has in the draw, what the pot holds and how it splits between the winner and the
// house, and what a new entry may add. Amounts are whole gil.
package gillottery

// The entry modes.
const (
	// ModeTicket sells tickets at a set price, one chance each, up to a cap per person.
	// It is the default.
	ModeTicket = "ticket"
	// ModeSingle takes one entry per person, of any gil between the lottery's minimum
	// and maximum. Every entry is one chance, whatever it paid.
	ModeSingle = "single"
)

// The statuses a lottery holds.
const (
	StatusOpen   = "open"
	StatusClosed = "closed"
)

// The payment states.
const (
	Unpaid  = "unpaid"
	Partial = "partial"
	Paid    = "paid"
)

const (
	// MaxGil is the most gil a character can hold, and so the most any one amount (a
	// seed, a price, a contribution) may be.
	MaxGil = 999_999_999
	// MaxTickets is the most tickets one person may hold: the ceiling under a
	// lottery's own cap, and what a cap of 0 means.
	MaxTickets = 10_000
)

// NormalizeMode maps a stored or received mode onto a known one, falling back to
// ModeTicket.
func NormalizeMode(mode string) string {
	if mode == ModeSingle {
		return ModeSingle
	}
	return ModeTicket
}

// Lottery is what the rules read of a lottery.
type Lottery struct {
	// Mode is the entry mode; any value is normalized.
	Mode string
	// SeedGil is what the venue starts the pot with.
	SeedGil int64
	// TicketPrice is the price of a ticket in ModeTicket.
	TicketPrice int64
	// MaxTickets is the most tickets one person may hold in ModeTicket; 0 is no cap
	// of the lottery's own (MaxTickets still holds).
	MaxTickets int64
	// MinGil and MaxGil bound one person's entry in ModeSingle; a MaxGil of 0 is no
	// maximum of the lottery's own (MaxGil still holds).
	MinGil, MaxGil int64
	// WinnerPercent is the winner's share of the pot; the house keeps the rest.
	WinnerPercent int64
}

// Entry is what a person has entered and paid. A ticket lottery's entry counts in
// Tickets, a single-entry lottery's in Gil.
type Entry struct {
	Tickets, PaidTickets int64
	Gil, PaidGil         int64
}

func (l Lottery) single() bool { return NormalizeMode(l.Mode) == ModeSingle }

// TicketCap is the most tickets one person may hold.
func (l Lottery) TicketCap() int64 {
	if l.MaxTickets <= 0 {
		return MaxTickets
	}
	return min(l.MaxTickets, MaxTickets)
}

// GilCap is the most gil one person's entry may come to.
func (l Lottery) GilCap() int64 {
	if l.MaxGil <= 0 {
		return MaxGil
	}
	return min(l.MaxGil, MaxGil)
}

// Threshold is the gil a single-entry lottery's entry must have paid to count in the
// draw: its minimum, and at least 1.
func (l Lottery) Threshold() int64 { return max(l.MinGil, 1) }

// paid is how far e is paid, in its own unit, clamped to what it holds.
func (l Lottery) paid(e Entry) (paid, held int64) {
	if l.single() {
		return max(min(e.PaidGil, e.Gil), 0), max(e.Gil, 0)
	}
	return max(min(e.PaidTickets, e.Tickets), 0), max(e.Tickets, 0)
}

// Chances is how many chances e has in the draw: one per paid ticket, or one for a
// single-entry lottery's entry once it has paid the threshold. Only what is paid
// counts, so an entry signed up for and not yet paid for can't win.
func (l Lottery) Chances(e Entry) int64 {
	paid, _ := l.paid(e)
	if l.single() {
		if paid >= l.Threshold() {
			return 1
		}
		return 0
	}
	return paid
}

// PaidGil is the gil e has handed over.
func (l Lottery) PaidGil(e Entry) int64 {
	paid, _ := l.paid(e)
	if l.single() {
		return paid
	}
	return paid * l.TicketPrice
}

// Due is the gil e still owes.
func (l Lottery) Due(e Entry) int64 {
	paid, held := l.paid(e)
	if l.single() {
		return held - paid
	}
	return (held - paid) * l.TicketPrice
}

// PaymentState is how far e is paid: Unpaid, Partial (some of it, more entered
// since) or Paid.
func (l Lottery) PaymentState(e Entry) string {
	paid, held := l.paid(e)
	switch {
	case paid <= 0:
		return Unpaid
	case paid < held:
		return Partial
	default:
		return Paid
	}
}

// Tally is what a lottery's entries add up to.
type Tally struct {
	// Entries is how many people have entered, paid or not.
	Entries int64
	// Chances is the chances in the draw: paid tickets, or entries that count.
	Chances int64
	// Paid is the gil the entries have handed over.
	Paid int64
}

// Tally adds up entries.
func (l Lottery) Tally(entries []Entry) Tally {
	var t Tally
	for _, e := range entries {
		t.Entries++
		t.Chances += l.Chances(e)
		t.Paid += l.PaidGil(e)
	}
	return t
}

// Pot is the seed and the gil paid in.
func (l Lottery) Pot(paid int64) int64 { return max(l.SeedGil, 0) + max(paid, 0) }

// Split is the winner's prize and the house's share of pot: the winner's percentage,
// rounded down to whole gil, and the rest to the house.
func Split(pot, winnerPercent int64) (prize, house int64) {
	pot = max(pot, 0)
	winnerPercent = min(max(winnerPercent, 0), 100)
	prize = pot / 100 * winnerPercent
	prize += pot % 100 * winnerPercent / 100
	return prize, pot - prize
}

// Split is the winner's prize and the house's share of pot.
func (l Lottery) Split(pot int64) (prize, house int64) { return Split(pot, l.WinnerPercent) }

// The reasons an addition is refused.
const (
	// OK is an addition that fits.
	OK = ""
	// OverCap is more tickets, or more gil, than one person may hold.
	OverCap = "over"
	// UnderMinimum is a single-entry lottery's first entry below its minimum.
	UnderMinimum = "under"
)

// CheckAddition says whether adding add (tickets, or gil in a single-entry lottery)
// to an entry that holds held fits. It is tested by subtraction, never by summing
// first: add comes from a request, and summing a huge one with what is held could
// wrap.
func (l Lottery) CheckAddition(held, add int64) string {
	if add < 1 {
		return UnderMinimum
	}
	limit := l.TicketCap()
	if l.single() {
		limit = l.GilCap()
		if held <= 0 && add < l.MinGil {
			return UnderMinimum
		}
	}
	if add > limit-max(held, 0) {
		return OverCap
	}
	return OK
}
