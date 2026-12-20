package main

import (
	"context"
	"fmt"
	"math/rand/v2"
	"net/http"
	"strings"
	"time"
)

// staffName is the staff account that runs the festival and nothing else.
const staffName = "mika"

// noWebhook has a Discord webhook's shape and names none: what a page refuses to do without
// one can be tried, and a post reaches nobody.
const noWebhook = "https://discord.com/api/webhooks/100000000000000002/made-up"

// result is where to look first.
type result struct {
	festival string // the festival's name in its page's address
	form     string // the open form's link, as a path
}

// seeder fills a server as its staff and visitors would, through the API. err is the first
// request that was refused, after which nothing more is sent.
type seeder struct {
	ctx      context.Context
	handler  http.Handler
	now      time.Time
	rng      *rand.Rand
	staff    *browser
	browsers int
	err      error

	festival  int            // the open festival's id
	occupants map[string]int // its stalls' ids by name
}

func newSeeder(ctx context.Context, handler http.Handler, now time.Time) *seeder {
	// A fixed seed, so every run makes the same boards and pictures.
	s := &seeder{ctx: ctx, handler: handler, now: now.UTC().Truncate(time.Minute), rng: rand.New(rand.NewPCG(7, 23))} //nolint:gosec // made-up data
	s.staff = s.browser()
	return s
}

// at is the time the given hours from now, as the API takes it.
func (s *seeder) at(hours int) string {
	return s.now.Add(time.Duration(hours) * time.Hour).Format(time.RFC3339)
}

// players are the characters who visit, each with a world.
var players = [][2]string{
	{"Aria Ashwood", "Siren"}, {"Bram Birch", "Siren"}, {"Coral Reed", "Gilgamesh"}, {"Dane Holloway", "Faerie"},
	{"Elsie Marsh", "Siren"}, {"Finn Larkspur", "Cactuar"}, {"Greta Sorrel", "Gilgamesh"}, {"Hollis Vane", "Faerie"},
	{"Ivy Thornhill", "Siren"}, {"Jory Fenn", "Cactuar"}, {"Kestrel Moss", "Faerie"}, {"Linden Hart", "Gilgamesh"},
}

func (s *seeder) run(password string) result {
	s.staff.post("/auth/login", obj{"username": adminName, "password": password})
	s.accounts(password)
	s.settings()
	s.themes()
	s.pictures()
	s.bingo()
	s.teahouse()
	s.bookClubs()
	var out result
	out.festival = s.openFestival()
	s.stampRally()
	s.ema()
	s.gpose()
	s.raffles()
	s.gilLotteries()
	out.form = s.forms()
	s.carrd()
	return out
}

// accounts are a member of staff with the festival's permissions, and someone waiting to be
// let in.
func (s *seeder) accounts(password string) {
	for _, name := range []string{staffName, "newcomer"} {
		s.browser().post("/auth/register", obj{"username": name, "password": password})
	}
	for _, u := range list(s.staff.send(http.MethodGet, "/users", nil), "users") {
		if text(u, "username") == staffName {
			s.staff.send(http.MethodPatch, fmt.Sprintf("/users/%d", id(u)), obj{"isActive": true, "permissions": []string{
				"festival-map", "festival-garapon", "festival-stamp-rally", "festival-ema", "festival-gpose", "festival-gil-lottery", "teahouse-raffles",
			}})
		}
	}
}

func (s *seeder) settings() {
	current := s.staff.send(http.MethodGet, "/settings", nil)
	delete(current, "uploadedFonts")
	delete(current, "$schema")
	current["customCardCost"] = 50_000
	s.staff.send(http.MethodPut, "/settings", current)
}

func (s *seeder) themes() {
	for _, t := range []struct {
		name   string
		public bool
		tokens map[string]string
	}{
		{"Lantern Night", true, map[string]string{"accent": "#e0a458", "accent-hover": "#f0b86c", "highlight": "#ffd27f"}},
		{"Moss Garden", true, map[string]string{"accent": "#7fb685", "accent-hover": "#95c99a", "highlight": "#c8e6c9"}},
		{"Draft Rose", false, map[string]string{"accent": "#d98ba1", "highlight": "#f6c6d2"}},
	} {
		s.staff.post("/styles", obj{"name": t.name, "isPublic": t.public, "tokens": t.tokens, "boardFlourish": "", "numberFlourish": ""})
	}
}

// pictures fills the image library. The categories a new library lacks are made first.
func (s *seeder) pictures() {
	for _, c := range [][2]string{{"festival_maps", "Festival Maps"}, {"ema", "Ema"}, {"gpose", "Gpose"}, {"tea_rooms", "Tea Rooms"}, {"gil_lotteries", "Gil Lotteries"}} {
		s.staff.post("/image-categories", obj{"dir": c[0], "name": c[1]})
	}
	s.images("festival_maps", map[string][]byte{"lantern-garden.png": plan(1200, 800)})
	s.images("ema", map[string][]byte{"plaque.png": scene(800, 600, 0.09)})
	s.images("gpose", map[string][]byte{"dusk.png": scene(960, 540, 0.75), "noon.png": scene(960, 540, 0.12)})
	s.images("tea_rooms", map[string][]byte{"willow.png": scene(800, 500, 0.35), "ember.png": scene(800, 500, 0.03)})
	s.images("gil_lotteries", map[string][]byte{"pot.png": scene(800, 500, 0.14)})
	s.images("raffles", map[string][]byte{"basket.png": scene(800, 500, 0.9), "kite.png": scene(800, 500, 0.55)})
	s.images("garapons", map[string][]byte{"grand-prize.png": badge(400, 0.13)})
	s.images("announcements_main", map[string][]byte{"evening.png": scene(1200, 500, 0.68)})
	s.images("announcements_thumb", map[string][]byte{"lantern.png": badge(200, 0.08)})
	s.images("affiliate_logos", map[string][]byte{"harbor.png": badge(300, 0.58), "orchard.png": badge(300, 0.3)})
	s.images("affiliate_images", map[string][]byte{"harbor.png": scene(1200, 675, 0.58), "orchard.png": scene(1200, 675, 0.3)})
	s.images("stamp_cards", map[string][]byte{"card.png": scene(1000, 700, 0.1), "redeemed.png": scene(1000, 700, 0.33)})
	s.images("stamp_stamps", map[string][]byte{"tea.png": badge(200, 0.3), "ring.png": badge(200, 0.6), "wish.png": badge(200, 0.95), "empty.png": badge(200, 0.1)})
	s.images("stamp_prizes", map[string][]byte{"fan.png": badge(240, 0.8)})
}

func (s *seeder) images(dir string, named map[string][]byte) {
	for name, data := range named {
		s.staff.upload("/image-categories/"+dir+"/images", nil, file{"files", name, "image/png", data})
	}
}

// grid is a pattern's squares from its five rows, # for a square it needs.
func grid(rows string) [][]bool {
	out := make([][]bool, 0, 5)
	for row := range strings.FieldsSeq(rows) {
		squares := make([]bool, 0, 5)
		for _, c := range row {
			squares = append(squares, c == '#')
		}
		out = append(out, squares)
	}
	return out
}

// bingo is a game that has been won, one under way, and the cards they're played with.
func (s *seeder) bingo() {
	category := id(s.staff.post("/pattern-categories", obj{"name": "Shapes"}))
	var patterns []int
	for _, p := range [][2]string{
		{"Four Corners", "#...# ..... ..... ..... #...#"}, {"Middle Row", "..... ..... ##### ..... ....."},
		{"Cross", "..#.. ..#.. ##### ..#.. ..#.."}, {"Full House", "##### ##### ##### ##### #####"},
	} {
		patterns = append(patterns, id(s.staff.post("/patterns", obj{"categoryId": category, "name": p[0], "patternData": grid(p[1])})))
	}
	s.staff.post("/presets", obj{"name": "Quick Round", "patternIds": patterns[:2], "gameDetails": "**Two ways to win.** Call out when you have it.", "auto": false, "autoInterval": 20})
	s.staff.post("/presets", obj{"name": "Grand Finale", "patternIds": patterns[3:], "gameDetails": "The whole board.", "auto": true, "autoInterval": 15})

	cards := list(s.staff.post("/cards/generate", obj{"count": 30}), "cards")
	for i, c := range cards {
		if i < len(players) {
			s.staff.send(http.MethodPatch, "/cards/"+text(c, "id"), obj{"playerName": players[i][0], "details": players[i][1]})
		}
	}
	if len(cards) > 0 {
		s.staff.post("/cards/"+text(cards[0], "id")+"/protect", obj{"protected": true})
	}
	for i, name := range []string{"LUCKY7", "MOON22"} {
		s.browser().post("/cards/request", obj{"cardId": name, "characterName": players[i][0], "world": players[i][1], "boardData": s.board()})
	}

	s.staff.post("/game/start", obj{"patternIds": patterns[:2]})
	for range 75 {
		drawn := s.staff.post("/game/draw", obj{"delay": 0})
		if winners, _ := drawn["winners"].([]any); len(winners) > 0 {
			game, _ := drawn["game"].(obj)
			s.staff.post("/game/end", obj{"gameId": id(game), "validWinnerIds": winners})
			break
		}
		if s.err != nil {
			return
		}
	}
	s.staff.post("/game/start", obj{"patternIds": patterns[3:]})
	for range 14 {
		s.staff.post("/game/draw", obj{"delay": 0})
	}
}

// board is a card's numbers: five rows, each column from its own fifteen, the middle free.
func (s *seeder) board() [][]int {
	rows := make([][]int, 5)
	for i := range rows {
		rows[i] = make([]int, 5)
	}
	for column := range 5 {
		for row, n := range s.rng.Perm(15)[:5] {
			rows[row][column] = column*15 + n + 1
		}
	}
	rows[2][2] = 0
	return rows
}

// teahouse is the venue's own pages: announcements, affiliates and tea rooms.
func (s *seeder) teahouse() {
	news := id(s.staff.post("/announcement-types", obj{"name": "News", "webhookUrl": ""}))
	events := id(s.staff.post("/announcement-types", obj{"name": "Events", "webhookUrl": noWebhook}))
	s.staff.post("/announcement-roles", obj{"name": "Event Pings", "roleId": "100000000000000001"})
	day := s.now.AddDate(0, 0, 3).Format(time.DateOnly)
	for _, a := range []obj{
		{"typeId": events, "title": "Bingo Night", "details": "Doors open at eight. **Bring a friend.**", "image": "/images/announcements_main/evening.png",
			"thumbnail": "/images/announcements_thumb/lantern.png", "color": "#e0a458", "location": "The main hall", "timezone": "America/Chicago",
			"startLocal": day + "T20:00", "endLocal": day + "T22:00", "dynamicDates": true, "scheduleKind": "weekly", "scheduleMinutes": 1080, "scheduleWeekdays": "5",
			"buttons": []obj{{"emoji": "", "label": "Rules", "url": "https://example.com/rules"}}},
		{"typeId": news, "title": "New on the Menu", "details": "Barley tea and honey cakes, all month."},
		{"typeId": news, "title": "Staff Wanted", "details": "Hosts and performers, any evening.", "timezone": "America/Chicago", "scheduleKind": "once", "onceLocal": day + "T12:00"},
	} {
		body := obj{
			"image": "", "thumbnail": "", "color": "", "location": "", "startLocal": "", "endLocal": "", "startFormat": "", "endFormat": "",
			"dynamicDates": false, "scheduleKind": "", "timezone": "", "onceLocal": "", "scheduleMinutes": 0, "scheduleWeekdays": "",
			"scheduleWeekOfMonth": 0, "buttons": []obj{}, "mention": "",
		}
		for k, v := range a {
			body[k] = v
		}
		s.staff.post("/announcements", body)
	}

	for _, a := range [][3]string{{"Harbor Light", "harbor", "Sailors' tales and strong coffee."}, {"The Orchard", "orchard", "Cider, cards and a fire."}} {
		s.staff.post("/affiliates", obj{
			"name": a[0], "subtitle": a[2], "owners": []string{"Rowan Pell", "Sable Wren"}, "location": "Siren, Lavender Beds, Ward 3, Plot 14",
			"timezone": "America/New_York", "hours": []obj{{"label": "Fri-Sat", "start": "20:00", "end": "23:30"}}, "details": "Open to all. Ask at the door for the **quiet room**.",
			"logo": "images/affiliate_logos/" + a[1] + ".png", "screenshot": "images/affiliate_images/" + a[1] + ".png", "embedColor": "#5b8fb9",
			"discordLink": "https://discord.gg/example", "carrdLink": "https://example.carrd.co",
		})
	}

	for i, r := range []struct {
		name, image, color         string
		open, seasonal, discounted bool
	}{
		{"Willow Room", "images/tea_rooms/willow.png", "#7fb685", true, false, false},
		{"Ember Room", "images/tea_rooms/ember.png", "#c8553d", true, true, true},
		{"Attic", "", "", false, false, false},
	} {
		s.staff.post("/tea-rooms", obj{
			"name": r.name, "subtitle": "For two to four", "roomOwner": "Rowan Pell", "roomNumber": fmt.Sprintf("%d", 101+i), "costPerHalfHour": 125_000 * (i + 1),
			"hashtags": "quiet, private", "description": "Cushions, a low table and a view of the garden.", "seasonal": r.seasonal, "open": r.open,
			"lockable": true, "discounted": r.discounted, "locked": false, "lockedUntil": nil, "image": r.image, "color": r.color,
		})
	}
}

func (s *seeder) bookClubs() {
	for i, club := range []string{"yaoi", "yuri"} {
		cover := text(s.staff.upload("/book-clubs/"+club+"/covers", nil, file{"image", "paper-boats.png", "image/png", scene(400, 600, 0.6+0.2*float64(i))}), "url")
		reading := id(s.staff.post("/book-clubs/"+club+"/reading-lists", obj{"title": "Winter Reading"}))
		for j, title := range []string{"Paper Boats", "The Lighthouse Keeper's Year"} {
			item := obj{
				"title": title, "coverImage": "", "summary": "Two people, one small town and a long winter.", "format": "Manga", "genres": "Drama, Slice of Life",
				"tropes": "Slow burn", "chapters": "24", "comments": "Read it with tea.", "sources": []obj{{"title": "Publisher", "url": "https://example.com/paper-boats"}},
			}
			if j == 0 {
				item["coverImage"] = cover
			}
			s.staff.post(fmt.Sprintf("/book-clubs/%s/reading-lists/%d/items", club, reading), item)
		}
	}
}

// place is where something is drawn, in hundredths of the picture's width and height.
func place(x, y, w, h float64) obj {
	return obj{"x": x, "y": y, "width": w, "height": h, "rotation": 0}
}

// openFestival makes the festival everything below belongs to, and a later one still being
// planned. It answers the open one's public name.
func (s *seeder) openFestival() string {
	stalls := []obj{}
	for _, st := range []struct {
		name, kind, shape, color string
		x, y                     float64
	}{
		{"Barley & Leaf", "food", "rect", "#7fb685", 12, 14}, {"Ring Toss", "game", "circle", "#5b8fb9", 44, 8}, {"Wishing Wall", "other", "rect", "#d98ba1", 74, 16},
		{"Picture Corner", "other", "circle", "#e0a458", 80, 48}, {"Lucky Drum", "game", "circle", "#c8553d", 70, 76}, {"Lantern Raffle", "both", "rect", "#9b7fc4", 14, 72},
	} {
		w, h := 14.0, 10.0
		if st.shape == "circle" {
			w, h = 10, 15
		}
		stalls = append(stalls, obj{
			"shape": st.shape, "color": st.color, "textColor": "", "selectionColor": "", "placement": place(st.x, st.y, w, h),
			"occupants": []obj{{"title": st.name, "description": "Come and say hello to **" + st.name + "**.", "eventCarrd": "", "stallType": st.kind, "typeLabel": "", "times": []obj{}}},
		})
	}
	made := s.staff.post("/festival-maps", obj{
		"title": "Lantern Garden Festival", "slug": "lantern-garden", "description": "Two weeks of games, tea and lanterns by the pond.",
		"mapImage": "images/festival_maps/lantern-garden.png", "stalls": stalls,
		"times": []obj{{"label": "Opening", "start": s.at(-24), "end": s.at(-20)}, {"label": "Tonight", "start": s.at(-1), "end": s.at(6)}, {"label": "Closing", "start": s.at(24 * 12), "end": s.at(24*12 + 5)}},
	})
	s.festival = id(made)
	s.staff.send(http.MethodPatch, fmt.Sprintf("/festival-maps/%d", s.festival), obj{"status": "published"})
	s.occupants = map[string]int{}
	for _, stall := range list(made, "stalls") {
		for _, o := range list(stall, "occupants") {
			s.occupants[text(o, "title")] = id(o)
		}
	}
	s.staff.post("/festival-maps", obj{
		"title": "Snow Market", "slug": "", "description": "", "times": []obj{}, "mapImage": "images/festival_maps/lantern-garden.png", "stalls": []obj{},
	})
	return text(made, "publicPath")
}

// stampRally is the festival's stamp rally and the garapon a finished card has draws at,
// with visitors who have signed up, collected stamps and drawn.
func (s *seeder) stampRally() {
	rally := id(s.staff.post("/stamp-rallies", obj{
		"title": "Garden Stamp Rally", "festivalMapId": s.festival, "details": "Visit all three stalls.", "publicSignup": true, "completionMode": "all",
		"requiredFood": 0, "requiredGame": 0, "cardImage": "images/stamp_cards/card.png", "notStampedImage": "images/stamp_stamps/empty.png",
		"redeemImage": "images/stamp_cards/redeemed.png", "redeemInstructions": "Show this at the gate.",
		"stamps": []obj{
			s.stamp("Barley & Leaf", "tea", "food", 10), s.stamp("Ring Toss", "ring", "game", 40), s.stamp("Wishing Wall", "wish", "game", 70),
		},
		"prizes": []obj{{"name": "Paper Fan", "image": "images/stamp_prizes/fan.png", "placement": place(42, 72, 16, 22), "requiresAllStamps": true}},
	}))
	garapon := id(s.staff.post("/garapons", obj{
		"title": "Lucky Drum", "details": "A draw for every finished card.", "grandPrizeImage": "images/garapons/grand-prize.png", "defaultDraws": 3, "stampRallyId": rally,
		"prizes": []obj{
			{"name": "Golden Lantern", "ballColor": "#e5b53f", "rate": 2, "isGrand": true}, {"name": "Tea Set", "ballColor": "#7fb685", "rate": 18, "isGrand": false},
			{"name": "Paper Crane", "ballColor": "#f0f0f0", "rate": 80, "isGrand": false},
		},
	}))
	for i, p := range players[:6] {
		visitor := s.browser()
		signed := visitor.post(fmt.Sprintf("/stamp-rallies/%d/sign-up", rally), obj{"characterName": p[0], "world": p[1]})
		for _, word := range []string{"tea", "ring", "wish"}[:i%4] {
			visitor.post("/stamp-cards/"+text(signed, "cardToken")+"/stamp", obj{"password": word})
		}
		if link := text(signed, "garaponToken"); link != "" && i%4 == 3 {
			visitor.post("/garapon-players/"+link+"/draw", obj{})
		}
	}
	walkIn := s.staff.post(fmt.Sprintf("/garapons/%d/players", garapon), obj{"playerName": players[8][0], "world": players[8][1], "maxDraws": 5})
	for range 4 {
		s.browser().post("/garapon-players/"+text(walkIn, "token")+"/draw", obj{})
	}
}

// stamp is a rally's stamp at a stall, its password the stamp's own name.
func (s *seeder) stamp(stall, name, kind string, x float64) obj {
	return obj{
		"id": 0, "image": "images/stamp_stamps/" + name + ".png", "password": name, "stampType": kind, "paused": false,
		"placement": place(x, 30, 18, 26), "occupantId": s.occupants[stall],
	}
}

func (s *seeder) ema() {
	board := id(s.staff.post("/ema-boards", obj{
		"festivalMapId": s.festival, "occupantId": s.occupants["Wishing Wall"], "title": "Wishing Wall", "templateImage": "images/ema/plaque.png",
		"instructions": "Write a wish on the plaque, then send it in.", "discordLink": "https://discord.gg/example", "allowSelf": true, "allowSite": true, "allowArtist": true,
		"artistName": "Sable Wren", "windows": []obj{
			{"label": "Opening", "startAt": s.at(-24), "endAt": s.at(-20), "artistLimit": 0, "webhookUrl": ""},
			{"label": "Tonight", "startAt": s.at(-1), "endAt": s.at(6), "artistLimit": 10, "webhookUrl": noWebhook},
		},
	}))
	var plaques, requests []int
	for i, p := range players[:4] {
		made := s.browser().upload(fmt.Sprintf("/festivals/%d/ema-plaques", s.festival), map[string]string{"characterName": p[0], "world": p[1]},
			file{"image", "wish.png", "image/png", scene(800, 600, 0.2*float64(i))})
		plaques = append(plaques, id(made))
	}
	for _, p := range players[4:6] {
		made := s.browser().post(fmt.Sprintf("/festivals/%d/ema-requests", s.festival), obj{"characterName": p[0], "world": p[1], "description": "Two cranes over the pond, please."})
		requests = append(requests, id(made))
	}
	s.staff.post(fmt.Sprintf("/ema-boards/%d/plaques/%d/approve", board, plaques[0]), obj{})
	s.staff.post(fmt.Sprintf("/ema-boards/%d/plaques/%d/reject", board, plaques[1]), obj{})
	s.staff.post(fmt.Sprintf("/ema-requests/%d/complete", requests[0]), obj{})
}

func (s *seeder) gpose() {
	solo := id(s.staff.post("/gpose-types", obj{"name": "Solo"}))
	group := id(s.staff.post("/gpose-types", obj{"name": "Group"}))
	booth := func(over obj) int {
		body := obj{
			"festivalMapId": s.festival, "occupantId": s.occupants["Picture Corner"], "description": "Pay at the booth.", "maxSignups": 4, "maxWaitlist": 4, "perPerson": 1,
			"slotStep": 0, "examples": []string{"images/gpose/dusk.png", "images/gpose/noon.png"}, "gposerName": "Rowan Pell", "turnDetails": "Have your outfit on.", "webhookUrl": "",
			"types": []obj{{"typeId": solo, "price": 50_000, "minutes": 15}, {"typeId": group, "price": 120_000, "minutes": 30}}, "windows": []obj{},
		}
		for k, v := range over {
			body[k] = v
		}
		return id(s.staff.post("/gpose-booths", body))
	}
	walkUp := booth(obj{"title": "Picture Corner", "mode": "basic"})
	opens := s.now.Truncate(time.Hour).Add(24 * time.Hour)
	booked := booth(obj{"title": "Golden Hour", "mode": "timeslot", "slotStep": 15, "windows": []obj{{"startAt": opens.Format(time.RFC3339), "endAt": opens.Add(3 * time.Hour).Format(time.RFC3339)}}})

	var first int
	for i, p := range players[:6] {
		made := s.browser().post(fmt.Sprintf("/gpose-booths/%d/sign-up", walkUp), obj{"characterName": p[0], "world": p[1], "typeId": []int{solo, group}[i%2], "waitlist": i >= 4})
		if i == 0 {
			first = id(made)
		}
	}
	for i, p := range players[6:9] {
		start := opens.Add(time.Duration(i) * time.Hour).Format(time.RFC3339)
		s.browser().post(fmt.Sprintf("/gpose-booths/%d/sign-up", booked), obj{"characterName": p[0], "world": p[1], "typeId": solo, "slotStart": start})
	}
	turn := fmt.Sprintf("/gpose-booths/%d/signups/%d", walkUp, first)
	s.staff.send(http.MethodPatch, turn, obj{"paid": true, "status": "completed"})
	s.staff.upload(turn+"/photo", nil, file{"image", "photo.png", "image/png", scene(960, 540, 0.02)})
}

// raffles are one open at the festival and one drawn and over.
func (s *seeder) raffles() {
	raffle := func(title, picture string, over obj) int {
		body := obj{
			"title": title, "description": "A basket from the garden.", "rules": "One winner, drawn on the closing night.", "maxEntries": 5, "signupInstructions": "Pay at the stall.",
			"entryMode": "single", "costPerEntry": 100_000, "tierCosts": []int{}, "prizeImage": "images/raffles/" + picture, "payImage": "",
		}
		for k, v := range over {
			body[k] = v
		}
		return id(s.staff.post("/raffles", body))
	}
	open := raffle("Lantern Raffle", "basket.png", obj{"festivalMapId": s.festival, "occupantId": s.occupants["Lantern Raffle"]})
	for i, p := range players[:8] {
		s.browser().post(fmt.Sprintf("/raffles/%d/enter", open), obj{"characterName": p[0], "world": p[1], "numEntries": 1 + i%5})
	}
	s.staff.post(fmt.Sprintf("/raffles/%d/entries", open), obj{"characterName": players[9][0], "world": players[9][1], "numEntries": 2, "paid": true})

	over := raffle("Kite Raffle", "kite.png", nil)
	for _, p := range players[2:7] {
		s.staff.post(fmt.Sprintf("/raffles/%d/entries", over), obj{"characterName": p[0], "world": p[1], "numEntries": 2, "paid": true})
	}
	s.settle("raffles", over)
}

// gilLotteries are one open at the festival and one drawn and over.
func (s *seeder) gilLotteries() {
	lottery := func(title string, over obj) int {
		body := obj{
			"title": title, "description": "The winner takes the pot.", "signupInstructions": "Trade the gil to the host.", "payImage": "", "image": "images/gil_lotteries/pot.png",
			"entryMode": "ticket", "seedGil": 500_000, "ticketPrice": 50_000, "maxTickets": 10, "minGil": 0, "maxGil": 0, "winnerPercent": 70, "housePercent": 30,
		}
		for k, v := range over {
			body[k] = v
		}
		return id(s.staff.post("/gil-lotteries", body))
	}
	open := lottery("Pond Pot", obj{"festivalMapId": s.festival})
	for i, p := range players[3:9] {
		s.browser().post(fmt.Sprintf("/gil-lotteries/%d/enter", open), obj{"characterName": p[0], "world": p[1], "tickets": 1 + i})
	}
	s.staff.post(fmt.Sprintf("/gil-lotteries/%d/entries", open), obj{"characterName": players[10][0], "world": players[10][1], "tickets": 3, "paid": true})

	over := lottery("Opening Pot", nil)
	for i, p := range players[:5] {
		s.staff.post(fmt.Sprintf("/gil-lotteries/%d/entries", over), obj{"characterName": p[0], "world": p[1], "tickets": 1 + i, "paid": true})
	}
	s.settle("gil-lotteries", over)
}

// settle draws a raffle or gil lottery's winner and confirms them, which closes it.
func (s *seeder) settle(kind string, number int) {
	path := fmt.Sprintf("/%s/%d", kind, number)
	winner := s.staff.post(path+"/pick-winner", obj{})
	s.staff.post(path+"/verify-winner", obj{"winnerEntryId": id(winner)})
}

// forms are an application form with its responses, and a draft. It answers the first's
// link, as a path.
func (s *seeder) forms() string {
	question := func(key, kind, label string, over obj) obj {
		q := obj{"key": key, "type": kind, "label": label, "help": "", "required": false}
		for k, v := range over {
			q[k] = v
		}
		return q
	}
	made := s.staff.post("/forms", obj{"title": "Staff Application"})
	path := fmt.Sprintf("/forms/%d", id(made))
	s.staff.send(http.MethodPut, path, obj{
		"title": "Staff Application", "description": "Tell us a little about yourself.", "confirmation": "Thank you. We'll write back within a week.", "maxResponses": 0,
	})
	saved := s.staff.send(http.MethodPut, path+"/definition", obj{"revision": number(made, "revision"), "definition": obj{"v": 1, "sections": []obj{
		{"key": "aboutyou", "title": "About you", "description": "", "questions": []obj{
			question("charname", "character", "Who are you?", obj{"required": true}),
			question("wantrole", "single_choice", "Which role would you like?", obj{"required": true, "options": []obj{{"key": "rolehost", "label": "Host"}, {"key": "rolebard", "label": "Performer"}}}),
			question("plays001", "short_text", "What do you perform?", obj{"showIf": obj{"match": "all", "rules": []obj{{"question": "wantrole", "op": "equals", "value": "rolebard"}}}}),
		}},
		{"key": "whenfree", "title": "Evenings", "description": "All times are server time.", "questions": []obj{
			question("evenings", "multi_choice", "Which evenings suit you?", obj{"options": []obj{{"key": "friday01", "label": "Friday"}, {"key": "saturday", "label": "Saturday"}, {"key": "sunday01", "label": "Sunday"}}}),
			question("enjoyed1", "scale", "How was your last visit?", obj{"settings": obj{"from": 1, "to": 5, "lowLabel": "Dull", "highLabel": "Lovely"}}),
		}},
	}}})
	s.staff.send(http.MethodPatch, path, obj{"status": "open"})
	link := text(s.staff.post(path+"/link", obj{}), "link")
	for i, p := range players[:5] {
		visitor := s.browser()
		visitor.open(link)
		answers := obj{"charname": obj{"name": p[0], "world": p[1]}, "wantrole": "rolehost", "evenings": []string{"friday01", "sunday01"}[:1+i%2], "enjoyed1": 3 + i%3}
		if i%2 == 1 {
			answers["wantrole"], answers["plays001"] = "rolebard", "The lute, and a little juggling"
		}
		visitor.post(path+"/responses", obj{"revision": number(saved, "revision"), "answers": answers})
	}
	s.staff.post("/forms", obj{"title": "Guest Survey"})
	_, token, _ := strings.Cut(link, "/f/")
	return "/f/" + token
}

func (s *seeder) carrd() {
	made := s.staff.post("/carrd-projects", obj{"title": "Lantern Garden", "folder": "lantern-garden"})
	if s.err != nil {
		return
	}
	page := `<!doctype html><html lang="en"><meta charset="utf-8"><title>Lantern Garden</title><h1>Lantern Garden</h1><img src="pond.png" alt="The pond at dusk">`
	s.staff.upload("/carrd-projects/"+text(made, "folder")+"/files", map[string]string{"path": ""},
		file{"files", "index.html", "text/html", []byte(page)}, file{"files", "pond.png", "image/png", scene(800, 500, 0.62)})
}
