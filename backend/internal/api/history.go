package api

import (
	"context"
	"net/http"
	"strings"

	"github.com/danielgtaylor/huma/v2"

	"app-suite/internal/audit"
	"app-suite/internal/db"
)

// The history of who changed accounts, permissions and settings, which only an admin
// reads. Every operation that makes such a change writes its entry through recorded, in
// the same transaction, so a change can't land without one; only OneDrive's connection,
// which its service writes, is recorded just after. Nothing here edits or deletes an
// entry.

// HistoryEntry is one change someone made.
type HistoryEntry struct {
	ID      int64           `json:"id" doc:"The entry's id."`
	At      string          `json:"at" doc:"When the change was made, RFC 3339 in UTC."`
	By      string          `json:"by" doc:"Who made it, by the username they had then; empty for the server's own command line."`
	ByToken bool            `json:"byToken" doc:"Whether it was made with the account's access token instead of a sign-in."`
	Action  string          `json:"action" enum:"account-made,account-changed,account-deleted,password-changed,passkey-added,passkey-removed,token-made,token-revoked,discord-link-made,discord-linked,discord-unlinked,settings-changed,integrations-changed,webhook-changed,onedrive-connected,onedrive-disconnected" doc:"What was done."`
	Subject string          `json:"subject" doc:"What it was done to: an account's username then, or the page a webhook belongs to. Empty when the action says it all."`
	Changes []HistoryChange `json:"changes" nullable:"false" doc:"The fields that changed, by name."`
}

// HistoryChange is one field's value before and after a change.
type HistoryChange struct {
	Field  string `json:"field" doc:"The field's name, as the API names it."`
	Before string `json:"before" doc:"Its value before, as text. A secret says only whether it was set."`
	After  string `json:"after" doc:"Its value after, as text. A secret says only whether it was set or replaced."`
}

// HistoryPage is a page of the history.
type HistoryPage struct {
	Entries []HistoryEntry `json:"entries" nullable:"false" doc:"The page's entries, newest first."`
	Total   int64          `json:"total" doc:"How many entries the whole history holds."`
	Page    int64          `json:"page" doc:"The page's number, from 1."`
	PerPage int64          `json:"perPage" doc:"The most entries a page holds."`
}

type historyInput struct {
	Page    int64 `query:"page" default:"1" minimum:"1" maximum:"1000000" doc:"Which page, from 1. A page past the end is empty, with the history's total."`
	PerPage int64 `query:"perPage" default:"25" minimum:"1" maximum:"200" doc:"The most entries a page holds."`
}

type historyOutput struct{ Body HistoryPage }

func (h handlers) registerHistory(api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID: "list-history", Method: http.MethodGet, Path: "/history",
		Summary:     "Who changed accounts, permissions and settings",
		Description: "An admin's alone. An entry is never changed or deleted, and no secret's value is in one.",
		Tags:        []string{"System"}, Security: secured, Middlewares: huma.Middlewares{h.admin(api)},
		Errors: []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusUnprocessableEntity},
	}, h.listHistory)
}

func (h handlers) listHistory(ctx context.Context, in *historyInput) (*historyOutput, error) {
	q := h.read()
	total, err := q.CountHistory(ctx)
	if err != nil {
		return nil, h.fail("count the history", err)
	}
	rows, err := q.ListHistory(ctx, db.ListHistoryParams{PageSize: in.PerPage, Skip: (in.Page - 1) * in.PerPage})
	if err != nil {
		return nil, h.fail("list the history", err)
	}
	out := HistoryPage{Entries: make([]HistoryEntry, 0, len(rows)), Total: total, Page: in.Page, PerPage: in.PerPage}
	for _, r := range rows {
		entry := HistoryEntry{
			ID: r.ID, At: r.At, By: r.ByName, ByToken: r.ByToken == 1, Action: r.Action, Subject: r.Subject,
			Changes: []HistoryChange{},
		}
		for _, c := range audit.Changes(r.Changes) {
			entry.Changes = append(entry.Changes, HistoryChange(c))
		}
		out.Entries = append(out.Entries, entry)
	}
	return &historyOutput{Body: out}, nil
}

// recorded runs f in one write transaction with the history entry it answers, made by
// the caller unless the entry names someone, and tells the History page. An entry with
// no action is a change that changed nothing, which isn't kept.
func (h handlers) recorded(ctx context.Context, f func(*db.Queries) (audit.Entry, error)) error {
	kept := false
	err := h.transact(ctx, func(q *db.Queries) error {
		entry, err := f(q)
		if err != nil || entry.Action == "" {
			return err
		}
		if u := Who(ctx); u != nil && entry.By == (audit.Actor{}) {
			entry.By = audit.Actor{Name: u.Username, ByToken: requestOf(ctx).ByToken}
		}
		kept = true
		return audit.Record(ctx, q, entry)
	})
	if err == nil && kept {
		ResourceChanged(h.Live, "history")
	}
	return err
}

// setSecret saves the secret plain as the setting key, "" to clear it, and records it as
// entry, its one field named field.
func (h handlers) setSecret(ctx context.Context, key, field, plain string, entry audit.Entry) error {
	plain = strings.TrimSpace(plain)
	before, err := h.secretSetting(ctx, key)
	if err != nil {
		return err
	}
	ctx = context.WithoutCancel(ctx)
	return h.recorded(ctx, func(q *db.Queries) (audit.Entry, error) {
		if err := h.setSecretSetting(ctx, q, key, plain); err != nil {
			return audit.Entry{}, err
		}
		change, changed := audit.Secret(field, before, plain)
		if !changed {
			return audit.Entry{}, nil
		}
		entry.Changes = []audit.Change{change}
		return entry, nil
	})
}
