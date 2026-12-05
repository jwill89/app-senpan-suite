package api

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"

	"app-suite/internal/db"
	"app-suite/internal/festival"
	"app-suite/internal/gillottery"
	"app-suite/internal/live"
	"app-suite/internal/model"
	"app-suite/internal/permissions"
	"app-suite/internal/raffles"
	"app-suite/internal/random"
	"app-suite/internal/store"
	"app-suite/internal/tearooms"
)

// Gil lotteries: a pot of gil the venue seeds and the entries add to, split between the
// winner and the house. The public sees the lotteries running now, follows the pot as
// it grows and signs up; the Gil Lottery page's staff see every lottery, add entries
// and record what each paid, and draw and confirm a winner. Only what is paid reaches
// the pot and the draw.

var gilLotteryTags = []string{"Gil Lotteries"}

// GilLottery is a lottery as the Gil Lottery page's staff see it.
type GilLottery struct {
	ID                 int64   `json:"id" doc:"The lottery's id."`
	Title              string  `json:"title" doc:"The lottery's title."`
	Description        string  `json:"description" doc:"What it is about (Markdown)."`
	SignupInstructions string  `json:"signupInstructions" doc:"How to pay once signed up (Markdown)."`
	PayImage           string  `json:"payImage" doc:"A screenshot showing where to pay, shown under the instructions: a path from the image library."`
	Image              string  `json:"image" doc:"The lottery's picture, shown on its cards: a path from the image library; empty for none."`
	EntryMode          string  `json:"entryMode" enum:"ticket,single" doc:"ticket sells tickets at ticketPrice, one chance each; single takes one entry per person of between minGil and maxGil, every entry one chance."`
	SeedGil            int64   `json:"seedGil" doc:"The gil the venue starts the pot with."`
	TicketPrice        int64   `json:"ticketPrice" doc:"What a ticket costs in ticket mode; 0 in single mode."`
	MaxTickets         int64   `json:"maxTickets" doc:"The most tickets one person may hold in ticket mode; 0 for no limit."`
	MinGil             int64   `json:"minGil" doc:"The least gil one person's entry may be in single mode; 0 in ticket mode."`
	MaxGil             int64   `json:"maxGil" doc:"The most gil one person's entry may come to in single mode; 0 for no limit."`
	WinnerPercent      int64   `json:"winnerPercent" doc:"The share of the pot the winner takes, in whole percent."`
	HousePercent       int64   `json:"housePercent" doc:"The share the house keeps; with winnerPercent it makes 100."`
	AvailableFrom      *string `json:"availableFrom" nullable:"true" doc:"When visitors may start entering, RFC 3339 in UTC; null for always."`
	AvailableTo        *string `json:"availableTo" nullable:"true" doc:"When visitors stop being able to enter, RFC 3339 in UTC; null for no end."`
	Status             string  `json:"status" enum:"open,closed" doc:"open takes entries (visitors' inside its window); closed is done, showing its winner when it has one."`
	WinnerEntryID      *int64  `json:"winnerEntryId" nullable:"true" doc:"The entry picked as the winner: pending while the lottery is open, confirmed once it is closed; null for none."`
	WinnerName         *string `json:"winnerName" nullable:"true" doc:"That entry as Character @ World; null for none."`
	FestivalMapID      *int64  `json:"festivalMapId" nullable:"true" doc:"The festival it belongs to; null for none."`
	FestivalMapName    string  `json:"festivalMapName" doc:"The festival's title; empty for none."`
	OccupantID         *int64  `json:"occupantId" nullable:"true" doc:"The stall on that festival's plan it is assigned to; null for none."`
	StallName          string  `json:"stallName" doc:"The stall's title; empty for none."`
	CreatedAt          string  `json:"createdAt" doc:"When it was made, RFC 3339 in UTC."`
	Pot                int64   `json:"pot" doc:"The gil in the pot: the seed and everything paid in."`
	Prize              int64   `json:"prize" doc:"The winner's share of the pot, rounded down to whole gil."`
	HouseCut           int64   `json:"houseCut" doc:"The house's share of the pot: the rest."`
	EntryCount         int64   `json:"entryCount" doc:"The people who have entered, paid or not."`
	Chances            int64   `json:"chances" doc:"The chances in the draw: paid tickets in ticket mode, entries that have paid at least the minimum in single mode."`
}

// GilLotteryInput is a lottery as a save sends it: all of its editable fields, since a
// save replaces them. Its status and winner change through their own operations.
type GilLotteryInput struct {
	Title              string  `json:"title" minLength:"1" maxLength:"200" pattern:"[\\p{L}\\p{N}\\p{P}\\p{S}]" patternDescription:"more than spaces" doc:"The lottery's title."`
	Description        string  `json:"description" maxLength:"20000" doc:"What it is about (Markdown); empty for none."`
	SignupInstructions string  `json:"signupInstructions" maxLength:"20000" doc:"How to pay once signed up (Markdown); empty for none."`
	PayImage           string  `json:"payImage" maxLength:"500" doc:"A screenshot showing where to pay: a path from the image library; empty for none."`
	Image              string  `json:"image" maxLength:"500" doc:"The lottery's picture, shown on its cards: a path from the image library; empty for none."`
	EntryMode          string  `json:"entryMode" enum:"ticket,single" doc:"ticket or single. It can't change once the lottery has entries."`
	SeedGil            int64   `json:"seedGil" minimum:"0" maximum:"999999999" doc:"The gil the venue starts the pot with."`
	TicketPrice        int64   `json:"ticketPrice" minimum:"0" maximum:"999999999" doc:"What a ticket costs in ticket mode, at least 1; ignored in single mode. It can't change once the lottery has entries."`
	MaxTickets         int64   `json:"maxTickets" minimum:"0" maximum:"10000" doc:"The most tickets one person may hold in ticket mode, 0 for no limit; ignored in single mode."`
	MinGil             int64   `json:"minGil" minimum:"0" maximum:"999999999" doc:"The least gil one person's entry may be in single mode; ignored in ticket mode."`
	MaxGil             int64   `json:"maxGil" minimum:"0" maximum:"999999999" doc:"The most gil one person's entry may come to in single mode, 0 for no limit and otherwise at least minGil; ignored in ticket mode."`
	WinnerPercent      int64   `json:"winnerPercent" minimum:"0" maximum:"100" doc:"The share of the pot the winner takes, in whole percent."`
	HousePercent       int64   `json:"housePercent" minimum:"0" maximum:"100" doc:"The share the house keeps. With winnerPercent it must make 100."`
	AvailableFrom      *string `json:"availableFrom,omitempty" nullable:"true" format:"date-time" doc:"When visitors may start entering, RFC 3339; null or left out for always."`
	AvailableTo        *string `json:"availableTo,omitempty" nullable:"true" format:"date-time" doc:"When visitors stop being able to enter, RFC 3339, after availableFrom; null or left out for no end."`
	FestivalMapID      *int64  `json:"festivalMapId,omitempty" nullable:"true" minimum:"1" doc:"The festival to file it under; null or left out for none. One that doesn't exist is refused."`
	OccupantID         *int64  `json:"occupantId,omitempty" nullable:"true" minimum:"1" doc:"The stall on that festival's plan to assign it to; null or left out for none. A stall that isn't on the festival is dropped."`
}

// GilLotteryList is every lottery, for the staff.
type GilLotteryList struct {
	Lotteries []GilLottery `json:"lotteries" nullable:"false" doc:"Every lottery, newest first."`
}

// GilLotteryEntry is a person's entry in a lottery, merged per character and world.
type GilLotteryEntry struct {
	ID            int64  `json:"id" doc:"The entry's id."`
	LotteryID     int64  `json:"lotteryId" doc:"The lottery it is in."`
	CharacterName string `json:"characterName" doc:"The character."`
	World         string `json:"world" doc:"Their home world."`
	Tickets       int64  `json:"tickets" doc:"The tickets held, in ticket mode; 0 in single mode."`
	PaidTickets   int64  `json:"paidTickets" doc:"How many of them are paid."`
	Gil           int64  `json:"gil" doc:"The gil entered, in single mode; 0 in ticket mode."`
	PaidGil       int64  `json:"paidGil" doc:"How much of it is paid."`
	PaidAmount    int64  `json:"paidAmount" doc:"The gil this entry has paid into the pot."`
	Due           int64  `json:"due" doc:"The gil it still owes."`
	Chances       int64  `json:"chances" doc:"Its chances in the draw: its paid tickets, or 1 once a single-mode entry has paid the minimum."`
	PaymentState  string `json:"paymentState" enum:"unpaid,partial,paid" doc:"unpaid when nothing is paid, partial when some is (more entered since), paid when all is."`
	CreatedAt     string `json:"createdAt" doc:"When it was made, RFC 3339 in UTC."`
}

// GilLotteryEntryList is a lottery's entries.
type GilLotteryEntryList struct {
	Entries []GilLotteryEntry `json:"entries" nullable:"false" doc:"Every entry, oldest first."`
}

// GilLotteryEntryInput is an entry staff add, or more on a character's entry.
type GilLotteryEntryInput struct {
	CharacterName string `json:"characterName" minLength:"1" maxLength:"60" pattern:"[\\p{L}\\p{N}\\p{P}\\p{S}]" patternDescription:"more than spaces" doc:"The character."`
	World         string `json:"world" minLength:"1" maxLength:"60" pattern:"[\\p{L}\\p{N}\\p{P}\\p{S}]" patternDescription:"more than spaces" doc:"Their home world."`
	Tickets       int64  `json:"tickets,omitempty" minimum:"0" maximum:"10000" doc:"The tickets to add, in ticket mode (at least 1 there); ignored in single mode."`
	Gil           int64  `json:"gil,omitempty" minimum:"0" maximum:"999999999" doc:"The gil to add, in single mode (at least 1 there, and the minimum on a first entry); ignored in ticket mode."`
	Paid          bool   `json:"paid,omitempty" doc:"Whether what is added is paid at once."`
}

// GilLotterySettlement is a payment staff record on an entry.
type GilLotterySettlement struct {
	Paid *int64 `json:"paid,omitempty" minimum:"1" maximum:"999999999" doc:"For a part payment, how much of the entry is now paid in all: tickets in ticket mode, gil in single mode. Left out, all of it is; more than it holds pays all."`
}

// GilLotteryWinnerChoice asks to draw another winner.
type GilLotteryWinnerChoice struct {
	Replaces int64 `json:"replaces" minimum:"1" doc:"The entry that is the pending winner now. If it isn't, another console changed it and nothing happens."`
}

// GilLotteryWinnerConfirm confirms the pending winner.
type GilLotteryWinnerConfirm struct {
	WinnerEntryID int64 `json:"winnerEntryId" minimum:"1" doc:"The entry the staff confirm as the winner. If it isn't the pending winner, another console changed it and nothing happens."`
}

// GilLotteryWinner is a lottery's confirmed winner as the public sees them.
type GilLotteryWinner struct {
	CharacterName string `json:"characterName" doc:"The winning character."`
	World         string `json:"world" doc:"Their home world."`
}

// PublicGilLottery is a lottery as anyone sees it: its pot, never its entries.
type PublicGilLottery struct {
	ID                 int64             `json:"id" doc:"The lottery's id."`
	Title              string            `json:"title" doc:"The lottery's title."`
	Description        string            `json:"description" doc:"What it is about (Markdown)."`
	SignupInstructions string            `json:"signupInstructions" doc:"How to pay once signed up (Markdown)."`
	PayImage           string            `json:"payImage" doc:"A screenshot showing where to pay: a path from the image library."`
	Image              string            `json:"image" doc:"The lottery's picture, shown on its cards: a path from the image library; empty for none."`
	EntryMode          string            `json:"entryMode" enum:"ticket,single" doc:"ticket or single."`
	SeedGil            int64             `json:"seedGil" doc:"The gil the venue started the pot with."`
	TicketPrice        int64             `json:"ticketPrice" doc:"What a ticket costs in ticket mode; 0 in single mode."`
	MaxTickets         int64             `json:"maxTickets" doc:"The most tickets one person may hold; 0 for no limit."`
	MinGil             int64             `json:"minGil" doc:"The least gil one entry may be in single mode."`
	MaxGil             int64             `json:"maxGil" doc:"The most gil one entry may come to in single mode; 0 for no limit."`
	WinnerPercent      int64             `json:"winnerPercent" doc:"The winner's share of the pot, in whole percent."`
	HousePercent       int64             `json:"housePercent" doc:"The house's share."`
	AvailableFrom      *string           `json:"availableFrom" nullable:"true" doc:"When it opens for entries, RFC 3339 in UTC; null for always."`
	AvailableTo        *string           `json:"availableTo" nullable:"true" doc:"When it stops taking entries, RFC 3339 in UTC; null for no end."`
	Status             string            `json:"status" enum:"open,closed" doc:"open or closed."`
	Running            bool              `json:"running" doc:"Whether it can be entered now: open and inside its window."`
	FestivalMapID      *int64            `json:"festivalMapId" nullable:"true" doc:"The festival it belongs to; null for none."`
	FestivalName       string            `json:"festivalName" doc:"The festival's title; empty for none."`
	FestivalPath       string            `json:"festivalPath" doc:"The festival's shortcode or id for its dashboard, when that festival is published; empty otherwise."`
	StallName          string            `json:"stallName" doc:"The stall it is run at; empty for none."`
	Pot                int64             `json:"pot" doc:"The gil in the pot: the seed and everything paid in."`
	Prize              int64             `json:"prize" doc:"What the winner takes: their share of the pot, rounded down to whole gil."`
	Chances            int64             `json:"chances" doc:"The chances in the draw so far: paid tickets in ticket mode, paid entries in single mode."`
	Winner             *GilLotteryWinner `json:"winner" doc:"The confirmed winner once the lottery is closed; null before, and for one closed without a winner."`
}

// PublicGilLotteryList is the lotteries anyone may enter now.
type PublicGilLotteryList struct {
	Lotteries []PublicGilLottery `json:"lotteries" nullable:"false" doc:"The lotteries open now inside their window, newest first."`
}

// GilLotteryStanding is a visitor's own entry: what they entered and paid, never an id.
type GilLotteryStanding struct {
	CharacterName string `json:"characterName" doc:"The character, spelled as they entered."`
	World         string `json:"world" doc:"Their home world."`
	Tickets       int64  `json:"tickets" doc:"The tickets held, in ticket mode."`
	PaidTickets   int64  `json:"paidTickets" doc:"How many of them are paid."`
	Gil           int64  `json:"gil" doc:"The gil entered, in single mode."`
	PaidGil       int64  `json:"paidGil" doc:"How much of it is paid."`
	Due           int64  `json:"due" doc:"The gil still to pay."`
	Chances       int64  `json:"chances" doc:"Their chances in the draw so far."`
	PaymentState  string `json:"paymentState" enum:"unpaid,partial,paid" doc:"How far it is paid."`
}

// GilLotteryEnterInput is a public sign-up.
type GilLotteryEnterInput struct {
	CharacterName  string `json:"characterName" minLength:"1" maxLength:"60" pattern:"[\\p{L}\\p{N}\\p{P}\\p{S}]" patternDescription:"more than spaces" doc:"The character signing up."`
	World          string `json:"world" minLength:"1" maxLength:"60" pattern:"[\\p{L}\\p{N}\\p{P}\\p{S}]" patternDescription:"more than spaces" doc:"Their home world."`
	Tickets        int64  `json:"tickets,omitempty" minimum:"0" maximum:"10000" doc:"The tickets to add to the character's entry, in ticket mode (at least 1 there); ignored in single mode."`
	Gil            int64  `json:"gil,omitempty" minimum:"0" maximum:"999999999" doc:"The gil to add to the character's entry, in single mode (at least 1 there, and the minimum on a first entry); ignored in ticket mode."`
	TurnstileToken string `json:"turnstileToken,omitempty" maxLength:"2048" doc:"The Cloudflare Turnstile response, when the check is on (GET /config gives its site key)."`
}

// GilLotteryEnterResult confirms a sign-up.
type GilLotteryEnterResult struct {
	Message            string             `json:"message" doc:"Signed up, or added to an existing entry."`
	Entry              GilLotteryStanding `json:"entry" doc:"The character's entry now."`
	SignupInstructions string             `json:"signupInstructions" doc:"How to pay (Markdown)."`
}

// GilLotteryLookupInput finds a visitor's own entry.
type GilLotteryLookupInput struct {
	CharacterName string `json:"characterName" minLength:"1" maxLength:"60" doc:"Their character, the whole name they entered with (case doesn't matter)."`
	World         string `json:"world" minLength:"1" maxLength:"60" doc:"Their home world."`
}

// GilLotteryLookup is a visitor's own entry in a lottery.
type GilLotteryLookup struct {
	Entry *GilLotteryStanding `json:"entry" doc:"Their entry; null when they have none."`
}

type gilLotteryIDInput struct {
	ID int64 `path:"id" doc:"The lottery's id."`
}

type gilLotteryEntryIDInput struct {
	ID      int64 `path:"id" doc:"The lottery's id."`
	EntryID int64 `path:"entryId" doc:"The entry's id."`
}

type gilLotteryCreateInput struct{ Body GilLotteryInput }

type gilLotterySaveInput struct {
	ID   int64 `path:"id" doc:"The lottery's id."`
	Body GilLotteryInput
}

type gilLotteryEntryAddInput struct {
	ID   int64 `path:"id" doc:"The lottery's id."`
	Body GilLotteryEntryInput
}

type gilLotterySettleInput struct {
	ID      int64 `path:"id" doc:"The lottery's id."`
	EntryID int64 `path:"entryId" doc:"The entry's id."`
	Body    GilLotterySettlement
}

type gilLotteryChoiceInput struct {
	ID   int64 `path:"id" doc:"The lottery's id."`
	Body GilLotteryWinnerChoice
}

type gilLotteryConfirmInput struct {
	ID   int64 `path:"id" doc:"The lottery's id."`
	Body GilLotteryWinnerConfirm
}

type gilLotteryEnterRequest struct {
	ID   int64 `path:"id" doc:"The lottery's id."`
	Body GilLotteryEnterInput
}

type gilLotteryLookupRequest struct {
	ID   int64 `path:"id" doc:"The lottery's id."`
	Body GilLotteryLookupInput
}

type gilLotteryOutput struct{ Body GilLottery }

type gilLotteryCreatedOutput struct {
	Status int
	Body   GilLottery
}

type gilLotteryListOutput struct{ Body GilLotteryList }

type gilLotteryEntryOutput struct{ Body GilLotteryEntry }

type gilLotteryEntryAddedOutput struct {
	Status int
	Body   GilLotteryEntry
}

type gilLotteryEntryListOutput struct{ Body GilLotteryEntryList }

type publicGilLotteryOutput struct{ Body PublicGilLottery }

type publicGilLotteryListOutput struct{ Body PublicGilLotteryList }

type gilLotteryEnterOutput struct {
	Status int
	Body   GilLotteryEnterResult
}

type gilLotteryLookupOutput struct{ Body GilLotteryLookup }

func (h handlers) registerGilLotteries(api huma.API) {
	page := huma.Middlewares{h.permitted(api, permissions.FestivalGilLottery)}
	guarded := []int{http.StatusUnauthorized, http.StatusForbidden}
	notFound := slices.Concat(guarded, []int{http.StatusNotFound})
	conflict := slices.Concat(notFound, []int{http.StatusConflict})

	huma.Register(api, huma.Operation{
		OperationID: "list-gil-lotteries", Method: http.MethodGet, Path: "/gil-lotteries",
		Summary: "Every gil lottery", Description: "With each one's pot, its split and its entries counted.",
		Tags: gilLotteryTags, Security: secured, Middlewares: page, Errors: guarded,
	}, h.listGilLotteries)
	huma.Register(api, huma.Operation{
		OperationID: "create-gil-lottery", Method: http.MethodPost, Path: "/gil-lotteries",
		Summary: "Make a gil lottery", Description: "It starts open.", Tags: gilLotteryTags,
		DefaultStatus: http.StatusCreated, Security: secured, Middlewares: page,
		Errors: append(guarded, http.StatusUnprocessableEntity),
	}, h.createGilLottery)
	huma.Register(api, huma.Operation{
		OperationID: "list-public-gil-lotteries", Method: http.MethodGet, Path: "/gil-lotteries/public",
		Summary: "The gil lotteries anyone may enter now", Description: "Open, inside their window, with their pots.",
		Tags: gilLotteryTags, Middlewares: huma.Middlewares{public},
	}, h.listPublicGilLotteries)
	huma.Register(api, huma.Operation{
		OperationID: "get-public-gil-lottery", Method: http.MethodGet, Path: "/gil-lotteries/{id}/public",
		Summary: "One gil lottery as anyone sees it",
		Description: "A closed lottery, with its winner once confirmed, or one open inside its window. One not open yet " +
			"is a 404, so guessing its id reveals nothing. Its entries are never listed; stream-gil-lottery-events " +
			"follows its pot.",
		Tags: gilLotteryTags, Middlewares: huma.Middlewares{public}, Errors: []int{http.StatusNotFound},
	}, h.getPublicGilLottery)
	huma.Register(api, huma.Operation{
		OperationID: "get-gil-lottery", Method: http.MethodGet, Path: "/gil-lotteries/{id}",
		Summary: "One gil lottery", Tags: gilLotteryTags, Security: secured, Middlewares: page, Errors: notFound,
	}, h.getGilLottery)
	huma.Register(api, huma.Operation{
		OperationID: "update-gil-lottery", Method: http.MethodPut, Path: "/gil-lotteries/{id}",
		Summary: "Replace a gil lottery's editable fields",
		Description: "Its status and winner are kept. Once it has entries, a change of entry mode, or of a ticket " +
			"lottery's price, is a 409: what was paid would no longer add up to the pot.",
		Tags: gilLotteryTags, Security: secured, Middlewares: page,
		Errors: slices.Concat(conflict, []int{http.StatusUnprocessableEntity}),
	}, h.updateGilLottery)
	huma.Register(api, huma.Operation{
		OperationID: "delete-gil-lottery", Method: http.MethodDelete, Path: "/gil-lotteries/{id}",
		Summary: "Delete a gil lottery", Description: "Its entries go with it. Its picture stays in the image library.",
		Tags: gilLotteryTags, DefaultStatus: http.StatusNoContent, Security: secured, Middlewares: page, Errors: notFound,
	}, h.deleteGilLottery)
	huma.Register(api, huma.Operation{
		OperationID: "close-gil-lottery", Method: http.MethodPost, Path: "/gil-lotteries/{id}/close",
		Summary:     "Close a gil lottery",
		Description: "Without confirming a winner, for one that drew nobody. A pending winner is kept. A closed lottery's entries can't change.",
		Tags:        gilLotteryTags, Security: secured, Middlewares: page, Errors: notFound,
	}, h.closeGilLottery)
	huma.Register(api, huma.Operation{
		OperationID: "reopen-gil-lottery", Method: http.MethodPost, Path: "/gil-lotteries/{id}/reopen",
		Summary:     "Open a closed gil lottery again",
		Description: "The undo of a close. A winner recorded becomes the pending winner again, to confirm or replace.",
		Tags:        gilLotteryTags, Security: secured, Middlewares: page, Errors: notFound,
	}, h.reopenGilLottery)
	huma.Register(api, huma.Operation{
		OperationID: "list-gil-lottery-entries", Method: http.MethodGet, Path: "/gil-lotteries/{id}/entries",
		Summary: "A gil lottery's entries", Tags: gilLotteryTags, Security: secured, Middlewares: page, Errors: notFound,
	}, h.listGilLotteryEntries)
	huma.Register(api, huma.Operation{
		OperationID: "add-gil-lottery-entry", Method: http.MethodPost, Path: "/gil-lotteries/{id}/entries",
		Summary: "Add an entry",
		Description: "Staff add tickets, or gil in single mode, for a character at any time while the lottery is open, " +
			"inside its window or not. 201 when it makes a new entry, 200 when it adds to the character's existing one " +
			"(matched on the whole name and world, ignoring case). A closed lottery, or more than one person may hold, " +
			"is a 409; a first single-mode entry below the minimum is a 422.",
		Tags: gilLotteryTags, DefaultStatus: http.StatusCreated, Security: secured, Middlewares: page,
		Responses: alsoOK[GilLotteryEntry](api, "The tickets or gil joined the character's existing entry."),
		Errors:    slices.Concat(conflict, []int{http.StatusUnprocessableEntity}),
	}, h.addGilLotteryEntry)
	huma.Register(api, huma.Operation{
		OperationID: "settle-gil-lottery-entry", Method: http.MethodPost, Path: "/gil-lotteries/{id}/entries/{entryId}/settle",
		Summary: "Record a payment on an entry",
		Description: "Pays all of the entry, or up to paid of it for a part payment. A payment only moves forward: " +
			"settling an entry with nothing outstanding changes nothing. A closed lottery is a 409.",
		Tags: gilLotteryTags, Security: secured, Middlewares: page,
		Errors: slices.Concat(conflict, []int{http.StatusUnprocessableEntity}),
	}, h.settleGilLotteryEntry)
	huma.Register(api, huma.Operation{
		OperationID: "unsettle-gil-lottery-entry", Method: http.MethodPost, Path: "/gil-lotteries/{id}/entries/{entryId}/unsettle",
		Summary: "Clear an entry's payment", Description: "Nothing of it paid. A closed lottery is a 409.",
		Tags: gilLotteryTags, Security: secured, Middlewares: page, Errors: conflict,
	}, h.unsettleGilLotteryEntry)
	huma.Register(api, huma.Operation{
		OperationID: "delete-gil-lottery-entry", Method: http.MethodDelete, Path: "/gil-lotteries/{id}/entries/{entryId}",
		Summary:     "Delete an entry",
		Description: "If it was the pending winner, the lottery has none again. A closed lottery is a 409.",
		Tags:        gilLotteryTags, DefaultStatus: http.StatusNoContent, Security: secured, Middlewares: page, Errors: conflict,
	}, h.deleteGilLotteryEntry)
	huma.Register(api, huma.Operation{
		OperationID: "pick-gil-lottery-winner", Method: http.MethodPost, Path: "/gil-lotteries/{id}/pick-winner",
		Summary: "Draw the pending winner",
		Description: "An entry chosen at random, one chance per paid ticket, or one per entry that has paid the minimum " +
			"in single mode. The winner is not public until confirmed. One that already has a pending winner, a closed " +
			"one, or one with nothing paid to draw from, is a 409.",
		Tags: gilLotteryTags, Security: secured, Middlewares: page, Errors: conflict,
	}, h.pickGilLotteryWinner)
	huma.Register(api, huma.Operation{
		OperationID: "pick-another-gil-lottery-winner", Method: http.MethodPost, Path: "/gil-lotteries/{id}/pick-another",
		Summary: "Draw another winner",
		Description: "Replaces the pending winner, for one who isn't there to claim it. If the pending winner isn't the " +
			"one named (another console changed it) nothing changes (409). With no other entry to draw, the lottery is " +
			"left with no pending winner (409).",
		Tags: gilLotteryTags, Security: secured, Middlewares: page,
		Errors: slices.Concat(conflict, []int{http.StatusUnprocessableEntity}),
	}, h.pickAnotherGilLotteryWinner)
	huma.Register(api, huma.Operation{
		OperationID: "verify-gil-lottery-winner", Method: http.MethodPost, Path: "/gil-lotteries/{id}/verify-winner",
		Summary: "Confirm the winner and close the lottery",
		Description: "The pending winner becomes the lottery's winner, shown to everyone, and the lottery closes. With no " +
			"pending winner, or one that isn't the entry named, nothing happens (409).",
		Tags: gilLotteryTags, Security: secured, Middlewares: page,
		Errors: slices.Concat(conflict, []int{http.StatusUnprocessableEntity}),
	}, h.verifyGilLotteryWinner)
	huma.Register(api, huma.Operation{
		OperationID: "enter-gil-lottery", Method: http.MethodPost, Path: "/gil-lotteries/{id}/enter",
		Summary: "Sign up for a gil lottery",
		Description: "Anyone may, while it runs: 201 for a new entry, 200 when it adds to the character's existing one. " +
			"Nothing reaches the pot until staff record the payment. Twenty tries from one address in ten minutes, made " +
			"or not (429, with Retry-After). A lottery that is closed or outside its window, or more than one person may " +
			"hold, is a 409; a first single-mode entry below the minimum is a 422.",
		Tags: gilLotteryTags, DefaultStatus: http.StatusCreated,
		Responses: alsoOK[GilLotteryEnterResult](api, "The tickets or gil joined the character's existing entry."),
		Errors: []int{http.StatusForbidden, http.StatusNotFound, http.StatusConflict, http.StatusUnprocessableEntity,
			http.StatusTooManyRequests},
	}, h.enterGilLottery)
	huma.Register(api, huma.Operation{
		OperationID: "look-up-gil-lottery-entry", Method: http.MethodPost, Path: "/gil-lotteries/{id}/lookup",
		Summary: "A visitor's own entry in a gil lottery",
		Description: "On the whole name and world, ignoring case. A POST so the name stays out of the access log. 150 " +
			"reads from one address in ten minutes (429, with Retry-After). Only for a lottery the caller can see.",
		Tags: gilLotteryTags, Errors: []int{http.StatusNotFound, http.StatusUnprocessableEntity, http.StatusTooManyRequests},
	}, h.lookUpGilLotteryEntry)
}

func noSuchGilLottery() error { return huma.Error404NotFound("There is no such gil lottery.") }

func noSuchGilLotteryEntry() error {
	return huma.Error404NotFound("There is no such entry in this lottery.")
}

func gilLotteryClosed() error {
	return huma.Error409Conflict("This lottery is closed. Reopen it to change its entries.")
}

// gilLottery is a lottery with what its public answer needs beside the staff's.
type gilLottery struct {
	GilLottery
	festivalSlug, festivalStatus string
	winner                       *GilLotteryWinner
}

func toGilLottery(r *db.GetGilLotteryRow) gilLottery {
	return gilLottery{
		GilLottery: GilLottery{
			ID: r.ID, Title: r.Title, Description: r.Description, SignupInstructions: r.SignupInstructions,
			PayImage: r.PayImage, Image: r.Image, EntryMode: gillottery.NormalizeMode(r.EntryMode), SeedGil: r.SeedGil,
			TicketPrice: r.TicketPrice, MaxTickets: r.MaxTickets, MinGil: r.MinGil, MaxGil: r.MaxGil,
			WinnerPercent: r.WinnerPercent, HousePercent: r.HousePercent, AvailableFrom: r.AvailableFrom,
			AvailableTo: r.AvailableTo, Status: r.Status, WinnerEntryID: intPtr(r.WinnerEntryID),
			FestivalMapID: intPtr(r.FestivalMapID), FestivalMapName: r.FestivalMapName,
			OccupantID: intPtr(r.OccupantID), StallName: r.StallName, CreatedAt: r.CreatedAt,
		},
		festivalSlug: r.FestivalMapSlug, festivalStatus: r.FestivalMapStatus,
	}
}

// rules is what the lottery's rules read of it.
func (l GilLottery) rules() gillottery.Lottery {
	return gillottery.Lottery{
		Mode: l.EntryMode, SeedGil: l.SeedGil, TicketPrice: l.TicketPrice, MaxTickets: l.MaxTickets,
		MinGil: l.MinGil, MaxGil: l.MaxGil, WinnerPercent: l.WinnerPercent,
	}
}

// tally fills in the pot, its split and the counts from the lottery's entries.
func (l *GilLottery) tally(entries []gillottery.Entry) {
	r := l.rules()
	t := r.Tally(entries)
	l.EntryCount, l.Chances = t.Entries, t.Chances
	l.Pot = r.Pot(t.Paid)
	l.Prize, l.HouseCut = r.Split(l.Pot)
}

// name names its winner from the entry the winner column names, when there is one.
func (l *gilLottery) name(id int64, character, world string) {
	if l.WinnerEntryID == nil || *l.WinnerEntryID != id || character == "" {
		return
	}
	label := model.ParticipantLabel(character, world)
	l.WinnerName = &label
	l.winner = &GilLotteryWinner{CharacterName: character, World: world}
}

// availabilityWindow checks an open window as a save sends it (availableFrom and
// availableTo, a gil lottery's or a gpose booth's) and answers it as it is stored,
// either end nil for none, with what is wrong with it.
func availabilityWindow(fromIn, toIn *string) (from, to *string, problems []error) {
	for _, t := range []struct {
		field string
		in    *string
		out   **string
	}{{"availableFrom", fromIn, &from}, {"availableTo", toIn, &to}} {
		if t.in == nil {
			continue
		}
		n, err := store.NormalizeTime(*t.in)
		if err != nil {
			problems = append(problems, &huma.ErrorDetail{Location: "body." + t.field, Value: *t.in, Message: err.Error()})
			continue
		}
		if n != "" {
			*t.out = &n
		}
	}
	// The stored form sorts as text, to the second, so this compares the instants.
	if from != nil && to != nil && *to <= *from {
		problems = append(problems, &huma.ErrorDetail{Location: "body.availableTo", Value: *to,
			Message: "It must end after it starts."})
	}
	return from, to, problems
}

// running reports whether visitors may enter it now: open, and inside its window.
func (l GilLottery) running(now time.Time) bool {
	return l.Status == gillottery.StatusOpen && raffles.InWindow(deref(l.AvailableFrom), deref(l.AvailableTo), now)
}

// viewable reports whether anyone may see it now: a closed one (its winner) or one
// that is running. One not open yet stays hidden, so guessing its id reveals nothing.
func (l GilLottery) viewable(now time.Time) bool {
	return l.Status == gillottery.StatusClosed || l.running(now)
}

// public is the lottery as anyone sees it.
func (l gilLottery) public(now time.Time) PublicGilLottery {
	out := PublicGilLottery{
		ID: l.ID, Title: l.Title, Description: l.Description, SignupInstructions: l.SignupInstructions,
		PayImage: l.PayImage, Image: l.Image, EntryMode: l.EntryMode, SeedGil: l.SeedGil, TicketPrice: l.TicketPrice,
		MaxTickets: l.MaxTickets, MinGil: l.MinGil, MaxGil: l.MaxGil, WinnerPercent: l.WinnerPercent,
		HousePercent: l.HousePercent, AvailableFrom: l.AvailableFrom, AvailableTo: l.AvailableTo, Status: l.Status,
		Running: l.running(now), FestivalMapID: l.FestivalMapID, FestivalName: l.FestivalMapName,
		StallName: l.StallName, Pot: l.Pot, Prize: l.Prize, Chances: l.Chances,
	}
	if l.FestivalMapID != nil && festival.NormalizeMapStatus(l.festivalStatus) == festival.MapPublished {
		out.FestivalPath = mapPath(*l.FestivalMapID, l.festivalSlug)
	}
	// A pending winner isn't anyone's business until staff confirm them.
	if l.Status == gillottery.StatusClosed {
		out.Winner = l.winner
	}
	return out
}

func figures(e *db.GilLotteryEntry) gillottery.Entry {
	return gillottery.Entry{Tickets: e.Tickets, PaidTickets: e.PaidTickets, Gil: e.Gil, PaidGil: e.PaidGil}
}

func (l GilLottery) toEntry(e *db.GilLotteryEntry) GilLotteryEntry {
	r, f := l.rules(), figures(e)
	return GilLotteryEntry{
		ID: e.ID, LotteryID: e.LotteryID, CharacterName: e.CharacterName, World: e.World,
		Tickets: e.Tickets, PaidTickets: e.PaidTickets, Gil: e.Gil, PaidGil: e.PaidGil,
		PaidAmount: r.PaidGil(f), Due: r.Due(f), Chances: r.Chances(f), PaymentState: r.PaymentState(f),
		CreatedAt: e.CreatedAt,
	}
}

func (l GilLottery) standing(e *db.GilLotteryEntry) GilLotteryStanding {
	r, f := l.rules(), figures(e)
	return GilLotteryStanding{
		CharacterName: e.CharacterName, World: e.World, Tickets: e.Tickets, PaidTickets: e.PaidTickets,
		Gil: e.Gil, PaidGil: e.PaidGil, Due: r.Due(f), Chances: r.Chances(f), PaymentState: r.PaymentState(f),
	}
}

// loadGilLottery reads a lottery with its pot and its winner's name, or the 404.
func (h handlers) loadGilLottery(ctx context.Context, q *db.Queries, id int64) (gilLottery, error) {
	row, err := q.GetGilLottery(ctx, id)
	if errors.Is(err, sql.ErrNoRows) {
		return gilLottery{}, noSuchGilLottery()
	}
	if err != nil {
		return gilLottery{}, h.fail("read a gil lottery", err)
	}
	l := toGilLottery(row)
	entries, err := q.ListGilLotteryEntries(ctx, id)
	if err != nil {
		return gilLottery{}, h.fail("read a gil lottery's entries", err)
	}
	figs := make([]gillottery.Entry, 0, len(entries))
	for _, e := range entries {
		figs = append(figs, figures(e))
		l.name(e.ID, e.CharacterName, e.World)
	}
	l.tally(figs)
	return l, nil
}

// withTotals fills in each lottery's pot from its entries' figures, and its winner
// from the winner columns' entries.
func withTotals(list []gilLottery, figs map[int64][]gillottery.Entry, winners []*db.ListGilLotteryWinnerNamesRow) {
	for i := range list {
		l := &list[i]
		l.tally(figs[l.ID])
		for _, w := range winners {
			l.name(w.ID, w.CharacterName, w.World)
		}
	}
}

// loadGilLotteries reads every lottery with its pot and winner.
func (h handlers) loadGilLotteries(ctx context.Context, q *db.Queries) ([]gilLottery, error) {
	rows, err := q.ListGilLotteries(ctx)
	if err != nil {
		return nil, h.fail("list gil lotteries", err)
	}
	figs, err := q.ListGilLotteryEntryFigures(ctx)
	if err != nil {
		return nil, h.fail("total the gil lotteries", err)
	}
	winners, err := q.ListGilLotteryWinnerNames(ctx)
	if err != nil {
		return nil, h.fail("name the gil lotteries' winners", err)
	}
	byLottery := make(map[int64][]gillottery.Entry, len(rows))
	for _, f := range figs {
		byLottery[f.LotteryID] = append(byLottery[f.LotteryID], gillottery.Entry{
			Tickets: f.Tickets, PaidTickets: f.PaidTickets, Gil: f.Gil, PaidGil: f.PaidGil,
		})
	}
	list := make([]gilLottery, 0, len(rows))
	for _, r := range rows {
		list = append(list, toGilLottery((*db.GetGilLotteryRow)(r)))
	}
	withTotals(list, byLottery, winners)
	return list, nil
}

func (h handlers) listGilLotteries(ctx context.Context, _ *struct{}) (*gilLotteryListOutput, error) {
	list, err := h.loadGilLotteries(ctx, h.read())
	if err != nil {
		return nil, err
	}
	out := GilLotteryList{Lotteries: make([]GilLottery, 0, len(list))}
	for _, l := range list {
		out.Lotteries = append(out.Lotteries, l.GilLottery)
	}
	return &gilLotteryListOutput{Body: out}, nil
}

func (h handlers) listPublicGilLotteries(ctx context.Context, _ *struct{}) (*publicGilLotteryListOutput, error) {
	list, err := h.loadGilLotteries(ctx, h.read())
	if err != nil {
		return nil, err
	}
	now := time.Now().UTC()
	out := PublicGilLotteryList{Lotteries: []PublicGilLottery{}}
	for _, l := range list {
		if l.running(now) {
			out.Lotteries = append(out.Lotteries, l.public(now))
		}
	}
	return &publicGilLotteryListOutput{Body: out}, nil
}

// loadVisibleGilLottery reads a lottery anyone may see now, or the 404.
func (h handlers) loadVisibleGilLottery(ctx context.Context, id int64, now time.Time) (gilLottery, error) {
	l, err := h.loadGilLottery(ctx, h.read(), id)
	if err != nil {
		return gilLottery{}, err
	}
	if !l.viewable(now) {
		return gilLottery{}, noSuchGilLottery()
	}
	return l, nil
}

func (h handlers) getPublicGilLottery(ctx context.Context, in *gilLotteryIDInput) (*publicGilLotteryOutput, error) {
	now := time.Now().UTC()
	l, err := h.loadVisibleGilLottery(ctx, in.ID, now)
	if err != nil {
		return nil, err
	}
	return &publicGilLotteryOutput{Body: l.public(now)}, nil
}

func (h handlers) getGilLottery(ctx context.Context, in *gilLotteryIDInput) (*gilLotteryOutput, error) {
	l, err := h.loadGilLottery(ctx, h.read(), in.ID)
	if err != nil {
		return nil, err
	}
	return &gilLotteryOutput{Body: l.GilLottery}, nil
}

// gilLotteryColumns checks a lottery's fields that the schema can't, and puts them as
// they are stored: the amounts only its entry mode uses, the others zero.
func gilLotteryColumns(in GilLotteryInput) (db.CreateGilLotteryParams, error) {
	mode := gillottery.NormalizeMode(in.EntryMode)
	var problems []error
	if in.WinnerPercent+in.HousePercent != 100 {
		problems = append(problems, &huma.ErrorDetail{Location: "body.housePercent", Value: in.HousePercent,
			Message: fmt.Sprintf("The winner's and the house's shares must make 100%%; they make %d%%.", in.WinnerPercent+in.HousePercent)})
	}
	switch mode {
	case gillottery.ModeTicket:
		if in.TicketPrice < 1 {
			problems = append(problems, &huma.ErrorDetail{Location: "body.ticketPrice", Value: in.TicketPrice,
				Message: "A ticket must cost at least 1 gil."})
		}
	case gillottery.ModeSingle:
		if in.MaxGil > 0 && in.MaxGil < in.MinGil {
			problems = append(problems, &huma.ErrorDetail{Location: "body.maxGil", Value: in.MaxGil,
				Message: "The most gil an entry may be can't be less than the least."})
		}
	}
	from, to, bad := availabilityWindow(in.AvailableFrom, in.AvailableTo)
	problems = append(problems, bad...)
	if len(problems) > 0 {
		return db.CreateGilLotteryParams{}, huma.Error422UnprocessableEntity("The lottery can't be saved as it is.", problems...)
	}
	p := db.CreateGilLotteryParams{
		Title: strings.TrimSpace(in.Title), Description: in.Description, SignupInstructions: in.SignupInstructions,
		PayImage: strings.TrimSpace(in.PayImage), Image: strings.TrimSpace(in.Image), EntryMode: mode, SeedGil: in.SeedGil,
		WinnerPercent: in.WinnerPercent, HousePercent: in.HousePercent, AvailableFrom: from, AvailableTo: to,
		FestivalMapID: nullInt(in.FestivalMapID), OccupantID: nullInt(in.OccupantID),
	}
	if mode == gillottery.ModeTicket {
		p.TicketPrice, p.MaxTickets = in.TicketPrice, in.MaxTickets
	} else {
		p.MinGil, p.MaxGil = in.MinGil, in.MaxGil
	}
	return p, nil
}

func (h handlers) createGilLottery(ctx context.Context, in *gilLotteryCreateInput) (*gilLotteryCreatedOutput, error) {
	p, err := gilLotteryColumns(in.Body)
	if err != nil {
		return nil, err
	}
	if err := h.settleFestivalStall(ctx, &p.FestivalMapID, &p.OccupantID, "gil lottery"); err != nil {
		return nil, err
	}
	ctx = context.WithoutCancel(ctx)
	id, err := h.write().CreateGilLottery(ctx, p)
	if err != nil {
		return nil, h.fail("create a gil lottery", err)
	}
	l, err := h.loadGilLottery(ctx, h.read(), id)
	if err != nil {
		return nil, err
	}
	h.gilLotteryChanged(l)
	return &gilLotteryCreatedOutput{Status: http.StatusCreated, Body: l.GilLottery}, nil
}

func (h handlers) updateGilLottery(ctx context.Context, in *gilLotterySaveInput) (*gilLotteryOutput, error) {
	p, err := gilLotteryColumns(in.Body)
	if err != nil {
		return nil, err
	}
	if err := h.settleFestivalStall(ctx, &p.FestivalMapID, &p.OccupantID, "gil lottery"); err != nil {
		return nil, err
	}
	ctx = context.WithoutCancel(ctx)
	var before gilLottery
	err = h.transact(ctx, func(q *db.Queries) error {
		var err error
		if before, err = h.loadGilLottery(ctx, q, in.ID); err != nil {
			return err
		}
		// What was paid is counted in the entry mode's unit, at the ticket's price: a
		// change to either would make the paid entries add up to a different pot.
		if before.EntryCount > 0 && (p.EntryMode != before.EntryMode ||
			(p.EntryMode == gillottery.ModeTicket && p.TicketPrice != before.TicketPrice)) {
			return huma.Error409Conflict("This lottery has entries, so its entry type and ticket price can't change.")
		}
		_, err = q.UpdateGilLottery(ctx, db.UpdateGilLotteryParams{
			Title: p.Title, Description: p.Description, SignupInstructions: p.SignupInstructions, PayImage: p.PayImage,
			Image: p.Image, EntryMode: p.EntryMode, SeedGil: p.SeedGil, TicketPrice: p.TicketPrice, MaxTickets: p.MaxTickets,
			MinGil: p.MinGil, MaxGil: p.MaxGil, WinnerPercent: p.WinnerPercent, HousePercent: p.HousePercent,
			AvailableFrom: p.AvailableFrom, AvailableTo: p.AvailableTo, FestivalMapID: p.FestivalMapID,
			OccupantID: p.OccupantID, ID: in.ID,
		})
		return err
	})
	if err != nil {
		return nil, h.problemOr(err, "update a gil lottery")
	}
	l, err := h.loadGilLottery(ctx, h.read(), in.ID)
	if err != nil {
		return nil, err
	}
	h.gilLotteryChanged(l, before.FestivalMapID)
	return &gilLotteryOutput{Body: l.GilLottery}, nil
}

func (h handlers) deleteGilLottery(ctx context.Context, in *gilLotteryIDInput) (*struct{}, error) {
	ctx = context.WithoutCancel(ctx)
	l, err := h.loadGilLottery(ctx, h.read(), in.ID)
	if err != nil {
		return nil, err
	}
	n, err := h.write().DeleteGilLottery(ctx, in.ID)
	if err != nil {
		return nil, h.fail("delete a gil lottery", err)
	}
	if n == 0 {
		return nil, noSuchGilLottery()
	}
	h.gilLotteryGone(in.ID, l.FestivalMapID)
	return nil, nil
}

// setGilLotteryStatus closes or reopens a lottery and answers it.
func (h handlers) setGilLotteryStatus(ctx context.Context, id int64, status string) (*gilLotteryOutput, error) {
	ctx = context.WithoutCancel(ctx)
	n, err := h.write().SetGilLotteryStatus(ctx, db.SetGilLotteryStatusParams{Status: status, ID: id})
	if err != nil {
		return nil, h.fail("set a gil lottery's status", err)
	}
	if n == 0 {
		return nil, noSuchGilLottery()
	}
	l, err := h.loadGilLottery(ctx, h.read(), id)
	if err != nil {
		return nil, err
	}
	h.gilLotteryChanged(l)
	return &gilLotteryOutput{Body: l.GilLottery}, nil
}

func (h handlers) closeGilLottery(ctx context.Context, in *gilLotteryIDInput) (*gilLotteryOutput, error) {
	return h.setGilLotteryStatus(ctx, in.ID, gillottery.StatusClosed)
}

func (h handlers) reopenGilLottery(ctx context.Context, in *gilLotteryIDInput) (*gilLotteryOutput, error) {
	return h.setGilLotteryStatus(ctx, in.ID, gillottery.StatusOpen)
}

func (h handlers) listGilLotteryEntries(ctx context.Context, in *gilLotteryIDInput) (*gilLotteryEntryListOutput, error) {
	q := h.read()
	l, err := h.loadGilLottery(ctx, q, in.ID)
	if err != nil {
		return nil, err
	}
	rows, err := q.ListGilLotteryEntries(ctx, in.ID)
	if err != nil {
		return nil, h.fail("list a gil lottery's entries", err)
	}
	out := GilLotteryEntryList{Entries: make([]GilLotteryEntry, 0, len(rows))}
	for _, e := range rows {
		out.Entries = append(out.Entries, l.toEntry(e))
	}
	return &gilLotteryEntryListOutput{Body: out}, nil
}

// addition is what a sign-up or a staff entry adds, in the lottery's unit: tickets, or
// gil in single mode. Below 1 is a 422 naming the field the mode reads.
func addition(l GilLottery, tickets, gil int64) (int64, error) {
	if l.EntryMode == gillottery.ModeSingle {
		if gil < 1 {
			return 0, huma.Error422UnprocessableEntity("Say how much gil to enter.", &huma.ErrorDetail{
				Location: "body.gil", Value: gil, Message: "Enter at least 1 gil."})
		}
		return gil, nil
	}
	if tickets < 1 {
		return 0, huma.Error422UnprocessableEntity("Say how many tickets to enter.", &huma.ErrorDetail{
			Location: "body.tickets", Value: tickets, Message: "Enter at least 1 ticket."})
	}
	return tickets, nil
}

// errOverCap and errUnderMinimum end an entry transaction: the addition doesn't fit.
var (
	errOverCap      = errors.New("over the cap")
	errUnderMinimum = errors.New("under the minimum")
)

// addToEntry adds to a character's entry in a lottery, making the entry if it has
// none, inside the transaction q is bound to, so two additions for one character can't
// both pass a stale count. It answers the entry, what it held before, and whether the
// entry is new.
func addToEntry(ctx context.Context, q *db.Queries, l GilLottery, name, world string, add int64) (entry *db.GilLotteryEntry, held int64, created bool, err error) {
	found, err := q.FindGilLotteryEntry(ctx, db.FindGilLotteryEntryParams{LotteryID: l.ID, CharacterName: name, World: world})
	switch {
	case errors.Is(err, sql.ErrNoRows):
		created = true
	case err != nil:
		return nil, 0, false, err
	default:
		held = found.Tickets
		if l.EntryMode == gillottery.ModeSingle {
			held = found.Gil
		}
	}
	switch l.rules().CheckAddition(held, add) {
	case gillottery.OverCap:
		return nil, held, created, errOverCap
	case gillottery.UnderMinimum:
		return nil, held, created, errUnderMinimum
	}
	var tickets, gil int64
	if l.EntryMode == gillottery.ModeSingle {
		gil = add
	} else {
		tickets = add
	}
	if created {
		entry, err = q.CreateGilLotteryEntry(ctx, db.CreateGilLotteryEntryParams{
			LotteryID: l.ID, CharacterName: name, World: world, Tickets: tickets, Gil: gil,
		})
		return entry, 0, true, err
	}
	if err := q.AddToGilLotteryEntry(ctx, db.AddToGilLotteryEntryParams{Tickets: tickets, Gil: gil, ID: found.ID}); err != nil {
		return nil, 0, false, err
	}
	entry, err = q.GetGilLotteryEntry(ctx, found.ID)
	return entry, held, false, err
}

// additionRefused is the answer to an addition that doesn't fit; who is "You" or "They".
func additionRefused(err error, l GilLottery, who string, held int64) error {
	r := l.rules()
	single := l.EntryMode == gillottery.ModeSingle
	if errors.Is(err, errUnderMinimum) {
		field := "body.tickets"
		msg := "Enter at least 1 ticket."
		if single {
			field, msg = "body.gil", fmt.Sprintf("An entry must be at least %s gil.", tearooms.FormatGil(max(l.MinGil, 1)))
		}
		return huma.Error422UnprocessableEntity(msg, &huma.ErrorDetail{Location: field, Message: msg})
	}
	if single {
		if held > 0 {
			return huma.Error409Conflict(fmt.Sprintf("That would pass the most one entry may be: %s gil. %s have entered %s.",
				tearooms.FormatGil(r.GilCap()), who, tearooms.FormatGil(held)))
		}
		return huma.Error409Conflict(fmt.Sprintf("An entry may be at most %s gil.", tearooms.FormatGil(r.GilCap())))
	}
	if held > 0 {
		return huma.Error409Conflict(fmt.Sprintf("That would pass the most tickets one person may hold: %d. %s hold %d.",
			r.TicketCap(), who, held))
	}
	return huma.Error409Conflict(fmt.Sprintf("One person may hold at most %d tickets.", r.TicketCap()))
}

func (h handlers) addGilLotteryEntry(ctx context.Context, in *gilLotteryEntryAddInput) (*gilLotteryEntryAddedOutput, error) {
	l, err := h.loadGilLottery(ctx, h.read(), in.ID)
	if err != nil {
		return nil, err
	}
	if l.Status != gillottery.StatusOpen {
		return nil, gilLotteryClosed()
	}
	add, err := addition(l.GilLottery, in.Body.Tickets, in.Body.Gil)
	if err != nil {
		return nil, err
	}
	name, world := strings.TrimSpace(in.Body.CharacterName), strings.TrimSpace(in.Body.World)

	// The addition and its payment are one write: a client that goes away between them
	// can't leave a paid-for entry recorded unpaid.
	ctx = context.WithoutCancel(ctx)
	var entry *db.GilLotteryEntry
	var held int64
	var created bool
	err = h.transact(ctx, func(q *db.Queries) error {
		var err error
		if entry, held, created, err = addToEntry(ctx, q, l.GilLottery, name, world, add); err != nil || !in.Body.Paid {
			return err
		}
		// What was just added is outstanding by definition, so this always applies.
		if _, err := q.SettleGilLotteryEntry(ctx, entry.ID); err != nil {
			return err
		}
		entry, err = q.GetGilLotteryEntry(ctx, entry.ID)
		return err
	})
	if errors.Is(err, errOverCap) || errors.Is(err, errUnderMinimum) {
		return nil, additionRefused(err, l.GilLottery, "They", held)
	}
	if err != nil {
		return nil, h.fail("add a gil lottery entry", err)
	}
	if in.Body.Paid {
		h.refreshGilLottery(ctx, in.ID)
	}
	status := http.StatusOK
	if created {
		status = http.StatusCreated
	}
	return &gilLotteryEntryAddedOutput{Status: status, Body: l.toEntry(entry)}, nil
}

// openLotteryOfEntry reads the open lottery an entry belongs to, or the 404 (an entry
// of another lottery can't be reached by pairing its id with any lottery's) or the 409
// for a closed one, whose pot is settled.
func (h handlers) openLotteryOfEntry(ctx context.Context, lotteryID, entryID int64) (gilLottery, error) {
	q := h.read()
	l, err := h.loadGilLottery(ctx, q, lotteryID)
	if err != nil {
		return gilLottery{}, err
	}
	e, err := q.GetGilLotteryEntry(ctx, entryID)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && e.LotteryID != lotteryID) {
		return gilLottery{}, noSuchGilLotteryEntry()
	}
	if err != nil {
		return gilLottery{}, h.fail("read a gil lottery entry", err)
	}
	if l.Status != gillottery.StatusOpen {
		return gilLottery{}, gilLotteryClosed()
	}
	return l, nil
}

// rereadEntry answers an entry after a write to it.
func (h handlers) rereadEntry(ctx context.Context, l GilLottery, entryID int64, what string) (*gilLotteryEntryOutput, error) {
	e, err := h.read().GetGilLotteryEntry(ctx, entryID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, noSuchGilLotteryEntry()
	}
	if err != nil {
		return nil, h.fail(what, err)
	}
	h.refreshGilLottery(ctx, l.ID)
	return &gilLotteryEntryOutput{Body: l.toEntry(e)}, nil
}

func (h handlers) settleGilLotteryEntry(ctx context.Context, in *gilLotterySettleInput) (*gilLotteryEntryOutput, error) {
	l, err := h.openLotteryOfEntry(ctx, in.ID, in.EntryID)
	if err != nil {
		return nil, err
	}
	ctx = context.WithoutCancel(ctx)
	q := h.write()
	// A statement that pays nothing (already paid) is no error: the entry read back is
	// the payment that stuck.
	if in.Body.Paid == nil {
		_, err = q.SettleGilLotteryEntry(ctx, in.EntryID)
	} else {
		_, err = q.SettleGilLotteryEntryTo(ctx, db.SettleGilLotteryEntryToParams{
			Tickets: *in.Body.Paid, Gil: *in.Body.Paid, ID: in.EntryID,
		})
	}
	if err != nil {
		return nil, h.fail("settle a gil lottery entry", err)
	}
	return h.rereadEntry(ctx, l.GilLottery, in.EntryID, "read a settled gil lottery entry")
}

func (h handlers) unsettleGilLotteryEntry(ctx context.Context, in *gilLotteryEntryIDInput) (*gilLotteryEntryOutput, error) {
	l, err := h.openLotteryOfEntry(ctx, in.ID, in.EntryID)
	if err != nil {
		return nil, err
	}
	ctx = context.WithoutCancel(ctx)
	if _, err := h.write().ClearGilLotteryEntryPayment(ctx, in.EntryID); err != nil {
		return nil, h.fail("clear a gil lottery entry's payment", err)
	}
	return h.rereadEntry(ctx, l.GilLottery, in.EntryID, "read an unsettled gil lottery entry")
}

func (h handlers) deleteGilLotteryEntry(ctx context.Context, in *gilLotteryEntryIDInput) (*struct{}, error) {
	if _, err := h.openLotteryOfEntry(ctx, in.ID, in.EntryID); err != nil {
		return nil, err
	}
	ctx = context.WithoutCancel(ctx)
	// The winner column is not an enforced foreign key, so the lottery is cleared of the
	// entry in the same transaction; staff can then pick again.
	err := h.transact(ctx, func(q *db.Queries) error {
		if err := q.ClearGilLotteryWinnerIfEntry(ctx, sql.NullInt64{Int64: in.EntryID, Valid: true}); err != nil {
			return err
		}
		_, err := q.DeleteGilLotteryEntry(ctx, in.EntryID)
		return err
	})
	if err != nil {
		return nil, h.fail("delete a gil lottery entry", err)
	}
	h.refreshGilLottery(ctx, in.ID)
	return nil, nil
}

// drawGilLotteryWinner draws an entry of a lottery, leaving out the entry skip (0 for
// none), each in proportion to its chances. It answers nil when nothing has a chance.
func drawGilLotteryWinner(ctx context.Context, q *db.Queries, l GilLottery, skip int64) (*db.GilLotteryEntry, error) {
	entries, err := q.ListGilLotteryEntries(ctx, l.ID)
	if err != nil {
		return nil, err
	}
	r := l.rules()
	weights := make([]int64, len(entries))
	for i, e := range entries {
		if e.ID != skip {
			weights[i] = r.Chances(figures(e))
		}
	}
	if i := raffles.Pick(weights, random.IntN); i >= 0 {
		return entries[i], nil
	}
	return nil, nil
}

func nothingPaidToDraw() error {
	return huma.Error409Conflict("There are no paid entries to pick from.")
}

func (h handlers) pickGilLotteryWinner(ctx context.Context, in *gilLotteryIDInput) (*gilLotteryEntryOutput, error) {
	l, err := h.loadGilLottery(ctx, h.read(), in.ID)
	if err != nil {
		return nil, err
	}
	switch {
	case l.Status != gillottery.StatusOpen:
		return nil, huma.Error409Conflict("This lottery is closed. Reopen it to pick a winner.")
	case l.WinnerEntryID != nil:
		return nil, huma.Error409Conflict("A winner is already picked. Confirm them, or pick another.")
	}
	winner, err := drawGilLotteryWinner(ctx, h.read(), l.GilLottery, 0)
	if err != nil {
		return nil, h.fail("draw a gil lottery winner", err)
	}
	if winner == nil {
		return nil, nothingPaidToDraw()
	}
	n, err := h.write().PickGilLotteryWinner(context.WithoutCancel(ctx), db.PickGilLotteryWinnerParams{
		WinnerEntryID: sql.NullInt64{Int64: winner.ID, Valid: true}, ID: in.ID,
	})
	if err != nil {
		return nil, h.fail("record a gil lottery winner", err)
	}
	if n == 0 {
		return nil, huma.Error409Conflict("A winner is already picked. Confirm them, or pick another.")
	}
	return &gilLotteryEntryOutput{Body: l.toEntry(winner)}, nil
}

func (h handlers) pickAnotherGilLotteryWinner(ctx context.Context, in *gilLotteryChoiceInput) (*gilLotteryEntryOutput, error) {
	// Clearing the pick and making the next go together, detached: stopping between them
	// would leave the lottery with its winner cleared and none drawn.
	ctx = context.WithoutCancel(ctx)
	var winner *db.GilLotteryEntry
	var l gilLottery
	err := h.transact(ctx, func(q *db.Queries) error {
		var err error
		if l, err = h.loadGilLottery(ctx, q, in.ID); err != nil {
			return err
		}
		if l.Status != gillottery.StatusOpen {
			return huma.Error409Conflict("This lottery is closed. Reopen it to pick a winner.")
		}
		if l.WinnerEntryID == nil || *l.WinnerEntryID != in.Body.Replaces {
			return errPendingChanged
		}
		if err := q.ClearGilLotteryWinner(ctx, in.ID); err != nil {
			return err
		}
		if winner, err = drawGilLotteryWinner(ctx, q, l.GilLottery, in.Body.Replaces); err != nil || winner == nil {
			// Nothing else to draw leaves the winner cleared, which commits.
			return err
		}
		_, err = q.PickGilLotteryWinner(ctx, db.PickGilLotteryWinnerParams{
			WinnerEntryID: sql.NullInt64{Int64: winner.ID, Valid: true}, ID: in.ID,
		})
		return err
	})
	var problem huma.StatusError
	switch {
	case errors.Is(err, errPendingChanged):
		return nil, pendingChanged()
	case errors.As(err, &problem):
		return nil, err
	case err != nil:
		return nil, h.fail("draw another gil lottery winner", err)
	case winner == nil:
		return nil, huma.Error409Conflict("There is no other paid entry to pick from; the lottery has no pending winner.")
	}
	return &gilLotteryEntryOutput{Body: l.toEntry(winner)}, nil
}

func (h handlers) verifyGilLotteryWinner(ctx context.Context, in *gilLotteryConfirmInput) (*gilLotteryOutput, error) {
	l, err := h.loadGilLottery(ctx, h.read(), in.ID)
	if err != nil {
		return nil, err
	}
	switch {
	case l.Status != gillottery.StatusOpen:
		return nil, huma.Error409Conflict("This lottery is already closed.")
	case l.WinnerEntryID == nil:
		return nil, huma.Error409Conflict("No winner is picked to confirm.")
	case *l.WinnerEntryID != in.Body.WinnerEntryID:
		return nil, pendingChanged()
	}
	return h.setGilLotteryStatus(ctx, in.ID, gillottery.StatusClosed)
}

func (h handlers) enterGilLottery(ctx context.Context, in *gilLotteryEnterRequest) (*gilLotteryEnterOutput, error) {
	ip := requestOf(ctx).IP
	if wait := retryAfter(h.GilLotteryEntryLimit, ip); wait > 0 {
		h.Logger.Warn("gil lottery entry held back", "ip", ip)
		return nil, tooMany(wait, "Too many entries from here. Try again later.")
	}
	// Every try counts, taken in or not, so nobody can flood a lottery's entries.
	if h.GilLotteryEntryLimit != nil {
		h.GilLotteryEntryLimit.Fail(ip)
	}
	if !h.turnstile(ctx, in.Body.TurnstileToken, ip) {
		h.Logger.Warn("turnstile check failed", "ip", ip, "where", "gil lottery entry")
		return nil, huma.Error403Forbidden("The bot check didn't pass. Complete it and try again.")
	}
	now := time.Now().UTC()
	l, err := h.loadGilLottery(ctx, h.read(), in.ID)
	if err != nil {
		return nil, err
	}
	if !l.running(now) {
		// One not open yet is hidden, as get-public-gil-lottery hides it.
		if from, ok := raffles.ParseTime(deref(l.AvailableFrom)); ok && now.Before(from) && l.Status == gillottery.StatusOpen {
			return nil, noSuchGilLottery()
		}
		return nil, huma.Error409Conflict("This lottery is no longer taking entries.")
	}
	add, err := addition(l.GilLottery, in.Body.Tickets, in.Body.Gil)
	if err != nil {
		return nil, err
	}
	name, world := strings.TrimSpace(in.Body.CharacterName), strings.TrimSpace(in.Body.World)
	ctx = context.WithoutCancel(ctx)
	var entry *db.GilLotteryEntry
	var held int64
	var created bool
	err = h.transact(ctx, func(q *db.Queries) error {
		var err error
		entry, held, created, err = addToEntry(ctx, q, l.GilLottery, name, world, add)
		return err
	})
	if errors.Is(err, errOverCap) || errors.Is(err, errUnderMinimum) {
		return nil, additionRefused(err, l.GilLottery, "You", held)
	}
	if err != nil {
		return nil, h.fail("record a gil lottery entry", err)
	}
	out := GilLotteryEnterResult{
		Message: "Added to your entry", Entry: l.standing(entry), SignupInstructions: l.SignupInstructions,
	}
	status := http.StatusOK
	if created {
		out.Message, status = "Signed up successfully", http.StatusCreated
	}
	// The server's write middleware leaves the public sign-up out, so tell the page. The
	// pot hasn't changed: nothing is paid yet.
	ResourceChanged(h.Live, "gil-lotteries")
	return &gilLotteryEnterOutput{Status: status, Body: out}, nil
}

func (h handlers) lookUpGilLotteryEntry(ctx context.Context, in *gilLotteryLookupRequest) (*gilLotteryLookupOutput, error) {
	ip := requestOf(ctx).IP
	if wait := retryAfter(h.GilLotteryLookupLimit, ip); wait > 0 {
		h.Logger.Warn("gil lottery lookup held back", "ip", ip)
		return nil, tooMany(wait, "Too many requests. Please try again in a few minutes.")
	}
	if h.GilLotteryLookupLimit != nil {
		h.GilLotteryLookupLimit.Fail(ip)
	}
	l, err := h.loadVisibleGilLottery(ctx, in.ID, time.Now().UTC())
	if err != nil {
		return nil, err
	}
	name, world := strings.TrimSpace(in.Body.CharacterName), strings.TrimSpace(in.Body.World)
	out := GilLotteryLookup{}
	e, err := h.read().FindGilLotteryEntry(ctx, db.FindGilLotteryEntryParams{LotteryID: in.ID, CharacterName: name, World: world})
	switch {
	case err == nil:
		s := l.standing(e)
		out.Entry = &s
	case !errors.Is(err, sql.ErrNoRows):
		return nil, h.fail("look up a gil lottery entry", err)
	}
	return &gilLotteryLookupOutput{Body: out}, nil
}

// -- The festival dashboard -------------------------------------------------------------

// FestivalGilLottery is a lottery filed under the festival, with the visitor's standing in it.
type FestivalGilLottery struct {
	Lottery  PublicGilLottery    `json:"lottery" doc:"The lottery."`
	Entry    *GilLotteryStanding `json:"entry" doc:"The visitor's own entry, on their whole name and world; null when they have none."`
	IsWinner bool                `json:"isWinner" doc:"Whether the visitor is its confirmed winner."`
}

// dashboardGilLotteries lists the festival's lotteries a visitor may see, each with the
// visitor's own entry when a name is known.
func (h handlers) dashboardGilLotteries(ctx context.Context, q *db.Queries, mapID int64, name, world string, now time.Time) ([]FestivalGilLottery, error) {
	festivalID := sql.NullInt64{Int64: mapID, Valid: true}
	rows, err := q.ListFestivalGilLotteries(ctx, festivalID)
	if err != nil {
		return nil, h.fail("list a festival's gil lotteries", err)
	}
	figs, err := q.ListFestivalGilLotteryEntryFigures(ctx, festivalID)
	if err != nil {
		return nil, h.fail("total a festival's gil lotteries", err)
	}
	winners, err := q.ListGilLotteryWinnerNames(ctx)
	if err != nil {
		return nil, h.fail("name a festival's gil lottery winners", err)
	}
	byLottery := make(map[int64][]gillottery.Entry, len(rows))
	for _, f := range figs {
		byLottery[f.LotteryID] = append(byLottery[f.LotteryID], gillottery.Entry{
			Tickets: f.Tickets, PaidTickets: f.PaidTickets, Gil: f.Gil, PaidGil: f.PaidGil,
		})
	}
	list := make([]gilLottery, 0, len(rows))
	for _, r := range rows {
		list = append(list, toGilLottery((*db.GetGilLotteryRow)(r)))
	}
	withTotals(list, byLottery, winners)
	mine := map[int64]*db.GilLotteryEntry{}
	if name != "" && world != "" {
		entries, err := q.ListFestivalGilLotteryEntriesFor(ctx, db.ListFestivalGilLotteryEntriesForParams{
			MapID: festivalID, Name: name, World: world,
		})
		if err != nil {
			return nil, h.fail("read a visitor's gil lottery entries", err)
		}
		for _, e := range entries {
			mine[e.LotteryID] = e
		}
	}
	out := make([]FestivalGilLottery, 0, len(list))
	for _, l := range list {
		if !l.viewable(now) {
			continue
		}
		fl := FestivalGilLottery{Lottery: l.public(now)}
		if e, found := mine[l.ID]; found {
			s := l.standing(e)
			fl.Entry = &s
		}
		if w := fl.Lottery.Winner; w != nil && name != "" {
			fl.IsWinner = strings.EqualFold(w.CharacterName, name) && strings.EqualFold(w.World, world)
		}
		out = append(out, fl)
	}
	return out, nil
}

// -- Live ---------------------------------------------------------------------------------

// GilLotteryPayload is a lottery as the public sees it now.
type GilLotteryPayload struct {
	ID      int64             `json:"id" doc:"The lottery's id."`
	Lottery *PublicGilLottery `json:"lottery" doc:"The lottery as get-public-gil-lottery answers it now; null when nobody may see it any more (deleted, or moved out of its window)."`
}

// GilLotteryEvent says a lottery changed where the public can see it: its pot, its
// details, its status or its confirmed winner. It carries the lottery, so a page
// following it needn't read it again; a visitor's own entry is read with
// look-up-gil-lottery-entry.
type GilLotteryEvent struct {
	live.Envelope
	Payload GilLotteryPayload `json:"payload" doc:"The lottery."`
}

// Name is the event's type.
func (GilLotteryEvent) Name() string { return "gil_lottery" }

// festivalTopic is the topic a festival's dashboard follows.
func festivalTopic(mapID int64) string { return "festival:" + strconv.FormatInt(mapID, 10) }

// gilLotteryTopic is the topic a lottery's page follows.
func gilLotteryTopic(id int64) string { return "gil-lottery:" + strconv.FormatInt(id, 10) }

// gilLotteryAudience is the lottery's page and the dashboards of the festivals named.
func gilLotteryAudience(id int64, festivals ...*int64) live.Audience {
	to := live.Audience{Topics: []string{gilLotteryTopic(id)}}
	for _, f := range festivals {
		if f != nil && !slices.Contains(to.Topics, festivalTopic(*f)) {
			to.Topics = append(to.Topics, festivalTopic(*f))
		}
	}
	return to
}

// gilLotteryChanged tells the public pages following l what it looks like now: its own
// page and its festival's dashboard, and the dashboards of the festivals it was filed
// under before.
func (h handlers) gilLotteryChanged(l gilLottery, before ...*int64) {
	to := gilLotteryAudience(l.ID, append(before, l.FestivalMapID)...)
	if h.Live == nil || !h.Live.Hearing(to) {
		return
	}
	payload := GilLotteryPayload{ID: l.ID}
	now := time.Now().UTC()
	if l.viewable(now) {
		pub := l.public(now)
		payload.Lottery = &pub
	}
	h.publish(&GilLotteryEvent{Payload: payload}, to)
}

// gilLotteryGone tells the pages following a deleted lottery that it is gone.
func (h handlers) gilLotteryGone(id int64, festivalID *int64) {
	h.publish(&GilLotteryEvent{Payload: GilLotteryPayload{ID: id}}, gilLotteryAudience(id, festivalID))
}

// refreshGilLottery reads a lottery again after a write to its entries and tells the
// public pages following it; a read that fails only leaves them a moment behind.
func (h handlers) refreshGilLottery(ctx context.Context, id int64) {
	if h.Live == nil {
		return
	}
	l, err := h.loadGilLottery(ctx, h.read(), id)
	if err != nil {
		return
	}
	h.gilLotteryChanged(l)
}
