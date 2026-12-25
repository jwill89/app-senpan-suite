package api

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"golang.org/x/oauth2"

	"app-suite/internal/audit"
	"app-suite/internal/auth"
	"app-suite/internal/db"
	"app-suite/internal/discord"
	"app-suite/internal/onedrive"
	"app-suite/internal/permissions"
)

// The connection to the owner's OneDrive, where the MCDF library keeps its files. An
// owner connects from the MCDF Library page: Microsoft's sign-in with a PKCE challenge,
// its state and verifier kept in the session for ten minutes, as Discord's sign-in has
// them, and the refresh token kept sealed (internal/onedrive).

const (
	// mcdfPage is the admin page the connection is made from and comes back to.
	mcdfPage = "/admin/atelier/mcdf"
	// oneDriveCallback is the callback's path under Prefix, which the Microsoft
	// application lists for each site the app runs on.
	oneDriveCallback = "/onedrive/callback"
)

// OneDriveStatus is how the connection to the owner's OneDrive stands.
type OneDriveStatus struct {
	Configured  bool    `json:"configured" doc:"Whether the server has the Microsoft application (APPSUITE_ONEDRIVE_CLIENT_ID and _SECRET)."`
	SealKey     bool    `json:"sealKey" doc:"Whether the server has a seal key (APPSUITE_SEAL_KEY), which the sign-in is kept under. OneDrive is reached only with both."`
	Connected   bool    `json:"connected" doc:"Whether an owner's sign-in is kept."`
	ConnectedAt *string `json:"connectedAt" doc:"When it was made, RFC 3339 in UTC; null when never."`
	ConnectedBy *string `json:"connectedBy" doc:"The account that made it; null when never, or when that account is gone."`
	FullAccess  bool    `json:"fullAccess" doc:"Whether the owner gave Files.ReadWrite: without it, a removal goes to the recycle bin, the free space isn't known and no folder gets a view-only link."`
	CheckedAt   *string `json:"checkedAt" doc:"When the daily check last ran to the end, RFC 3339 in UTC; null when never."`
	FreeBytes   *int64  `json:"freeBytes" doc:"What the drive had free at that check; null when not known."`
	Error       string  `json:"error" doc:"What last went wrong with the connection, in words; '' when nothing did."`
	CanConnect  bool    `json:"canConnect" doc:"Whether the account asking may connect and disconnect: an owner, signed in by a session."`
}

type oneDriveStatusOutput struct{ Body OneDriveStatus }

type finishOneDriveInput struct {
	Code  string `query:"code" doc:"The authorization code Microsoft issued."`
	State string `query:"state" doc:"The state the connection's start sent to Microsoft."`
	Error string `query:"error" doc:"Microsoft's reason, when the sign-in was declined."`
}

func (h handlers) registerOneDrive(api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID: "get-onedrive", Method: http.MethodGet, Path: "/onedrive",
		Summary: "The OneDrive connection", Tags: mcdfTags, Security: secured,
		Middlewares: huma.Middlewares{h.permitted(api, permissions.AtelierMcdf)},
		Errors:      []int{http.StatusUnauthorized, http.StatusForbidden},
	}, h.getOneDrive)
	huma.Register(api, huma.Operation{
		OperationID: "connect-onedrive", Method: http.MethodGet, Path: "/onedrive/connect",
		Summary: "Connect OneDrive", Tags: mcdfTags, DefaultStatus: http.StatusFound,
		Description: "A page the browser opens, not a call. For an owner signed in by a session, 302 to Microsoft's " +
			"sign-in; otherwise 302 back to the MCDF Library page with `?onedrive=` `forbidden`, or `unset` when " +
			"the server has no Microsoft application or no seal key. Nobody signed in goes to the sign-in page.",
	}, h.connectOneDrive)
	huma.Register(api, huma.Operation{
		OperationID: "onedrive-callback", Method: http.MethodGet, Path: oneDriveCallback,
		Summary: "Finish connecting OneDrive", Tags: mcdfTags, DefaultStatus: http.StatusFound, SkipValidateParams: true,
		Description: "Where Microsoft's sign-in comes back to, which the Microsoft application must list exactly. It " +
			"answers 302 to the MCDF Library page with `?onedrive=` `connected`, `denied` (declined at Microsoft), " +
			"`otherdrive` (another OneDrive than the one the library's folders are in), `forbidden` or `failed`.",
	}, h.finishOneDrive)
	huma.Register(api, huma.Operation{
		OperationID: "disconnect-onedrive", Method: http.MethodDelete, Path: "/onedrive",
		Summary: "Disconnect OneDrive", Tags: mcdfTags, DefaultStatus: http.StatusNoContent, Security: secured,
		Middlewares: huma.Middlewares{h.session(api)},
		Description: "An owner's, with a session. The server forgets the sign-in; the library's records stay, and " +
			"the pages that reach OneDrive answer 503 until an owner connects again. The consent stays on the " +
			"Microsoft account until the owner withdraws it there.",
		Errors: []int{http.StatusUnauthorized, http.StatusForbidden},
	}, h.disconnectOneDrive)
}

// oneDriveStatus reads the connection for the account asking.
func (h handlers) oneDriveStatus(ctx context.Context) (OneDriveStatus, error) {
	st, err := h.OneDrive.Status(ctx)
	if err != nil {
		return OneDriveStatus{}, err
	}
	out := OneDriveStatus{
		Configured: st.Configured, SealKey: st.SealKey, Connected: st.Connected, FullAccess: st.FullAccess,
		ConnectedAt: nonEmpty(st.ConnectedAt), ConnectedBy: nonEmpty(st.ConnectedBy), CheckedAt: nonEmpty(st.CheckedAt),
		Error: st.Error, CanConnect: h.mayConnect(ctx),
	}
	if st.FreeBytes >= 0 {
		out.FreeBytes = &st.FreeBytes
	}
	return out, nil
}

// nonEmpty is s, nil when it is empty.
func nonEmpty(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

// mayConnect reports whether the account asking may connect and disconnect OneDrive.
func (h handlers) mayConnect(ctx context.Context) bool {
	who := Who(ctx)
	return who != nil && !requestOf(ctx).ByToken && h.Owner != nil && h.Owner(who.Username)
}

func (h handlers) getOneDrive(ctx context.Context, _ *struct{}) (*oneDriveStatusOutput, error) {
	st, err := h.oneDriveStatus(ctx)
	if err != nil {
		return nil, h.fail("read the onedrive connection", err)
	}
	return &oneDriveStatusOutput{Body: st}, nil
}

// oneDriveRedirectURL is the callback's full address on the site the request came to.
func oneDriveRedirectURL(ctx context.Context) string {
	return requestOf(ctx).Site + Prefix + oneDriveCallback
}

// backToMcdf is the MCDF Library page saying how a connection went.
func backToMcdf(reason string) *redirectOutput {
	return redirectTo(mcdfPage + "?onedrive=" + reason)
}

func (h handlers) connectOneDrive(ctx context.Context, _ *struct{}) (*redirectOutput, error) {
	if Who(ctx) == nil {
		return redirectTo("/admin/login?redirect=" + mcdfPage), nil
	}
	if !h.mayConnect(ctx) {
		return backToMcdf("forbidden"), nil
	}
	if !h.OneDrive.Enabled() {
		return backToMcdf("unset"), nil
	}
	state, verifier := discord.NewState(), oauth2.GenerateVerifier()
	s := h.Sessions
	s.Put(ctx, auth.SessionOneDriveState, state)
	s.Put(ctx, auth.SessionOneDriveUntil, time.Now().Add(discordStateLifetime).Unix())
	s.Put(ctx, auth.SessionOneDriveVerifier, verifier)
	return redirectTo(h.OneDrive.AuthCodeURL(oneDriveRedirectURL(ctx), state, verifier)), nil
}

func (h handlers) finishOneDrive(ctx context.Context, in *finishOneDriveInput) (*redirectOutput, error) {
	// What the start kept answers once, whatever happens next.
	s := h.Sessions
	want := s.PopString(ctx, auth.SessionOneDriveState)
	until := s.GetInt64(ctx, auth.SessionOneDriveUntil)
	s.Remove(ctx, auth.SessionOneDriveUntil)
	verifier := s.PopString(ctx, auth.SessionOneDriveVerifier)

	if in.Error != "" {
		return backToMcdf("denied"), nil
	}
	if verifier == "" || !stateMatches(want, in.State, until) {
		return backToMcdf("failed"), nil
	}
	// Still an owner, signed in by a session: the account may have changed meanwhile.
	if !h.mayConnect(ctx) {
		return backToMcdf("forbidden"), nil
	}
	who := Who(ctx)
	err := h.OneDrive.Connect(context.WithoutCancel(ctx), oneDriveRedirectURL(ctx), in.Code, verifier, who.ID)
	switch {
	case errors.Is(err, onedrive.ErrOtherDrive):
		h.Logger.Warn("onedrive connection to another drive refused", "by", who.Username)
		return backToMcdf("otherdrive"), nil
	case errors.Is(err, onedrive.ErrNotConfigured):
		return backToMcdf("unset"), nil
	case err != nil:
		h.Logger.Warn("onedrive connection failed", "by", who.Username, "error", err)
		return backToMcdf("failed"), nil
	}
	h.Logger.Info("onedrive connected", "by", who.Username)
	h.noteOneDrive(ctx, audit.OneDriveConnected)
	return backToMcdf("connected"), nil
}

func (h handlers) disconnectOneDrive(ctx context.Context, _ *struct{}) (*struct{}, error) {
	if !h.mayConnect(ctx) {
		return nil, huma.Error403Forbidden("Only an owner connects and disconnects OneDrive.")
	}
	if err := h.OneDrive.Disconnect(context.WithoutCancel(ctx)); err != nil {
		return nil, h.fail("disconnect onedrive", err)
	}
	h.Logger.Info("onedrive disconnected", "by", Who(ctx).Username)
	h.noteOneDrive(ctx, audit.OneDriveDisconnected)
	return nil, nil
}

// noteOneDrive records action, which the OneDrive service has already carried out in a
// transaction of its own.
func (h handlers) noteOneDrive(ctx context.Context, action string) {
	if err := h.recorded(context.WithoutCancel(ctx), func(*db.Queries) (audit.Entry, error) {
		return audit.Entry{Action: action}, nil
	}); err != nil {
		h.Logger.Error("record a onedrive change", "action", action, "error", err)
	}
}
