package gillottery

import "testing"

func TestNormalizeModeFallsBackToTickets(t *testing.T) {
	for in, want := range map[string]string{"single": ModeSingle, "ticket": ModeTicket, "": ModeTicket, "bogus": ModeTicket} {
		if got := NormalizeMode(in); got != want {
			t.Errorf("NormalizeMode(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestATicketLotteryCountsPaidTicketsOnly(t *testing.T) {
	l := Lottery{Mode: ModeTicket, TicketPrice: 10_000}
	e := Entry{Tickets: 5, PaidTickets: 2}
	if got := l.Chances(e); got != 2 {
		t.Errorf("Chances = %d, want 2", got)
	}
	if got := l.PaidGil(e); got != 20_000 {
		t.Errorf("PaidGil = %d, want 20000", got)
	}
	if got := l.Due(e); got != 30_000 {
		t.Errorf("Due = %d, want 30000", got)
	}
	if got := l.PaymentState(e); got != Partial {
		t.Errorf("PaymentState = %q, want partial", got)
	}
	// A stored count past what is held is clamped, not believed.
	if got := l.Chances(Entry{Tickets: 1, PaidTickets: 9}); got != 1 {
		t.Errorf("Chances over-paid = %d, want 1", got)
	}
}

func TestASingleEntryCountsOnceItPaysTheMinimum(t *testing.T) {
	l := Lottery{Mode: ModeSingle, MinGil: 50_000}
	cases := []struct {
		e       Entry
		chances int64
		state   string
	}{
		{Entry{Gil: 100_000}, 0, Unpaid},
		{Entry{Gil: 100_000, PaidGil: 40_000}, 0, Partial},
		{Entry{Gil: 100_000, PaidGil: 50_000}, 1, Partial},
		{Entry{Gil: 100_000, PaidGil: 100_000}, 1, Paid},
	}
	for _, c := range cases {
		if got := l.Chances(c.e); got != c.chances {
			t.Errorf("Chances(%+v) = %d, want %d", c.e, got, c.chances)
		}
		if got := l.PaymentState(c.e); got != c.state {
			t.Errorf("PaymentState(%+v) = %q, want %q", c.e, got, c.state)
		}
	}
	// No minimum still needs a gil paid.
	free := Lottery{Mode: ModeSingle}
	if free.Chances(Entry{Gil: 10}) != 0 || free.Chances(Entry{Gil: 10, PaidGil: 1}) != 1 {
		t.Error("a single entry with no minimum should count once it pays anything")
	}
}

func TestTallyAndPot(t *testing.T) {
	l := Lottery{Mode: ModeTicket, TicketPrice: 1_000, SeedGil: 50_000}
	tally := l.Tally([]Entry{{Tickets: 3, PaidTickets: 3}, {Tickets: 2}, {Tickets: 4, PaidTickets: 1}})
	if tally != (Tally{Entries: 3, Chances: 4, Paid: 4_000}) {
		t.Errorf("Tally = %+v", tally)
	}
	if got := l.Pot(tally.Paid); got != 54_000 {
		t.Errorf("Pot = %d, want 54000", got)
	}
}

func TestSplitRoundsTheWinnerDown(t *testing.T) {
	cases := []struct{ pot, pct, prize, house int64 }{
		{3_000_000, 60, 1_800_000, 1_200_000},
		{101, 50, 50, 51},
		{999, 33, 329, 670},
		{0, 70, 0, 0},
		{1_000, 100, 1_000, 0},
		{1_000, 0, 0, 1_000},
		// Large enough that pot*percent would overflow if multiplied first.
		{9_000_000_000_000_000_000 / 100 * 99, 99, 8_820_900_000_000_000_000, 89_100_000_000_000_000},
	}
	for _, c := range cases {
		prize, house := Split(c.pot, c.pct)
		if prize != c.prize || house != c.house {
			t.Errorf("Split(%d, %d) = %d, %d; want %d, %d", c.pot, c.pct, prize, house, c.prize, c.house)
		}
	}
}

func TestCheckAddition(t *testing.T) {
	tickets := Lottery{Mode: ModeTicket, MaxTickets: 5}
	if got := tickets.CheckAddition(3, 2); got != OK {
		t.Errorf("3 + 2 of 5 = %q, want OK", got)
	}
	if got := tickets.CheckAddition(3, 3); got != OverCap {
		t.Errorf("3 + 3 of 5 = %q, want over", got)
	}
	if got := tickets.CheckAddition(0, 0); got != UnderMinimum {
		t.Errorf("adding 0 = %q, want under", got)
	}
	uncapped := Lottery{Mode: ModeTicket}
	if uncapped.CheckAddition(0, MaxTickets) != OK || uncapped.CheckAddition(1, MaxTickets) != OverCap {
		t.Error("an uncapped lottery should still hold MaxTickets")
	}
	// A request's huge count must not wrap past the test.
	if got := uncapped.CheckAddition(MaxTickets, 1<<62); got != OverCap {
		t.Errorf("huge addition = %q, want over", got)
	}

	single := Lottery{Mode: ModeSingle, MinGil: 50_000, MaxGil: 200_000}
	if got := single.CheckAddition(0, 40_000); got != UnderMinimum {
		t.Errorf("first entry under the minimum = %q, want under", got)
	}
	if got := single.CheckAddition(0, 50_000); got != OK {
		t.Errorf("first entry at the minimum = %q, want OK", got)
	}
	// A top-up may be any amount, up to the maximum in all.
	if got := single.CheckAddition(50_000, 10_000); got != OK {
		t.Errorf("small top-up = %q, want OK", got)
	}
	if got := single.CheckAddition(150_000, 60_000); got != OverCap {
		t.Errorf("top-up past the maximum = %q, want over", got)
	}
	if got := (Lottery{Mode: ModeSingle}).CheckAddition(0, MaxGil+1); got != OverCap {
		t.Errorf("no maximum still holds MaxGil: %q", got)
	}
}
