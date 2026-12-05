package server_test

import (
	"fmt"
	"net/http"
	"testing"
	"time"
)

// -- Gil lotteries ---------------------------------------------------------------

func gilLotteryPath(id int, tail string) string {
	return fmt.Sprintf("/api/v1/gil-lotteries/%d", id) + tail
}

// gilLotteryBody is a full ticket lottery as a save sends it; over replaces fields of it.
func gilLotteryBody(over map[string]any) map[string]any {
	body := map[string]any{
		"title": "Lantern Lottery", "description": "Win the pot.", "signupInstructions": "Trade the gil to Tara.",
		"payImage": "", "image": "", "entryMode": "ticket", "seedGil": 100000, "ticketPrice": 10000, "maxTickets": 5,
		"minGil": 0, "maxGil": 0, "winnerPercent": 60, "housePercent": 40,
	}
	for k, v := range over {
		body[k] = v
	}
	return body
}

// createGilLottery makes a lottery (201) and answers its id.
func (e *testEnv) createGilLottery(t *testing.T, over map[string]any) int {
	t.Helper()
	var made map[string]any
	decodeInto(t, e.postJSON(t, "/api/v1/gil-lotteries", gilLotteryBody(over)), http.StatusCreated, &made)
	return num(made["id"])
}

// gilLottery reads a lottery as staff.
func (e *testEnv) gilLottery(t *testing.T, id int) map[string]any {
	t.Helper()
	var l map[string]any
	decodeInto(t, e.get(t, gilLotteryPath(id, "")), http.StatusOK, &l)
	return l
}

// gilLotteryEntries reads a lottery's entries as staff, by character name.
func (e *testEnv) gilLotteryEntries(t *testing.T, id int) map[string]map[string]any {
	t.Helper()
	var list struct {
		Entries []map[string]any `json:"entries"`
	}
	decodeInto(t, e.get(t, gilLotteryPath(id, "/entries")), http.StatusOK, &list)
	out := make(map[string]map[string]any, len(list.Entries))
	for _, en := range list.Entries {
		out[en["characterName"].(string)] = en
	}
	return out
}

func gilEntryPath(id int, entry map[string]any, tail string) string {
	return gilLotteryPath(id, fmt.Sprintf("/entries/%d", num(entry["id"]))+tail)
}

// enterGilLottery signs a visitor up, as nobody, and answers the response.
func enterGilLottery(t *testing.T, e *testEnv, id int, body map[string]any) *http.Response {
	t.Helper()
	return reqAs(t, newClient(t, e), e, http.MethodPost, gilLotteryPath(id, "/enter"), body)
}

// Every staff operation needs the Gil Lottery page; the public ones need nothing.
func TestGilLotteryGuard(t *testing.T) {
	env := newTestEnv(t)
	env.loginAdmin(t)
	id := env.createGilLottery(t, nil)
	env.signOut(t)

	staff := []struct{ method, path string }{
		{http.MethodGet, "/api/v1/gil-lotteries"},
		{http.MethodPost, "/api/v1/gil-lotteries"},
		{http.MethodGet, gilLotteryPath(id, "")},
		{http.MethodPut, gilLotteryPath(id, "")},
		{http.MethodDelete, gilLotteryPath(id, "")},
		{http.MethodPost, gilLotteryPath(id, "/close")},
		{http.MethodPost, gilLotteryPath(id, "/reopen")},
		{http.MethodGet, gilLotteryPath(id, "/entries")},
		{http.MethodPost, gilLotteryPath(id, "/entries")},
		{http.MethodPost, gilLotteryPath(id, "/entries/1/settle")},
		{http.MethodPost, gilLotteryPath(id, "/entries/1/unsettle")},
		{http.MethodDelete, gilLotteryPath(id, "/entries/1")},
		{http.MethodPost, gilLotteryPath(id, "/pick-winner")},
		{http.MethodPost, gilLotteryPath(id, "/pick-another")},
		{http.MethodPost, gilLotteryPath(id, "/verify-winner")},
	}
	for _, c := range staff {
		if got := status(env.reqJSON(t, c.method, c.path, map[string]any{})); got != http.StatusUnauthorized {
			t.Errorf("%s %s signed out: %d, want 401", c.method, c.path, got)
		}
	}
	addAccount(t, env, "other", "correct horse battery", []string{"teahouse-raffles"})
	env.signIn(t, "other", "correct horse battery")
	for _, c := range staff {
		if got := status(env.reqJSON(t, c.method, c.path, map[string]any{})); got != http.StatusForbidden {
			t.Errorf("%s %s without the page: %d, want 403", c.method, c.path, got)
		}
	}

	addAccount(t, env, "lotto", "correct horse battery", []string{"festival-gil-lottery"})
	env.signIn(t, "lotto", "correct horse battery")
	decodeInto(t, env.get(t, "/api/v1/gil-lotteries"), http.StatusOK, nil)
	// The editor picks its festival and stall from the maps.
	decodeInto(t, env.get(t, "/api/v1/festival-maps"), http.StatusOK, nil)

	env.signOut(t)
	decodeInto(t, env.get(t, "/api/v1/gil-lotteries/public"), http.StatusOK, nil)
	decodeInto(t, env.get(t, gilLotteryPath(id, "/public")), http.StatusOK, nil)
}

// A ticket lottery: visitors sign up, entries merge per character up to the cap, only
// paid tickets reach the pot and the draw, and the winner stays private until confirmed.
func TestGilLotteryTickets(t *testing.T) {
	env := newTestEnv(t)
	env.loginAdmin(t)
	id := env.createGilLottery(t, nil)

	var entered map[string]any
	decodeInto(t, enterGilLottery(t, env, id, map[string]any{"characterName": "Tara Moon", "world": "Balmung", "tickets": 3}),
		http.StatusCreated, &entered)
	if got := entered["entry"].(map[string]any); num(got["tickets"]) != 3 || num(got["due"]) != 30000 ||
		got["paymentState"] != "unpaid" || entered["signupInstructions"] != "Trade the gil to Tara." {
		t.Errorf("a first sign-up answered %v", entered)
	}
	// The same character in another case joins the entry.
	decodeInto(t, enterGilLottery(t, env, id, map[string]any{"characterName": "tara moon", "world": "balmung", "tickets": 2}),
		http.StatusOK, nil)
	if got := status(enterGilLottery(t, env, id, map[string]any{"characterName": "Tara Moon", "world": "Balmung", "tickets": 1})); got != http.StatusConflict {
		t.Errorf("a sixth ticket of five: %d, want 409", got)
	}
	if got := status(enterGilLottery(t, env, id, map[string]any{"characterName": "Tara Moon", "world": "Balmung"})); got != http.StatusUnprocessableEntity {
		t.Errorf("no tickets: %d, want 422", got)
	}

	// Nothing is paid, so the pot is the seed and nobody can be drawn.
	if l := env.gilLottery(t, id); num(l["pot"]) != 100000 || num(l["entryCount"]) != 1 || num(l["chances"]) != 0 {
		t.Errorf("unpaid: %v", l)
	}
	if got := status(env.postJSON(t, gilLotteryPath(id, "/pick-winner"), map[string]any{})); got != http.StatusConflict {
		t.Errorf("a draw with nothing paid: %d, want 409", got)
	}

	tara := env.gilLotteryEntries(t, id)["Tara Moon"]
	var settled map[string]any
	decodeInto(t, env.postJSON(t, gilEntryPath(id, tara, "/settle"), map[string]any{"paid": 2}), http.StatusOK, &settled)
	if num(settled["paidTickets"]) != 2 || settled["paymentState"] != "partial" || num(settled["chances"]) != 2 {
		t.Errorf("a part payment: %v", settled)
	}
	// A stale count can't walk a payment back.
	decodeInto(t, env.postJSON(t, gilEntryPath(id, tara, "/settle"), map[string]any{"paid": 1}), http.StatusOK, &settled)
	if num(settled["paidTickets"]) != 2 {
		t.Errorf("a smaller payment moved it back to %v", settled["paidTickets"])
	}
	decodeInto(t, env.postJSON(t, gilEntryPath(id, tara, "/settle"), map[string]any{}), http.StatusOK, &settled)
	if settled["paymentState"] != "paid" || num(settled["paidAmount"]) != 50000 {
		t.Errorf("a full payment: %v", settled)
	}

	// Staff add a paid entry for someone at the booth.
	decodeInto(t, env.postJSON(t, gilLotteryPath(id, "/entries"),
		map[string]any{"characterName": "Ser Aymeric", "world": "Mateus", "tickets": 1, "paid": true}), http.StatusCreated, nil)
	l := env.gilLottery(t, id)
	if num(l["pot"]) != 160000 || num(l["prize"]) != 96000 || num(l["houseCut"]) != 64000 || num(l["chances"]) != 6 {
		t.Errorf("the pot after payments: %v", l)
	}

	var lookup map[string]any
	decodeInto(t, reqAs(t, newClient(t, env), env, http.MethodPost, gilLotteryPath(id, "/lookup"),
		map[string]any{"characterName": "TARA MOON", "world": "Balmung"}), http.StatusOK, &lookup)
	if e, _ := lookup["entry"].(map[string]any); e == nil || num(e["paidTickets"]) != 5 {
		t.Errorf("the visitor's own entry: %v", lookup)
	}
	decodeInto(t, reqAs(t, newClient(t, env), env, http.MethodPost, gilLotteryPath(id, "/lookup"),
		map[string]any{"characterName": "Tara", "world": "Balmung"}), http.StatusOK, &lookup)
	if lookup["entry"] != nil {
		t.Errorf("part of a name found %v; only the whole name matches", lookup)
	}

	// The pending winner is private.
	var winner map[string]any
	decodeInto(t, env.postJSON(t, gilLotteryPath(id, "/pick-winner"), map[string]any{}), http.StatusOK, &winner)
	if got := status(env.postJSON(t, gilLotteryPath(id, "/pick-winner"), map[string]any{})); got != http.StatusConflict {
		t.Errorf("a second pick: %d, want 409", got)
	}
	var pub map[string]any
	decodeInto(t, env.get(t, gilLotteryPath(id, "/public")), http.StatusOK, &pub)
	if pub["winner"] != nil || num(pub["pot"]) != 160000 || pub["running"] != true {
		t.Errorf("the public view with a pending winner: %v", pub)
	}
	// Another draw for a winner who isn't there names the one it replaces.
	if got := status(env.postJSON(t, gilLotteryPath(id, "/pick-another"), map[string]any{"replaces": 999})); got != http.StatusConflict {
		t.Errorf("replacing the wrong entry: %d, want 409", got)
	}
	var another map[string]any
	decodeInto(t, env.postJSON(t, gilLotteryPath(id, "/pick-another"), map[string]any{"replaces": num(winner["id"])}),
		http.StatusOK, &another)
	if another["id"] == winner["id"] {
		t.Errorf("pick another drew the same entry %v", another["id"])
	}
	decodeInto(t, env.postJSON(t, gilLotteryPath(id, "/verify-winner"), map[string]any{"winnerEntryId": num(another["id"])}),
		http.StatusOK, nil)
	decodeInto(t, env.get(t, gilLotteryPath(id, "/public")), http.StatusOK, &pub)
	if w, _ := pub["winner"].(map[string]any); w == nil || w["characterName"] != another["characterName"] || pub["status"] != "closed" {
		t.Errorf("the public view once confirmed: %v", pub)
	}

	// A closed lottery's pot is settled.
	if got := status(env.postJSON(t, gilLotteryPath(id, "/entries"),
		map[string]any{"characterName": "Late", "world": "Mateus", "tickets": 1})); got != http.StatusConflict {
		t.Errorf("an entry once closed: %d, want 409", got)
	}
	if got := status(env.postJSON(t, gilEntryPath(id, tara, "/unsettle"), map[string]any{})); got != http.StatusConflict {
		t.Errorf("clearing a payment once closed: %d, want 409", got)
	}
	if got := status(enterGilLottery(t, env, id, map[string]any{"characterName": "Late", "world": "Mateus", "tickets": 1})); got != http.StatusConflict {
		t.Errorf("a sign-up once closed: %d, want 409", got)
	}
}

// A single-entry lottery: one entry per person between the minimum and the maximum,
// topped up by a second sign-up, counting once it has paid the minimum.
func TestGilLotterySingleEntry(t *testing.T) {
	env := newTestEnv(t)
	env.loginAdmin(t)
	id := env.createGilLottery(t, map[string]any{
		"entryMode": "single", "ticketPrice": 0, "maxTickets": 0, "minGil": 50000, "maxGil": 200000, "seedGil": 0,
		"winnerPercent": 50, "housePercent": 50,
	})
	who := func(gil int) map[string]any {
		return map[string]any{"characterName": "Tara Moon", "world": "Balmung", "gil": gil}
	}
	if got := status(enterGilLottery(t, env, id, who(40000))); got != http.StatusUnprocessableEntity {
		t.Errorf("a first entry under the minimum: %d, want 422", got)
	}
	decodeInto(t, enterGilLottery(t, env, id, who(100000)), http.StatusCreated, nil)
	if got := status(enterGilLottery(t, env, id, who(150000))); got != http.StatusConflict {
		t.Errorf("a top-up past the maximum: %d, want 409", got)
	}
	// A top-up has no minimum of its own.
	decodeInto(t, enterGilLottery(t, env, id, who(10000)), http.StatusOK, nil)

	tara := env.gilLotteryEntries(t, id)["Tara Moon"]
	if num(tara["gil"]) != 110000 || num(tara["tickets"]) != 0 {
		t.Errorf("the merged entry: %v", tara)
	}
	var settled map[string]any
	decodeInto(t, env.postJSON(t, gilEntryPath(id, tara, "/settle"), map[string]any{"paid": 40000}), http.StatusOK, &settled)
	if num(settled["chances"]) != 0 {
		t.Errorf("under the minimum paid counts: %v", settled)
	}
	decodeInto(t, env.postJSON(t, gilEntryPath(id, tara, "/settle"), map[string]any{"paid": 60000}), http.StatusOK, &settled)
	if num(settled["chances"]) != 1 || settled["paymentState"] != "partial" || num(settled["due"]) != 50000 {
		t.Errorf("the minimum paid: %v", settled)
	}
	if l := env.gilLottery(t, id); num(l["pot"]) != 60000 || num(l["prize"]) != 30000 || num(l["chances"]) != 1 {
		t.Errorf("the pot: %v", l)
	}
	decodeInto(t, env.postJSON(t, gilEntryPath(id, tara, "/unsettle"), map[string]any{}), http.StatusOK, &settled)
	if num(settled["paidGil"]) != 0 {
		t.Errorf("a cleared payment: %v", settled)
	}
}

// A save checks what the schema can't, and an entry type or ticket price can't change
// under entries already paid for.
func TestGilLotterySaves(t *testing.T) {
	env := newTestEnv(t)
	env.loginAdmin(t)
	for name, over := range map[string]map[string]any{
		"shares that don't make 100":  {"winnerPercent": 60, "housePercent": 30},
		"a free ticket":               {"ticketPrice": 0},
		"a maximum under the minimum": {"entryMode": "single", "minGil": 100, "maxGil": 50},
		"an end before its start":     {"availableFrom": "2026-08-02T00:00:00Z", "availableTo": "2026-08-01T00:00:00Z"},
	} {
		if got := status(env.postJSON(t, "/api/v1/gil-lotteries", gilLotteryBody(over))); got != http.StatusUnprocessableEntity {
			t.Errorf("%s: %d, want 422", name, got)
		}
	}
	id := env.createGilLottery(t, nil)
	decodeInto(t, env.putJSON(t, gilLotteryPath(id, ""), gilLotteryBody(map[string]any{"ticketPrice": 20000})), http.StatusOK, nil)
	decodeInto(t, env.postJSON(t, gilLotteryPath(id, "/entries"),
		map[string]any{"characterName": "Tara", "world": "Balmung", "tickets": 1}), http.StatusCreated, nil)
	if got := status(env.putJSON(t, gilLotteryPath(id, ""), gilLotteryBody(map[string]any{"ticketPrice": 30000}))); got != http.StatusConflict {
		t.Errorf("a new price under entries: %d, want 409", got)
	}
	if got := status(env.putJSON(t, gilLotteryPath(id, ""), gilLotteryBody(map[string]any{
		"entryMode": "single", "minGil": 1, "ticketPrice": 20000,
	}))); got != http.StatusConflict {
		t.Errorf("a new entry type under entries: %d, want 409", got)
	}
	// The rest of it still saves.
	decodeInto(t, env.putJSON(t, gilLotteryPath(id, ""), gilLotteryBody(map[string]any{"ticketPrice": 20000, "seedGil": 5})),
		http.StatusOK, nil)
}

// A lottery's picture, a path from the image library, is in its staff and public answers
// alike, lists included, since its cards show it; a save replaces it.
func TestGilLotteryImage(t *testing.T) {
	env := newTestEnv(t)
	env.loginAdmin(t)
	id := env.createGilLottery(t, map[string]any{"image": " images/raffles/pot.png "})
	const want = "images/raffles/pot.png"
	if got := env.gilLottery(t, id)["image"]; got != want {
		t.Errorf("staff image = %v; want %q", got, want)
	}
	var list struct {
		Lotteries []map[string]any `json:"lotteries"`
	}
	decodeInto(t, env.get(t, "/api/v1/gil-lotteries"), http.StatusOK, &list)
	if len(list.Lotteries) != 1 || list.Lotteries[0]["image"] != want {
		t.Errorf("staff list = %v; want the lottery with its image", list.Lotteries)
	}
	env.signOut(t)
	decodeInto(t, env.get(t, "/api/v1/gil-lotteries/public"), http.StatusOK, &list)
	if len(list.Lotteries) != 1 || list.Lotteries[0]["image"] != want {
		t.Errorf("public list = %v; want the lottery with its image", list.Lotteries)
	}
	var public map[string]any
	decodeInto(t, env.get(t, gilLotteryPath(id, "/public")), http.StatusOK, &public)
	if public["image"] != want {
		t.Errorf("public image = %v; want %q", public["image"], want)
	}
	env.loginAdmin(t)
	decodeInto(t, env.putJSON(t, gilLotteryPath(id, ""), gilLotteryBody(nil)), http.StatusOK, nil)
	if got := env.gilLottery(t, id)["image"]; got != "" {
		t.Errorf("after a save without one, image = %v; want none", got)
	}
}

// Visitors enter only inside the window; staff may add an entry any time it is open.
func TestGilLotteryWindow(t *testing.T) {
	env := newTestEnv(t)
	env.loginAdmin(t)
	soon := time.Now().UTC().Add(time.Hour).Format(time.RFC3339)
	later := time.Now().UTC().Add(2 * time.Hour).Format(time.RFC3339)
	upcoming := env.createGilLottery(t, map[string]any{"availableFrom": soon, "availableTo": later})
	if got := status(reqAs(t, newClient(t, env), env, http.MethodGet, gilLotteryPath(upcoming, "/public"), nil)); got != http.StatusNotFound {
		t.Errorf("one not open yet: %d, want 404", got)
	}
	if got := status(enterGilLottery(t, env, upcoming, map[string]any{"characterName": "Tara", "world": "Balmung", "tickets": 1})); got != http.StatusNotFound {
		t.Errorf("a sign-up before the window: %d, want 404", got)
	}
	decodeInto(t, env.postJSON(t, gilLotteryPath(upcoming, "/entries"),
		map[string]any{"characterName": "Tara", "world": "Balmung", "tickets": 1}), http.StatusCreated, nil)

	ago := time.Now().UTC().Add(-2 * time.Hour).Format(time.RFC3339)
	past := time.Now().UTC().Add(-time.Hour).Format(time.RFC3339)
	ended := env.createGilLottery(t, map[string]any{"availableFrom": ago, "availableTo": past})
	if got := status(enterGilLottery(t, env, ended, map[string]any{"characterName": "Tara", "world": "Balmung", "tickets": 1})); got != http.StatusConflict {
		t.Errorf("a sign-up after the window: %d, want 409", got)
	}
	var list map[string]any
	decodeInto(t, reqAs(t, newClient(t, env), env, http.MethodGet, "/api/v1/gil-lotteries/public", nil), http.StatusOK, &list)
	if got := len(list["lotteries"].([]any)); got != 0 {
		t.Errorf("the public list holds %d lotteries outside their windows", got)
	}
}

// The pot reaches the lottery's page and its festival's dashboard as it moves, and
// the winner once confirmed; a festival's dashboard read carries the visitor's entry.
func TestGilLotteryLiveAndDashboard(t *testing.T) {
	env := newTestEnv(t)
	env.loginAdmin(t)
	mapID := env.createMap(t, "Obon Matsuri 2026")
	env.publishMap(t, mapID)
	occupantID := num(firstOccupant(stallsOf(env.mapDetail(t, mapID))[0])["id"])
	id := env.createGilLottery(t, map[string]any{"festivalMapId": mapID, "occupantId": occupantID})

	page := openStream(t, env, newClient(t, env), gilLotteryPath(id, "/events"), "")
	dash := openStream(t, env, newClient(t, env), fmt.Sprintf("/api/v1/festivals/%d/events", mapID), "")

	decodeInto(t, env.postJSON(t, gilLotteryPath(id, "/entries"),
		map[string]any{"characterName": "Tara Moon", "world": "Balmung", "tickets": 2, "paid": true}), http.StatusCreated, nil)
	for name, s := range map[string]*stream{"page": page, "dashboard": dash} {
		e := s.expect("gil_lottery", 3*time.Second)
		l, _ := e.Payload["lottery"].(map[string]any)
		if l == nil || num(l["pot"]) != 120000 || num(l["prize"]) != 72000 || l["winner"] != nil {
			t.Errorf("%s heard %v", name, e.Payload)
		}
	}

	d := env.dashboard(t, mapID, map[string]any{"characterName": "Tara Moon", "world": "Balmung"})
	lotteries := d["gilLotteries"].([]any)
	if len(lotteries) != 1 {
		t.Fatalf("the dashboard lists %d lotteries", len(lotteries))
	}
	fl := lotteries[0].(map[string]any)
	if e, _ := fl["entry"].(map[string]any); e == nil || num(e["paidTickets"]) != 2 {
		t.Errorf("the visitor's entry on the dashboard: %v", fl)
	}

	// The stall panel on the public map links to it while it runs.
	var pubMap map[string]any
	decodeInto(t, env.get(t, fmt.Sprintf("/api/v1/festival-maps/public/%d", mapID)), http.StatusOK, &pubMap)
	po := firstOccupant(stallsOf(pubMap)[0])
	if gl, _ := po["gilLottery"].(map[string]any); gl == nil || num(gl["id"]) != id {
		t.Errorf("the stall's lottery: %v", po["gilLottery"])
	}

	var winner map[string]any
	decodeInto(t, env.postJSON(t, gilLotteryPath(id, "/pick-winner"), map[string]any{}), http.StatusOK, &winner)
	// A pending pick tells no public page.
	page.expectNone("gil_lottery", 300*time.Millisecond)
	decodeInto(t, env.postJSON(t, gilLotteryPath(id, "/verify-winner"), map[string]any{"winnerEntryId": num(winner["id"])}),
		http.StatusOK, nil)
	e := page.expect("gil_lottery", 3*time.Second)
	if l, _ := e.Payload["lottery"].(map[string]any); l == nil || l["winner"] == nil || l["status"] != "closed" {
		t.Errorf("confirming told %v", e.Payload)
	}
	dash.expect("gil_lottery", 3*time.Second)

	d = env.dashboard(t, mapID, map[string]any{"characterName": "tara moon", "world": "balmung"})
	if fl := d["gilLotteries"].([]any)[0].(map[string]any); fl["isWinner"] != true {
		t.Errorf("the winner's dashboard: %v", fl)
	}

	resp := env.del(t, gilLotteryPath(id, ""))
	resp.Body.Close()
	if e := page.expect("gil_lottery", 3*time.Second); e.Payload["lottery"] != nil {
		t.Errorf("a delete told %v; want no lottery", e.Payload)
	}

	if got := status(streamAnswer(t, env, newClient(t, env), gilLotteryPath(id, "/events"), "")); got != http.StatusNotFound {
		t.Errorf("a deleted lottery's stream: %d, want 404", got)
	}
}
