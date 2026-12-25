package api

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"

	"github.com/danielgtaylor/huma/v2"

	"app-suite/internal/audit"
	"app-suite/internal/auth"
	"app-suite/internal/db"
	"app-suite/internal/model"
	"app-suite/internal/permissions"
)

// The Users page: an admin's alone. An owner, named in the server's config (Deps.Owner),
// is kept: nobody renames, deactivates, demotes or deletes it here, or sets its
// password, which it changes itself (or the host's `app-suite admin` resets), or links
// or unlinks its Discord account but itself. Its permissions may be edited, harmlessly,
// since an admin holds every one. An admin doesn't deactivate, demote or delete itself
// either, so the last admin can't lock everyone out by a slip.
//
// Changing or deleting an account takes the browser's sign-in (h.session): an admin's
// access token, made for a script or the plugin, can't reset a password or make an admin,
// so a leaked one doesn't hand over the site.

var userTags = []string{"Users"}

// User is an account as the Users page manages it.
type User struct {
	Account
	IsActive    bool            `json:"isActive" doc:"Whether it may sign in. A new account waits for an admin to activate it."`
	CreatedAt   *string         `json:"createdAt" nullable:"true" doc:"When it was made, RFC 3339 in UTC."`
	LastLoginAt *string         `json:"lastLoginAt" nullable:"true" doc:"When it last signed in, RFC 3339 in UTC, or null for never."`
	Discord     *DiscordAccount `json:"discord" doc:"The Discord account it signs in with, or null when none is linked."`
}

// UserList is every account.
type UserList struct {
	Users []User `json:"users" nullable:"false" doc:"Every account, by username."`
}

// UserChanges is what an admin changes on an account: only what is sent.
type UserChanges struct {
	Username    *string  `json:"username,omitempty" minLength:"1" maxLength:"32" pattern:"[\\p{L}\\p{N}\\p{P}\\p{S}]" patternDescription:"more than spaces" doc:"A new username. Its sessions, token, passkeys and Discord account carry on."`
	IsActive    *bool    `json:"isActive,omitempty" doc:"Whether it may sign in."`
	IsAdmin     *bool    `json:"isAdmin,omitempty" doc:"Whether it is an admin."`
	Permissions []string `json:"permissions,omitempty" nullable:"false" maxItems:"100" doc:"Its page permissions, replacing what it holds (an empty list takes them all away)."`
	Password    *string  `json:"password,omitempty" minLength:"8" maxLength:"1024" doc:"A new password, at least 8 characters. Signs out its sessions, revokes its token, and removes its passkeys, its Discord link and any link waiting to add one, so only the new password signs in."`
}

type userOutput struct{ Body User }

type userListOutput struct{ Body UserList }

type userIDInput struct {
	ID int64 `path:"id" doc:"The account's id."`
}

type updateUserInput struct {
	ID   int64 `path:"id" doc:"The account's id."`
	Body UserChanges
}

func (h handlers) registerUsers(api huma.API) {
	admin := huma.Middlewares{h.admin(api)}
	adminSession := huma.Middlewares{h.admin(api), h.session(api)}
	huma.Register(api, huma.Operation{
		OperationID: "list-users", Method: http.MethodGet, Path: "/users",
		Summary: "Every account", Tags: userTags, Security: secured, Middlewares: admin,
	}, h.listUsers)
	huma.Register(api, huma.Operation{
		OperationID: "update-user", Method: http.MethodPatch, Path: "/users/{id}",
		Summary: "Change an account", Tags: userTags, Security: secured, Middlewares: adminSession,
		Description: "A username another account has, or an owner's, is refused (409). An owner's username, active " +
			"flag, admin role and password aren't changed here (403), nor does an admin deactivate or demote itself (403). Needs the site's sign-in: an access token is refused (403).",
		Errors: []int{http.StatusForbidden, http.StatusNotFound, http.StatusConflict},
	}, h.updateUser)
	huma.Register(api, huma.Operation{
		OperationID: "delete-user", Method: http.MethodDelete, Path: "/users/{id}",
		Summary: "Delete an account", Tags: userTags, DefaultStatus: http.StatusNoContent,
		Description: "An owner, or the admin's own account, is never deleted (403). Needs the site's sign-in: " +
			"an access token is refused (403).",
		Security: secured, Middlewares: adminSession,
		Errors: []int{http.StatusForbidden, http.StatusNotFound},
	}, h.deleteUser)
}

func (h handlers) listUsers(ctx context.Context, _ *struct{}) (*userListOutput, error) {
	rows, err := h.read().ListUsers(ctx)
	if err != nil {
		return nil, h.fail("list accounts", err)
	}
	links, err := h.discordLinks(ctx)
	if err != nil {
		return nil, h.fail("list Discord links", err)
	}
	out := UserList{Users: make([]User, 0, len(rows))}
	for _, r := range rows {
		u, err := auth.Row(*r).User()
		if err != nil {
			return nil, h.fail("read an account", err)
		}
		out.Users = append(out.Users, h.userOf(u, r.CreatedAt, r.LastLoginAt, links[u.ID]))
	}
	return &userListOutput{Body: out}, nil
}

func (h handlers) updateUser(ctx context.Context, in *updateUserInput) (*userOutput, error) {
	target, err := h.user(ctx, in.ID)
	if err != nil {
		return nil, err
	}
	change := in.Body
	if err := h.checkUserChanges(ctx, target, change); err != nil {
		return nil, err
	}
	name := target.Username
	if change.Username != nil {
		name = strings.TrimSpace(*change.Username)
		if name != target.Username && h.Owner != nil && h.Owner(name) {
			return nil, huma.Error409Conflict("That username is an owner's.")
		}
	}
	perms := target.Permissions
	if change.Permissions != nil {
		if perms, err = checkPermissions(change.Permissions); err != nil {
			return nil, err
		}
	}
	active, admin := target.IsActive, target.IsAdmin
	if change.IsActive != nil {
		active = *change.IsActive
	}
	if change.IsAdmin != nil {
		admin = *change.IsAdmin
	}
	var hash string
	if change.Password != nil {
		if hash, err = auth.Hash(*change.Password); err != nil {
			return nil, h.fail("hash a password", err)
		}
	}
	// One transaction, detached: a reset that stopped before removing the account's other
	// ways in would leave one working past it.
	detached := context.WithoutCancel(ctx)
	err = h.applyUserChanges(detached, target, name, active, admin, perms, hash)
	if uniqueViolation(err) {
		return nil, huma.Error409Conflict("Another account has that username.")
	}
	if err != nil {
		return nil, h.fail("change an account", err)
	}
	row, err := h.read().GetUser(detached, in.ID)
	if err != nil {
		return nil, h.fail("read an account", err)
	}
	u, err := auth.Row(*row).User()
	if err != nil {
		return nil, h.fail("read an account", err)
	}
	link, err := h.discordLink(detached, in.ID)
	if err != nil {
		return nil, h.fail("read a Discord link", err)
	}
	return &userOutput{Body: h.userOf(u, row.CreatedAt, row.LastLoginAt, link)}, nil
}

// checkUserChanges is nil when change may be made to target, or a 403 saying why not:
// an owner's username, active flag, admin role and password stay as they are, and an
// admin doesn't deactivate or demote itself. Asking for what an account already has
// changes nothing and passes.
func (h handlers) checkUserChanges(ctx context.Context, target *model.User, change UserChanges) error {
	deactivate := change.IsActive != nil && !*change.IsActive && target.IsActive
	demote := change.IsAdmin != nil && !*change.IsAdmin && target.IsAdmin
	if h.isOwner(target) {
		switch {
		case change.Username != nil && strings.TrimSpace(*change.Username) != target.Username:
			return huma.Error403Forbidden("An owner's username is named in the server's config, so it isn't changed here.")
		case deactivate:
			return huma.Error403Forbidden("An owner can't be deactivated.")
		case demote:
			return huma.Error403Forbidden("An owner can't be demoted.")
		case change.Password != nil:
			return huma.Error403Forbidden("An owner changes its own password, with Change Password.")
		}
	}
	if Who(ctx).ID == target.ID {
		switch {
		case deactivate:
			return huma.Error403Forbidden("You can't deactivate your own account.")
		case demote:
			return huma.Error403Forbidden("You can't drop your own admin role.")
		}
	}
	return nil
}

// accountFields is what the history compares of an account.
type accountFields struct {
	Username    string   `json:"username"`
	IsActive    bool     `json:"isActive"`
	IsAdmin     bool     `json:"isAdmin"`
	Permissions []string `json:"permissions"`
}

// applyUserChanges writes target's new name, flags and permissions, and its password's
// hash unless that is empty. A password an admin sets leaves no other way in: whoever
// had the account may have added a passkey or a Discord account of their own.
func (h handlers) applyUserChanges(ctx context.Context, target *model.User, name string, active, admin bool, perms []string, hash string) error {
	return h.recorded(ctx, func(q *db.Queries) (audit.Entry, error) {
		if err := q.RenameUser(ctx, db.RenameUserParams{Username: name, ID: target.ID}); err != nil {
			return audit.Entry{}, err
		}
		if err := q.UpdateUser(ctx, db.UpdateUserParams{
			IsActive: boolInt(active), IsAdmin: boolInt(admin), Permissions: auth.EncodePermissions(perms), ID: target.ID,
		}); err != nil {
			return audit.Entry{}, err
		}
		entry := audit.Entry{Action: audit.AccountChanged, Subject: target.Username, Changes: audit.Diff(
			accountFields{target.Username, target.IsActive, target.IsAdmin, slices.Sorted(slices.Values(target.Permissions))},
			accountFields{name, active, admin, slices.Sorted(slices.Values(perms))},
		)}
		if hash != "" {
			if err := resetWaysIn(ctx, q, target.ID, hash); err != nil {
				return audit.Entry{}, err
			}
			password, _ := audit.Secret("password", passwordMark(target), hash)
			entry.Changes = append(entry.Changes, password)
		}
		if len(entry.Changes) == 0 {
			return audit.Entry{}, nil
		}
		return entry, nil
	})
}

// passwordMark is "" for an account with no password, and otherwise something that
// isn't the password, for the history to tell the two apart by.
func passwordMark(u *model.User) string {
	if u.HasPassword {
		return "has one"
	}
	return ""
}

// resetWaysIn gives account id the password behind hash as its only way in: its
// sessions end with the epoch SetPassword moves on, and its token, passkeys, Discord
// link and the links waiting to add one are deleted.
func resetWaysIn(ctx context.Context, q *db.Queries, id int64, hash string) error {
	if err := q.SetPassword(ctx, db.SetPasswordParams{PasswordHash: hash, ID: id}); err != nil {
		return err
	}
	if _, err := q.DeleteToken(ctx, id); err != nil {
		return err
	}
	if _, err := q.DeletePasskeysFor(ctx, id); err != nil {
		return err
	}
	if _, err := q.UnlinkDiscord(ctx, id); err != nil {
		return err
	}
	return q.DeleteDiscordInvitesFor(ctx, sql.NullInt64{Int64: id, Valid: true})
}

func (h handlers) deleteUser(ctx context.Context, in *userIDInput) (*struct{}, error) {
	target, err := h.user(ctx, in.ID)
	if err != nil {
		return nil, err
	}
	switch {
	case h.isOwner(target):
		return nil, huma.Error403Forbidden("An owner can't be deleted.")
	case Who(ctx).ID == target.ID:
		return nil, huma.Error403Forbidden("You can't delete your own account.")
	}
	// Its passkeys, token, Discord link and waiting links go with it (the foreign keys
	// cascade); a session it left behind finds no account and acts as a guest.
	if err := h.recorded(ctx, func(q *db.Queries) (audit.Entry, error) {
		n, err := q.DeleteUser(ctx, in.ID)
		if err != nil || n == 0 {
			return audit.Entry{}, err
		}
		return audit.Entry{Action: audit.AccountDeleted, Subject: target.Username}, nil
	}); err != nil {
		return nil, h.fail("delete an account", err)
	}
	return nil, nil
}

// user is the account with id, or a 404.
func (h handlers) user(ctx context.Context, id int64) (*model.User, error) {
	row, err := h.read().GetUser(ctx, id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, huma.Error404NotFound("There is no such account.")
	}
	if err != nil {
		return nil, h.fail("read an account", err)
	}
	u, err := auth.Row(*row).User()
	if err != nil {
		return nil, h.fail("read an account", err)
	}
	return u, nil
}

// checkPermissions is keys without repeats, or a 422 naming each key that isn't a
// permission.
func checkPermissions(keys []string) ([]string, error) {
	valid := permissions.Valid()
	out := make([]string, 0, len(keys))
	seen := make(map[string]bool, len(keys))
	var unknown []error
	for i, k := range keys {
		switch {
		case !valid[k]:
			unknown = append(unknown, &huma.ErrorDetail{
				Location: fmt.Sprintf("body.permissions[%d]", i), Message: "isn't a permission", Value: k,
			})
		case !seen[k]:
			seen[k] = true
			out = append(out, k)
		}
	}
	if len(unknown) > 0 {
		return nil, huma.Error422UnprocessableEntity("Some of those aren't permissions.", unknown...)
	}
	return out, nil
}

// userOf is u as the Users page shows it, with the Discord account linked to it (nil
// for none).
func (h handlers) userOf(u *model.User, createdAt, lastLoginAt *string, link *DiscordAccount) User {
	return User{Account: *h.accountOf(u), IsActive: u.IsActive, CreatedAt: createdAt, LastLoginAt: lastLoginAt, Discord: link}
}
