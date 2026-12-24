package api

import (
	"bufio"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humago"

	"app-suite/internal/auth"
	"app-suite/internal/db"
	"app-suite/internal/links"
	"app-suite/internal/onedrive"
	"app-suite/internal/permissions"
	"app-suite/internal/seal"
	"app-suite/internal/uploads"
)

// The MCDF Library (Atelier Yao): Mare Synchronos character files kept in the owner's
// OneDrive (internal/onedrive), a folder there for each of the library's, with upload
// links staff hand out (/u/<token>). The server keeps the records and a thumbnail of
// each screenshot; an MCDF passes through it to Microsoft a piece at a time, and a
// download is sent to Microsoft.

var mcdfTags = []string{"MCDF Library"}

const (
	// mcdfPieceTimeout is how long one piece of an MCDF may take to arrive; the server's
	// own read timeout is far shorter.
	mcdfPieceTimeout = 10 * time.Minute
	// mcdfSniffBytes is how much of the first piece is read to judge it an MCDF.
	mcdfSniffBytes = 64
	// maxMcdfFileName is the longest file name an upload starts with.
	maxMcdfFileName = 255
	// maxMcdfShotRead is the most of a screenshot read back from OneDrive.
	maxMcdfShotRead = 128 << 20
)

// screenshotTypes are the screenshots an upload takes.
var screenshotTypes = []string{"image/png", "image/jpeg", "image/webp"}

// McdfFile is an MCDF in the library.
type McdfFile struct {
	ID              int64  `json:"id" doc:"The MCDF's id."`
	FolderID        int64  `json:"folderId" doc:"The folder it is in."`
	Name            string `json:"name" doc:"Its name in OneDrive, without .mcdf: the uploaded file's, numbered by OneDrive when the folder had one of that name."`
	McdfBytes       int64  `json:"mcdfBytes" doc:"The MCDF's size, as OneDrive gives it."`
	ScreenshotBytes int64  `json:"screenshotBytes" doc:"The screenshot's size; 0 when it has none."`
	HasScreenshot   bool   `json:"hasScreenshot" doc:"Whether its screenshot is in OneDrive (get-mcdf-screenshot); false once one was deleted there by hand."`
	HasThumbnail    bool   `json:"hasThumbnail" doc:"Whether the server holds its thumbnail (get-mcdf-thumbnail)."`
	Comment         string `json:"comment" doc:"What the uploader wrote, plain text with its line breaks."`
	LinkID          *int64 `json:"linkId" doc:"The upload link it came through; null once that link was revoked."`
	Via             string `json:"via" doc:"That link's label as it was when the MCDF came through it."`
	UploadedAt      string `json:"uploadedAt" doc:"When it arrived, RFC 3339 in UTC."`
}

// McdfUploadLink is a folder's upload link.
type McdfUploadLink struct {
	ID          int64   `json:"id" doc:"The link's id."`
	FolderID    int64   `json:"folderId" doc:"The folder it uploads into."`
	Label       string  `json:"label" doc:"What staff call it, which tells the links apart and is kept with each MCDF it brings."`
	Link        *string `json:"link" doc:"The link's address (/u/<token>), to copy; null when this server's seal key can't open it."`
	UploadsOpen bool    `json:"uploadsOpen" doc:"Whether it takes uploads; false pauses it, and its page says so."`
	CreatedAt   string  `json:"createdAt" doc:"When it was made, RFC 3339 in UTC."`
	LastUsedAt  *string `json:"lastUsedAt" doc:"When it was last opened or an upload started through it; null when never."`
	Files       int64   `json:"files" doc:"How many MCDFs in the library came through it."`
}

// McdfFolder is a folder of the library with its MCDFs and upload links.
type McdfFolder struct {
	ID           int64            `json:"id" doc:"The folder's id."`
	Name         string           `json:"name" doc:"Its name, here and in OneDrive."`
	ShareLink    *string          `json:"shareLink" doc:"Its view-only link in OneDrive, which opens every file in it to anyone holding it; null when it has none."`
	ShareMissing bool             `json:"shareMissing" doc:"Whether the daily check found its view-only link removed, or the folder made again, in OneDrive: make-mcdf-folder-link makes a new one."`
	Bytes        int64            `json:"bytes" doc:"What its MCDFs and screenshots take."`
	CreatedAt    string           `json:"createdAt" doc:"When it was made, RFC 3339 in UTC."`
	Files        []McdfFile       `json:"files" nullable:"false" doc:"Its MCDFs, newest first."`
	Links        []McdfUploadLink `json:"links" nullable:"false" doc:"Its upload links, oldest first."`
}

// McdfLibrary is everything the MCDF Library page shows.
type McdfLibrary struct {
	OneDrive   OneDriveStatus `json:"oneDrive" doc:"The connection to the owner's OneDrive."`
	UsedBytes  int64          `json:"usedBytes" doc:"What the library takes: every MCDF and screenshot, and every upload under way with 32 MiB for its screenshot."`
	LimitBytes int64          `json:"limitBytes" doc:"The most the library may take (20 GiB)."`
	Folders    []McdfFolder   `json:"folders" nullable:"false" doc:"Every folder, by name."`
}

// McdfFolderInput names a folder.
type McdfFolderInput struct {
	Name string `json:"name" minLength:"1" maxLength:"100" doc:"Its name, here and in OneDrive: up to 100 characters, without \" * : < > ? / \\ |, unique ignoring case."`
}

// McdfLinkInput labels an upload link.
type McdfLinkInput struct {
	Label string `json:"label" minLength:"1" maxLength:"100" doc:"What staff call it, such as who it was given to."`
}

// McdfLinkChanges is what an upload link's PATCH changes.
type McdfLinkChanges struct {
	Label       *string `json:"label,omitempty" minLength:"1" maxLength:"100" doc:"A new label."`
	UploadsOpen *bool   `json:"uploadsOpen,omitempty" doc:"Whether it takes uploads: false pauses it and its uploads under way."`
}

// McdfRemoved says how a removal went in OneDrive.
type McdfRemoved struct {
	Recycled bool `json:"recycled" doc:"Whether Microsoft sent it to the owner's recycle bin rather than deleting it for good, as it does for a connection without Files.ReadWrite."`
}

// McdfShareLink is a folder's new view-only link.
type McdfShareLink struct {
	Link string `json:"link" doc:"The folder's view-only link in OneDrive."`
}

// PublicMcdfLink is an upload link's page, for the browser that opened it.
type PublicMcdfLink struct {
	ID                 int64  `json:"id" doc:"The link's id."`
	FolderName         string `json:"folderName" doc:"The folder the files go into."`
	Label              string `json:"label" doc:"The link's label."`
	UploadsOpen        bool   `json:"uploadsOpen" doc:"Whether it takes uploads now."`
	Available          bool   `json:"available" doc:"Whether the library can be reached: false while OneDrive isn't connected."`
	MaxMcdfBytes       int64  `json:"maxMcdfBytes" doc:"The largest MCDF taken."`
	MaxScreenshotBytes int64  `json:"maxScreenshotBytes" doc:"The largest screenshot taken."`
	MaxComment         int    `json:"maxComment" doc:"The most characters a comment takes."`
	PieceBytes         int64  `json:"pieceBytes" doc:"How much of the MCDF each send-mcdf-piece carries: every piece but the last is exactly this."`
}

// McdfUploadStart is the file an upload is started for.
type McdfUploadStart struct {
	FileName       string `json:"fileName" minLength:"1" maxLength:"255" doc:"The file's name, ending in .mcdf. Its name in OneDrive is this without .mcdf, less what OneDrive refuses in a name."`
	FileModified   int64  `json:"fileModified" minimum:"0" doc:"When the file was last changed, in milliseconds since 1970, as the browser gives it: with the name and size, it finds an upload of this file under way to carry on."`
	Bytes          int64  `json:"bytes" minimum:"1" maximum:"2147483648" doc:"The file's size: at most 2 GiB."`
	TurnstileToken string `json:"turnstileToken,omitempty" maxLength:"2048" doc:"The Cloudflare Turnstile response, when the check is on (GET /config gives its site key)."`
}

// McdfUploadState is how far an upload has got.
type McdfUploadState struct {
	ID         int64 `json:"id" doc:"The upload's id."`
	Received   int64 `json:"received" doc:"How much of the MCDF OneDrive has: where the next piece starts. Equal to bytes once it has all arrived, when finish-mcdf-upload takes the screenshot."`
	Bytes      int64 `json:"bytes" doc:"The MCDF's size."`
	PieceBytes int64 `json:"pieceBytes" doc:"How much each piece carries: every piece but the last is exactly this."`
}

// McdfFinishForm is an upload's screenshot and comment.
type McdfFinishForm struct {
	Screenshot huma.FormFile `form:"screenshot" contentType:"image/*" required:"true" doc:"The screenshot: a PNG, JPEG or WebP of at most 32 MB, 40 megapixels and 16384 pixels a side, judged from its bytes. A PNG or JPEG is saved again without its metadata."`
	Comment    string        `form:"comment" required:"false" doc:"A comment, up to 2,000 characters; empty or left out for none."`
}

// McdfFinished is an MCDF that arrived.
type McdfFinished struct {
	Name string `json:"name" doc:"Its name in OneDrive, without .mcdf."`
}

type mcdfLibraryOutput struct{ Body McdfLibrary }

type mcdfFolderOutput struct{ Body McdfFolder }

type mcdfLinkOutput struct{ Body McdfUploadLink }

type mcdfRemovedOutput struct{ Body McdfRemoved }

type mcdfShareOutput struct{ Body McdfShareLink }

type publicMcdfLinkOutput struct{ Body PublicMcdfLink }

type mcdfUploadOutput struct{ Body McdfUploadState }

type mcdfFinishedOutput struct{ Body McdfFinished }

type mcdfIDInput struct {
	ID int64 `path:"id" doc:"Its id."`
}

type mcdfFolderCreateRequest struct{ Body McdfFolderInput }

type mcdfFolderUpdateRequest struct {
	ID   int64 `path:"id" doc:"The folder's id."`
	Body McdfFolderInput
}

type mcdfLinkCreateRequest struct {
	ID   int64 `path:"id" doc:"The folder's id."`
	Body McdfLinkInput
}

type mcdfLinkChangeRequest struct {
	ID   int64 `path:"id" doc:"The link's id."`
	Body McdfLinkChanges
}

type mcdfUploadStartRequest struct {
	ID   int64 `path:"id" doc:"The upload link's id."`
	Body McdfUploadStart
}

type mcdfFinishRequest struct {
	ID      int64 `path:"id" doc:"The upload's id."`
	RawBody huma.MultipartFormFiles[McdfFinishForm]
}

// mcdfPieceInput is one piece of an MCDF, read as it arrives and passed on to OneDrive,
// never held whole: its body is taken in Resolve, with the read deadline moved out.
type mcdfPieceInput struct {
	ID     int64 `path:"id" doc:"The upload's id."`
	Offset int64 `query:"offset" minimum:"0" doc:"Where in the MCDF the piece starts: a multiple of pieceBytes."`

	body   io.Reader
	length int64
}

// Resolve takes the piece's body and its length, for the handler to stream.
func (in *mcdfPieceInput) Resolve(ctx huma.Context) []error {
	r, _ := humago.Unwrap(ctx)
	in.body, in.length = r.Body, r.ContentLength
	// A piece of 30 MiB on a slow line takes longer than the server's read timeout.
	_ = ctx.SetReadDeadline(time.Now().Add(mcdfPieceTimeout)) // not every writer can; a test's can't
	return nil
}

type mcdfBodyOutput struct {
	Body func(ctx huma.Context)
}

func (h handlers) registerMcdf(api huma.API) {
	page := huma.Middlewares{h.permitted(api, permissions.AtelierMcdf)}
	guarded := []int{http.StatusUnauthorized, http.StatusForbidden}
	notFound := slices.Concat(guarded, []int{http.StatusNotFound})
	reached := slices.Concat(notFound, []int{http.StatusConflict, http.StatusTooManyRequests, http.StatusServiceUnavailable})

	huma.Register(api, huma.Operation{
		OperationID: "get-mcdf-library", Method: http.MethodGet, Path: "/mcdf-library",
		Summary: "The MCDF library", Tags: mcdfTags, Security: secured, Middlewares: page, Errors: guarded,
		Description: "Everything the MCDF Library page shows, in one read: the connection to OneDrive, what the " +
			"library takes and may take, and each folder with its MCDFs and upload links. It is read from the " +
			"server's records, so it answers while OneDrive is out of reach.",
	}, h.getMcdfLibrary)
	huma.Register(api, huma.Operation{
		OperationID: "create-mcdf-folder", Method: http.MethodPost, Path: "/mcdf-folders",
		Summary: "Make a folder", Tags: mcdfTags, DefaultStatus: http.StatusCreated, Security: secured, Middlewares: page,
		Description: "Makes the folder in OneDrive at once, then its view-only link. A name another folder has, ignoring " +
			"case, or one OneDrive's Senpan folder already holds, is a 409. A link Microsoft refuses (sharing turned off, " +
			"or a connection without Files.ReadWrite) leaves the folder made without one. 503 while OneDrive can't be reached.",
		Errors: slices.Concat(reached, []int{http.StatusUnprocessableEntity}),
	}, h.createMcdfFolder)
	huma.Register(api, huma.Operation{
		OperationID: "update-mcdf-folder", Method: http.MethodPatch, Path: "/mcdf-folders/{id}",
		Summary: "Rename a folder", Tags: mcdfTags, Security: secured, Middlewares: page,
		Description: "Renames it in OneDrive too; its links, view-only and upload, keep working. A name taken is a 409.",
		Errors:      slices.Concat(reached, []int{http.StatusUnprocessableEntity}),
	}, h.updateMcdfFolder)
	huma.Register(api, huma.Operation{
		OperationID: "delete-mcdf-folder", Method: http.MethodDelete, Path: "/mcdf-folders/{id}",
		Summary: "Delete a folder", Tags: mcdfTags, Security: secured, Middlewares: page, Errors: reached,
		Description: "Deletes the folder in OneDrive with every file in it, for good, or to the recycle bin when " +
			"Microsoft refuses that, then its MCDFs, upload links, uploads under way and thumbnails here.",
	}, h.deleteMcdfFolder)
	huma.Register(api, huma.Operation{
		OperationID: "make-mcdf-folder-link", Method: http.MethodPost, Path: "/mcdf-folders/{id}/share-link",
		Summary: "Make a folder's view-only link", Tags: mcdfTags, Security: secured, Middlewares: page, Errors: reached,
		Description: "Made when the folder has none; replaced when it has one, the old one ended at Microsoft first, " +
			"so it stops working at once. A refusal of Microsoft's is a 409 in its words.",
	}, h.makeMcdfFolderLink)
	huma.Register(api, huma.Operation{
		OperationID: "create-mcdf-link", Method: http.MethodPost, Path: "/mcdf-folders/{id}/links",
		Summary: "Make an upload link", Tags: mcdfTags, DefaultStatus: http.StatusCreated, Security: secured,
		Middlewares: page, Errors: slices.Concat(notFound, []int{http.StatusUnprocessableEntity, http.StatusInternalServerError}),
		Description: "A link anyone holding it opens the folder's upload page with. Its token is kept hashed, and " +
			"sealed under the server's seal key so staff can copy it again; without a key no link is made (500).",
	}, h.createMcdfLink)
	huma.Register(api, huma.Operation{
		OperationID: "update-mcdf-link", Method: http.MethodPatch, Path: "/mcdf-links/{id}",
		Summary: "Change an upload link", Tags: mcdfTags, Security: secured, Middlewares: page,
		Description: "Its label, or whether it takes uploads: paused, it starts none, and its uploads under way take " +
			"no more pieces until it is opened again.",
		Errors: slices.Concat(notFound, []int{http.StatusUnprocessableEntity}),
	}, h.updateMcdfLink)
	huma.Register(api, huma.Operation{
		OperationID: "delete-mcdf-link", Method: http.MethodDelete, Path: "/mcdf-links/{id}",
		Summary: "Revoke an upload link", Tags: mcdfTags, DefaultStatus: http.StatusNoContent, Security: secured,
		Middlewares: page, Errors: notFound,
		Description: "The link stops working, and its uploads under way end, at Microsoft too. The MCDFs it brought stay.",
	}, h.deleteMcdfLink)
	huma.Register(api, huma.Operation{
		OperationID: "download-mcdf-file", Method: http.MethodGet, Path: "/mcdf-files/{id}/download",
		Summary: "Download an MCDF", Tags: mcdfTags, DefaultStatus: http.StatusFound, Security: secured, Middlewares: page,
		Description: "A page the browser opens: 302 to Microsoft's download address, which opens that one file for a " +
			"few minutes and carries no sign-in. 404 when OneDrive no longer has it.",
		Errors: slices.Concat(notFound, []int{http.StatusTooManyRequests, http.StatusServiceUnavailable}),
	}, h.downloadMcdfFile)
	huma.Register(api, huma.Operation{
		OperationID: "get-mcdf-screenshot", Method: http.MethodGet, Path: "/mcdf-files/{id}/screenshot",
		Summary: "An MCDF's screenshot", Tags: mcdfTags, Security: secured, Middlewares: page,
		Description: "Read from OneDrive through the server, so the page's policy names no Microsoft host. Private.",
		Errors:      slices.Concat(notFound, []int{http.StatusTooManyRequests, http.StatusServiceUnavailable}),
		Responses: map[string]*huma.Response{
			"200": {Description: "The screenshot.", Content: binaryContent(screenshotTypes)},
		},
	}, h.getMcdfScreenshot)
	huma.Register(api, huma.Operation{
		OperationID: "get-mcdf-thumbnail", Method: http.MethodGet, Path: "/mcdf-files/{id}/thumbnail",
		Summary: "An MCDF's thumbnail", Tags: mcdfTags, Security: secured, Middlewares: page, Errors: notFound,
		Description: "The server's own small JPEG of the screenshot, 480 pixels wide. Private, kept a day.",
		Responses: map[string]*huma.Response{
			"200": {Description: "The thumbnail.", Content: binaryContent([]string{"image/jpeg"})},
			"304": {Description: "The thumbnail is unchanged since the If-None-Match tag or If-Modified-Since date."},
		},
	}, h.getMcdfThumbnail)
	huma.Register(api, huma.Operation{
		OperationID: "delete-mcdf-file", Method: http.MethodDelete, Path: "/mcdf-files/{id}",
		Summary: "Delete an MCDF", Tags: mcdfTags, Security: secured, Middlewares: page, Errors: reached,
		Description: "Its MCDF and screenshot in OneDrive, for good, or to the recycle bin when Microsoft refuses " +
			"that, then its thumbnail and record.",
	}, h.deleteMcdfFile)

	// The upload page's, for a browser whose session opened the link.
	granted := []int{http.StatusNotFound}
	huma.Register(api, huma.Operation{
		OperationID: "get-public-mcdf-link", Method: http.MethodGet, Path: "/mcdf-links/{id}/public",
		Summary: "An upload link's page", Tags: mcdfTags, Errors: granted,
		Description: "For a browser whose session opened the link; any other is a 404, as for a link that isn't " +
			"there. Never the folder's contents or the library's totals.",
	}, h.getPublicMcdfLink)
	huma.Register(api, huma.Operation{
		OperationID: "start-mcdf-upload", Method: http.MethodPost, Path: "/mcdf-links/{id}/uploads",
		Summary: "Start uploading an MCDF", Tags: mcdfTags,
		Description: "For a browser whose session opened the link. The same file chosen again through the same link " +
			"(its name, size and modified time) carries on from what OneDrive has. A paused link, or a library " +
			"without room for the file and 32 MiB for its screenshot, is a 409; the room is held from here until the " +
			"upload finishes or is given up. Thirty starts from one address in ten minutes, carrying on included (429, with Retry-After).",
		Errors: slices.Concat(granted, []int{http.StatusForbidden, http.StatusConflict, http.StatusUnprocessableEntity,
			http.StatusTooManyRequests, http.StatusServiceUnavailable}),
	}, h.startMcdfUpload)
	huma.Register(api, huma.Operation{
		OperationID: "send-mcdf-piece", Method: http.MethodPut, Path: "/mcdf-uploads/{id}",
		Summary: "Send a piece of an MCDF", Tags: mcdfTags,
		Description: "The raw bytes, passed on to OneDrive as they arrive: pieceBytes of them from offset, or the rest " +
			"of the file for the last (422 otherwise), with a Content-Length. The first must begin as an MCDF does " +
			"(422). A piece OneDrive has already is answered as it stands, so a lost answer is safe to repeat; one past " +
			"what OneDrive has is a 409, and start-mcdf-upload says where to carry on. A paused link, or an OneDrive " +
			"with no room for the file, is a 409, the second ending the upload; an upload OneDrive no longer has is a 404.",
		RequestBody: &huma.RequestBody{Required: true, Content: binaryContent([]string{"application/octet-stream"})},
		Errors: slices.Concat(granted, []int{http.StatusBadRequest, http.StatusConflict, http.StatusLengthRequired,
			http.StatusUnprocessableEntity, http.StatusTooManyRequests, http.StatusServiceUnavailable}),
	}, h.sendMcdfPiece)
	huma.Register(api, huma.Operation{
		OperationID: "finish-mcdf-upload", Method: http.MethodPost, Path: "/mcdf-uploads/{id}/finish",
		Summary: "Finish an MCDF's upload", Tags: mcdfTags, DefaultStatus: http.StatusCreated,
		MaxBodyBytes: onedrive.MaxScreenshotBytes + multipartOverhead,
		Description: "Once the MCDF has all arrived (409 before): its screenshot, put beside it in OneDrive under its " +
			"name, and its comment. The MCDF joins the library.",
		Errors: slices.Concat(granted, []int{http.StatusConflict, http.StatusRequestEntityTooLarge,
			http.StatusUnprocessableEntity, http.StatusTooManyRequests, http.StatusServiceUnavailable}),
	}, h.finishMcdfUpload)
	huma.Register(api, huma.Operation{
		OperationID: "cancel-mcdf-upload", Method: http.MethodDelete, Path: "/mcdf-uploads/{id}",
		Summary: "Give up an upload", Tags: mcdfTags, DefaultStatus: http.StatusNoContent, Errors: granted,
		Description: "Ends it here and at Microsoft, freeing the room it held.",
	}, h.cancelMcdfUpload)
}

// binaryContent is a body of raw bytes of each of types.
func binaryContent(types []string) map[string]*huma.MediaType {
	content := map[string]*huma.MediaType{}
	for _, ct := range types {
		content[ct] = &huma.MediaType{Schema: &huma.Schema{Type: "string", Format: "binary"}}
	}
	return content
}

func noSuchMcdfFolder() error { return huma.Error404NotFound("There is no such folder.") }

func noSuchMcdfLink() error { return huma.Error404NotFound("There is no such upload link.") }

func noSuchMcdfFile() error { return huma.Error404NotFound("There is no such MCDF.") }

func noSuchMcdfUpload() error {
	return huma.Error404NotFound("There is no such upload: it ended, or its link was revoked.")
}

func mcdfPaused() error {
	return huma.Error409Conflict("This link isn't taking uploads right now. Ask whoever gave it to you.")
}

func mcdfFull() error {
	return huma.Error409Conflict("The library is full: it has no room for this file. Ask whoever gave you the link.")
}

// mcdfSharePurpose is what a folder's sealed view-only link is bound to, and
// mcdfLinkPurpose an upload link's token: the folder, so neither moves to another's row.
func mcdfSharePurpose(folderID int64) seal.Purpose {
	return seal.Purpose("mcdf-folder-share/" + strconv.FormatInt(folderID, 10))
}

func mcdfLinkPurpose(folderID int64) seal.Purpose {
	return seal.Purpose("mcdf-link/" + strconv.FormatInt(folderID, 10))
}

// libraryProblem answers what went wrong with a call to OneDrive in the pages' terms.
func (h handlers) libraryProblem(err error, what string) error {
	var busy *onedrive.BusyError
	var refused *onedrive.RefusedError
	switch {
	case errors.Is(err, onedrive.ErrNotConfigured):
		return huma.Error503ServiceUnavailable("OneDrive isn't set up on this server, so the MCDF library can't be reached.")
	case errors.Is(err, onedrive.ErrNotConnected):
		return huma.Error503ServiceUnavailable("OneDrive isn't connected, so the MCDF library can't be reached. " +
			"An owner connects it on the MCDF Library page.")
	case errors.Is(err, onedrive.ErrSecret):
		return huma.Error503ServiceUnavailable("Microsoft refused the server's app secret, so the MCDF library " +
			"can't be reached. An owner puts a new one on the server.")
	case errors.Is(err, onedrive.ErrNoRoom):
		return huma.Error409Conflict("The owner's OneDrive has no room for this file.")
	case errors.Is(err, onedrive.ErrNameTaken):
		return huma.Error409Conflict("OneDrive already has an item of that name there.")
	case errors.Is(err, onedrive.ErrGone):
		return huma.Error404NotFound("OneDrive no longer has it. The daily check puts the library right.")
	case errors.As(err, &refused):
		h.Logger.Warn("microsoft refused", "where", what, "status", refused.Status, "code", refused.Code)
		return huma.Error409Conflict("Microsoft refused: " + refused.Message)
	case errors.As(err, &busy):
		h.Logger.Warn("onedrive busy", "where", what, "error", busy)
		wait := max(busy.RetryAfter, 5*time.Second)
		return huma.ErrorWithHeaders(huma.Error503ServiceUnavailable("OneDrive is busy or out of reach. Try again in a moment."),
			http.Header{"Retry-After": {strconv.Itoa(int(wait / time.Second))}})
	}
	return h.statusOr(err, what)
}

// -- The page ---------------------------------------------------------------------------

func (h handlers) getMcdfLibrary(ctx context.Context, _ *struct{}) (*mcdfLibraryOutput, error) {
	status, err := h.oneDriveStatus(ctx)
	if err != nil {
		return nil, h.fail("read the onedrive connection", err)
	}
	q := h.read()
	used, err := q.McdfBytesUsed(ctx, onedrive.ScreenshotReserve)
	if err != nil {
		return nil, h.fail("read the mcdf library", err)
	}
	folders, err := q.ListMcdfFolders(ctx)
	if err != nil {
		return nil, h.fail("read the mcdf library", err)
	}
	files, err := q.ListMcdfFiles(ctx)
	if err != nil {
		return nil, h.fail("read the mcdf library", err)
	}
	linkRows, err := q.ListMcdfLinks(ctx)
	if err != nil {
		return nil, h.fail("read the mcdf library", err)
	}
	out := McdfLibrary{OneDrive: status, UsedBytes: used, LimitBytes: onedrive.LibraryBytes, Folders: make([]McdfFolder, 0, len(folders))}
	at := map[int64]int{}
	for _, f := range folders {
		at[f.ID] = len(out.Folders)
		out.Folders = append(out.Folders, h.toMcdfFolder(ctx, f))
	}
	for _, f := range files {
		if i, ok := at[f.FolderID]; ok {
			out.Folders[i].Files = append(out.Folders[i].Files, h.toMcdfFile(f))
			out.Folders[i].Bytes += f.McdfBytes + f.ScreenshotBytes
		}
	}
	for _, l := range linkRows {
		if i, ok := at[l.FolderID]; ok {
			out.Folders[i].Links = append(out.Folders[i].Links, h.toMcdfLink(ctx, l))
		}
	}
	return &mcdfLibraryOutput{Body: out}, nil
}

func (h handlers) toMcdfFolder(ctx context.Context, f *db.McdfFolder) McdfFolder {
	out := McdfFolder{
		ID: f.ID, Name: f.Name, ShareMissing: f.ShareMissing != 0, CreatedAt: f.CreatedAt,
		Files: []McdfFile{}, Links: []McdfUploadLink{},
	}
	if f.ShareSealed != "" && f.ShareMissing == 0 {
		if sealer := h.sealer(); sealer != nil {
			if link, err := sealer.Open(f.ShareSealed, mcdfSharePurpose(f.ID)); err == nil {
				out.ShareLink = &link
			} else {
				h.Logger.DebugContext(ctx, "a folder's link was sealed under another key", "folder", f.ID)
			}
		}
	}
	return out
}

func (h handlers) toMcdfFile(f *db.McdfFile) McdfFile {
	out := McdfFile{
		ID: f.ID, FolderID: f.FolderID, Name: f.Name, McdfBytes: f.McdfBytes, ScreenshotBytes: f.ScreenshotBytes,
		HasScreenshot: f.ScreenshotItemID != "", HasThumbnail: f.Thumbnail != "" && h.McdfThumbs.Has(f.Thumbnail),
		Comment: f.Comment, Via: f.LinkLabel, UploadedAt: f.UploadedAt,
	}
	if f.LinkID.Valid {
		out.LinkID = &f.LinkID.Int64
	}
	return out
}

func (h handlers) toMcdfLink(ctx context.Context, l *db.ListMcdfLinksRow) McdfUploadLink {
	out := McdfUploadLink{
		ID: l.ID, FolderID: l.FolderID, Label: l.Label, UploadsOpen: l.UploadsOpen != 0, CreatedAt: l.CreatedAt,
		LastUsedAt: l.LastUsedAt, Files: l.Files,
	}
	if sealer := h.sealer(); sealer != nil {
		if token, err := sealer.Open(l.TokenSealed, mcdfLinkPurpose(l.FolderID)); err == nil {
			link := uploadLinkURL(ctx, token)
			out.Link = &link
		} else {
			h.Logger.DebugContext(ctx, "an upload link was sealed under another key", "link", l.ID)
		}
	}
	return out
}

// uploadLinkURL is the address an upload link's token opens its page at.
func uploadLinkURL(ctx context.Context, token string) string {
	return requestOf(ctx).Site + "/u/" + token
}

func (h handlers) loadMcdfFolder(ctx context.Context, q *db.Queries, id int64) (*db.McdfFolder, error) {
	f, err := q.GetMcdfFolder(ctx, id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, noSuchMcdfFolder()
	}
	if err != nil {
		return nil, h.fail("read an mcdf folder", err)
	}
	return f, nil
}

// answerMcdfFolder reads folder id afresh, with its MCDFs and links.
func (h handlers) answerMcdfFolder(ctx context.Context, id int64) (*mcdfFolderOutput, error) {
	q := h.read()
	f, err := h.loadMcdfFolder(ctx, q, id)
	if err != nil {
		return nil, err
	}
	out := h.toMcdfFolder(ctx, f)
	files, err := q.ListMcdfFilesOfFolder(ctx, id)
	if err != nil {
		return nil, h.fail("read an mcdf folder", err)
	}
	for _, file := range files {
		out.Files = append(out.Files, h.toMcdfFile(file))
		out.Bytes += file.McdfBytes + file.ScreenshotBytes
	}
	linkRows, err := q.ListMcdfLinks(ctx)
	if err != nil {
		return nil, h.fail("read an mcdf folder", err)
	}
	for _, l := range linkRows {
		if l.FolderID == id {
			out.Links = append(out.Links, h.toMcdfLink(ctx, l))
		}
	}
	return &mcdfFolderOutput{Body: out}, nil
}

// checkMcdfFolderName refuses a name OneDrive would, or one another folder has.
func (h handlers) checkMcdfFolderName(ctx context.Context, name string, self int64) error {
	if msg := onedrive.CheckFolderName(name); msg != "" {
		return fieldProblem("body.name", name, msg)
	}
	folders, err := h.read().ListMcdfFolders(ctx)
	if err != nil {
		return h.fail("read the mcdf folders", err)
	}
	for _, f := range folders {
		if f.ID != self && strings.EqualFold(f.Name, name) {
			return folderNameTaken(name)
		}
	}
	return nil
}

func folderNameTaken(name string) error {
	msg := "Another folder has that name."
	return huma.Error409Conflict(msg, &huma.ErrorDetail{Location: "body.name", Value: name, Message: msg})
}

func (h handlers) createMcdfFolder(ctx context.Context, in *mcdfFolderCreateRequest) (*mcdfFolderOutput, error) {
	name := in.Body.Name
	if err := h.checkMcdfFolderName(ctx, name, 0); err != nil {
		return nil, err
	}
	// Detached: once the folder is in OneDrive, its record must be kept, or the folder go.
	ctx = context.WithoutCancel(ctx)
	it, err := h.OneDrive.MakeFolder(ctx, name)
	if errors.Is(err, onedrive.ErrNameTaken) {
		msg := "OneDrive's Senpan folder already holds a folder of that name. Choose another, or move that one out first."
		return nil, huma.Error409Conflict(msg, &huma.ErrorDetail{Location: "body.name", Value: name, Message: msg})
	}
	if err != nil {
		return nil, h.libraryProblem(err, "make an mcdf folder")
	}
	id, err := h.write().CreateMcdfFolder(ctx, db.CreateMcdfFolderParams{Name: name, ItemID: it.ID})
	if err != nil {
		if _, e := h.OneDrive.Remove(ctx, it.ID); e != nil {
			h.Logger.Warn("remove a folder whose record failed", "error", e)
		}
		if uniqueViolation(err) {
			return nil, folderNameTaken(name)
		}
		return nil, h.fail("keep an mcdf folder", err)
	}
	h.Logger.Info("mcdf folder made", "folder", id, "by", Who(ctx).Username)
	// A link Microsoft won't make leaves the folder without one, for the page to offer.
	if _, err := h.shareMcdfFolder(ctx, id, it.ID, ""); err != nil {
		h.Logger.Info("a new folder was left without its view-only link", "folder", id, "error", err)
	}
	return h.answerMcdfFolder(ctx, id)
}

// shareMcdfFolder makes a folder's view-only link, ending the one it had, and keeps it.
func (h handlers) shareMcdfFolder(ctx context.Context, id int64, itemID, permission string) (string, error) {
	sealer := h.sealer()
	if sealer == nil {
		return "", onedrive.ErrNotConfigured
	}
	link, perm, err := h.OneDrive.ShareFolder(ctx, itemID, permission)
	if err != nil {
		return "", err
	}
	n, err := h.write().SetMcdfFolderShare(ctx, db.SetMcdfFolderShareParams{
		ShareSealed: sealer.Seal(link, mcdfSharePurpose(id)), SharePermissionID: perm, ID: id,
	})
	if err != nil {
		return "", err
	}
	if n == 0 {
		return "", noSuchMcdfFolder()
	}
	return link, nil
}

func (h handlers) makeMcdfFolderLink(ctx context.Context, in *mcdfIDInput) (*mcdfShareOutput, error) {
	f, err := h.loadMcdfFolder(ctx, h.read(), in.ID)
	if err != nil {
		return nil, err
	}
	link, err := h.shareMcdfFolder(context.WithoutCancel(ctx), f.ID, f.ItemID, f.SharePermissionID)
	if errors.Is(err, onedrive.ErrGone) {
		return nil, huma.Error409Conflict("OneDrive no longer has this folder. The daily check makes it again; try then.")
	}
	if err != nil {
		return nil, h.libraryProblem(err, "make a folder's view-only link")
	}
	h.Logger.Info("mcdf folder link made", "folder", f.ID, "by", Who(ctx).Username)
	return &mcdfShareOutput{Body: McdfShareLink{Link: link}}, nil
}

func (h handlers) updateMcdfFolder(ctx context.Context, in *mcdfFolderUpdateRequest) (*mcdfFolderOutput, error) {
	f, err := h.loadMcdfFolder(ctx, h.read(), in.ID)
	if err != nil {
		return nil, err
	}
	name := in.Body.Name
	if name == f.Name {
		return h.answerMcdfFolder(ctx, f.ID)
	}
	if err := h.checkMcdfFolderName(ctx, name, f.ID); err != nil {
		return nil, err
	}
	ctx = context.WithoutCancel(ctx)
	err = h.OneDrive.Rename(ctx, f.ItemID, name)
	switch {
	case errors.Is(err, onedrive.ErrNameTaken):
		msg := "OneDrive's Senpan folder already holds something of that name."
		return nil, huma.Error409Conflict(msg, &huma.ErrorDetail{Location: "body.name", Value: name, Message: msg})
	case errors.Is(err, onedrive.ErrGone):
		return nil, huma.Error409Conflict("OneDrive no longer has this folder. The daily check makes it again; try then.")
	case err != nil:
		return nil, h.libraryProblem(err, "rename an mcdf folder")
	}
	n, err := h.write().RenameMcdfFolder(ctx, db.RenameMcdfFolderParams{Name: name, ID: f.ID})
	if err != nil || n == 0 {
		// Put OneDrive's name back, so the two agree.
		if e := h.OneDrive.Rename(ctx, f.ItemID, f.Name); e != nil {
			h.Logger.Warn("put a folder's name back in onedrive", "folder", f.ID, "error", e)
		}
		switch {
		case err == nil:
			return nil, noSuchMcdfFolder()
		case uniqueViolation(err):
			return nil, folderNameTaken(name)
		}
		return nil, h.fail("rename an mcdf folder", err)
	}
	return h.answerMcdfFolder(ctx, f.ID)
}

func (h handlers) deleteMcdfFolder(ctx context.Context, in *mcdfIDInput) (*mcdfRemovedOutput, error) {
	q := h.read()
	f, err := h.loadMcdfFolder(ctx, q, in.ID)
	if err != nil {
		return nil, err
	}
	files, err := q.ListMcdfFilesOfFolder(ctx, f.ID)
	if err != nil {
		return nil, h.fail("read an mcdf folder", err)
	}
	ctx = context.WithoutCancel(ctx)
	recycled, err := h.OneDrive.Remove(ctx, f.ItemID)
	if err != nil {
		return nil, h.libraryProblem(err, "delete an mcdf folder")
	}
	ups, err := q.ListMcdfUploadsOfFolder(ctx, f.ID)
	if err != nil {
		h.Logger.Error("read a folder's uploads", "folder", f.ID, "error", err)
	}
	if _, err := h.write().DeleteMcdfFolder(ctx, f.ID); err != nil {
		return nil, h.fail("delete an mcdf folder", err)
	}
	for _, u := range ups {
		h.OneDrive.CloseUpload(u.Session)
	}
	for _, file := range files {
		h.McdfThumbs.Remove(file.Thumbnail)
	}
	h.Logger.Info("mcdf folder deleted", "folder", f.ID, "recycled", recycled, "by", Who(ctx).Username)
	return &mcdfRemovedOutput{Body: McdfRemoved{Recycled: recycled}}, nil
}

// -- Upload links ---------------------------------------------------------------------

func (h handlers) answerMcdfLink(ctx context.Context, id int64) (*mcdfLinkOutput, error) {
	rows, err := h.read().ListMcdfLinks(ctx)
	if err != nil {
		return nil, h.fail("read an upload link", err)
	}
	for _, l := range rows {
		if l.ID == id {
			return &mcdfLinkOutput{Body: h.toMcdfLink(ctx, l)}, nil
		}
	}
	return nil, noSuchMcdfLink()
}

func (h handlers) createMcdfLink(ctx context.Context, in *mcdfLinkCreateRequest) (*mcdfLinkOutput, error) {
	f, err := h.loadMcdfFolder(ctx, h.read(), in.ID)
	if err != nil {
		return nil, err
	}
	label := strings.TrimSpace(in.Body.Label)
	if label == "" {
		return nil, fieldProblem("body.label", in.Body.Label, "Give it a label.")
	}
	sealer := h.sealer()
	if sealer == nil {
		h.Logger.Warn("an upload link was asked for, but the server has no seal key", "folder", f.ID)
		return nil, huma.Error500InternalServerError("This server can't make links: it has no seal key (APPSUITE_SEAL_KEY).")
	}
	token, hash, err := auth.NewLinkToken()
	if err != nil {
		return nil, h.fail("make an upload link", err)
	}
	id, err := h.write().CreateMcdfLink(context.WithoutCancel(ctx), db.CreateMcdfLinkParams{
		FolderID: f.ID, Label: label, TokenHash: hash, TokenSealed: sealer.Seal(token, mcdfLinkPurpose(f.ID)),
	})
	if err != nil {
		return nil, h.fail("make an upload link", err)
	}
	h.Logger.Info("mcdf upload link made", "folder", f.ID, "link", id, "by", Who(ctx).Username)
	return h.answerMcdfLink(ctx, id)
}

func (h handlers) updateMcdfLink(ctx context.Context, in *mcdfLinkChangeRequest) (*mcdfLinkOutput, error) {
	l, err := h.read().GetMcdfLink(ctx, in.ID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, noSuchMcdfLink()
	}
	if err != nil {
		return nil, h.fail("read an upload link", err)
	}
	label, open := l.Label, l.UploadsOpen
	if in.Body.Label != nil {
		label = strings.TrimSpace(*in.Body.Label)
		if label == "" {
			return nil, fieldProblem("body.label", *in.Body.Label, "Give it a label.")
		}
	}
	if in.Body.UploadsOpen != nil {
		open = boolInt(*in.Body.UploadsOpen)
	}
	n, err := h.write().UpdateMcdfLink(context.WithoutCancel(ctx), db.UpdateMcdfLinkParams{Label: label, UploadsOpen: open, ID: l.ID})
	if err != nil {
		return nil, h.fail("change an upload link", err)
	}
	if n == 0 {
		return nil, noSuchMcdfLink()
	}
	return h.answerMcdfLink(ctx, l.ID)
}

func (h handlers) deleteMcdfLink(ctx context.Context, in *mcdfIDInput) (*struct{}, error) {
	ctx = context.WithoutCancel(ctx)
	ups, err := h.read().ListMcdfUploadsOfLink(ctx, in.ID)
	if err != nil {
		return nil, h.fail("read an upload link's uploads", err)
	}
	// The rows go first, so a piece arriving meanwhile finds its upload gone.
	n, err := h.write().DeleteMcdfLink(ctx, in.ID)
	if err != nil {
		return nil, h.fail("revoke an upload link", err)
	}
	if n == 0 {
		return nil, noSuchMcdfLink()
	}
	h.endUploads(ctx, ups)
	h.Logger.Info("mcdf upload link revoked", "link", in.ID, "uploads", len(ups), "by", Who(ctx).Username)
	return nil, nil
}

// endUploads ends uploads whose rows are gone, at Microsoft: each session let go, and a
// file that all arrived but was never finished deleted, while OneDrive can be reached.
func (h handlers) endUploads(ctx context.Context, ups []*db.ListMcdfUploadsOfLinkRow) {
	for _, u := range ups {
		h.OneDrive.CloseUpload(u.Session)
		if u.FileID != "" {
			if _, err := h.OneDrive.Remove(ctx, u.FileID); err != nil {
				h.Logger.Warn("delete an upload's file never finished", "upload", u.ID, "error", err)
			}
		}
	}
}

// -- Files ------------------------------------------------------------------------------

func (h handlers) loadMcdfFile(ctx context.Context, id int64) (*db.McdfFile, error) {
	f, err := h.read().GetMcdfFile(ctx, id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, noSuchMcdfFile()
	}
	if err != nil {
		return nil, h.fail("read an mcdf", err)
	}
	return f, nil
}

func (h handlers) downloadMcdfFile(ctx context.Context, in *mcdfIDInput) (*redirectOutput, error) {
	f, err := h.loadMcdfFile(ctx, in.ID)
	if err != nil {
		return nil, err
	}
	url, err := h.OneDrive.DownloadURL(ctx, f.McdfItemID)
	if errors.Is(err, onedrive.ErrGone) {
		return nil, huma.Error404NotFound("OneDrive no longer has this MCDF. The daily check takes it out of the library.")
	}
	if err != nil {
		return nil, h.libraryProblem(err, "download an mcdf")
	}
	return redirectTo(url), nil
}

func (h handlers) getMcdfScreenshot(ctx context.Context, in *mcdfIDInput) (*mcdfBodyOutput, error) {
	f, err := h.loadMcdfFile(ctx, in.ID)
	if err != nil {
		return nil, err
	}
	if f.ScreenshotItemID == "" {
		return nil, huma.Error404NotFound("This MCDF has no screenshot.")
	}
	body, it, err := h.OneDrive.Download(ctx, f.ScreenshotItemID, maxMcdfShotRead)
	if errors.Is(err, onedrive.ErrGone) {
		return nil, huma.Error404NotFound("OneDrive no longer has this screenshot.")
	}
	if err != nil {
		return nil, h.libraryProblem(err, "read a screenshot")
	}
	return &mcdfBodyOutput{Body: func(c huma.Context) {
		defer func() { _ = body.Close() }() // read to the end or abandoned; nothing to report
		_, w := humago.Unwrap(c)
		hdr := w.Header()
		hdr.Set("Content-Type", f.ScreenshotType)
		hdr.Set("Content-Length", strconv.FormatInt(it.Size, 10))
		hdr.Set("X-Content-Type-Options", "nosniff")
		hdr.Set("Cache-Control", "private, max-age=3600")
		w.WriteHeader(http.StatusOK)
		if _, err := io.Copy(w, body); err != nil {
			h.Logger.Debug("send a screenshot", "error", err)
		}
	}}, nil
}

func (h handlers) getMcdfThumbnail(ctx context.Context, in *mcdfIDInput) (*mcdfBodyOutput, error) {
	f, err := h.loadMcdfFile(ctx, in.ID)
	if err != nil {
		return nil, err
	}
	file, info, err := h.McdfThumbs.Open(f.Thumbnail)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, huma.Error404NotFound("This MCDF has no thumbnail yet: the daily check makes it again.")
	}
	if err != nil {
		return nil, h.fail("open a thumbnail", err)
	}
	return &mcdfBodyOutput{Body: func(c huma.Context) {
		defer func() { _ = file.Close() }() // read only
		r, w := humago.Unwrap(c)
		hdr := w.Header()
		hdr.Set("Content-Type", "image/jpeg")
		hdr.Set("X-Content-Type-Options", "nosniff")
		hdr.Set("Cache-Control", "private, max-age=86400")
		hdr.Set("ETag", fileTag(info))
		http.ServeContent(w, r, "", info.ModTime(), file)
	}}, nil
}

func (h handlers) deleteMcdfFile(ctx context.Context, in *mcdfIDInput) (*mcdfRemovedOutput, error) {
	f, err := h.loadMcdfFile(ctx, in.ID)
	if err != nil {
		return nil, err
	}
	ctx = context.WithoutCancel(ctx)
	if f.ScreenshotItemID != "" {
		if _, err := h.OneDrive.Remove(ctx, f.ScreenshotItemID); err != nil {
			return nil, h.libraryProblem(err, "delete a screenshot")
		}
	}
	recycled, err := h.OneDrive.Remove(ctx, f.McdfItemID)
	if err != nil {
		return nil, h.libraryProblem(err, "delete an mcdf")
	}
	if _, err := h.write().DeleteMcdfFile(ctx, f.ID); err != nil {
		return nil, h.fail("delete an mcdf", err)
	}
	h.McdfThumbs.Remove(f.Thumbnail)
	h.Logger.Info("mcdf deleted", "mcdf", f.ID, "recycled", recycled, "by", Who(ctx).Username)
	return &mcdfRemovedOutput{Body: McdfRemoved{Recycled: recycled}}, nil
}

// -- The upload page ---------------------------------------------------------------------

// grantedMcdfLink reads an upload link for a browser that opened it: a 404, as for a
// link that isn't there, for one that didn't.
func (h handlers) grantedMcdfLink(ctx context.Context, id int64) (*db.GetMcdfLinkRow, error) {
	if !links.Holds(ctx, h.Sessions, links.Grant{Kind: links.Upload, ID: id}) {
		return nil, noSuchMcdfLink()
	}
	l, err := h.read().GetMcdfLink(ctx, id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, noSuchMcdfLink()
	}
	if err != nil {
		return nil, h.fail("read an upload link", err)
	}
	return l, nil
}

// grantedMcdfUpload reads an upload for a browser that opened its link.
func (h handlers) grantedMcdfUpload(ctx context.Context, id int64) (*db.GetMcdfUploadRow, error) {
	u, err := h.read().GetMcdfUpload(ctx, id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, noSuchMcdfUpload()
	}
	if err != nil {
		return nil, h.fail("read an upload", err)
	}
	if !links.Holds(ctx, h.Sessions, links.Grant{Kind: links.Upload, ID: u.LinkID}) {
		return nil, noSuchMcdfUpload()
	}
	return u, nil
}

func (h handlers) getPublicMcdfLink(ctx context.Context, in *mcdfIDInput) (*publicMcdfLinkOutput, error) {
	l, err := h.grantedMcdfLink(ctx, in.ID)
	if err != nil {
		return nil, err
	}
	return &publicMcdfLinkOutput{Body: PublicMcdfLink{
		ID: l.ID, FolderName: l.FolderName, Label: l.Label, UploadsOpen: l.UploadsOpen != 0,
		Available: h.OneDrive.Available(ctx) == nil, MaxMcdfBytes: onedrive.MaxMcdfBytes,
		MaxScreenshotBytes: onedrive.MaxScreenshotBytes, MaxComment: onedrive.MaxComment, PieceBytes: h.OneDrive.PieceBytes(),
	}}, nil
}

func (h handlers) uploadState(id, received, bytes int64) *mcdfUploadOutput {
	return &mcdfUploadOutput{Body: McdfUploadState{ID: id, Received: received, Bytes: bytes, PieceBytes: h.OneDrive.PieceBytes()}}
}

func (h handlers) startMcdfUpload(ctx context.Context, in *mcdfUploadStartRequest) (*mcdfUploadOutput, error) {
	ip := requestOf(ctx).IP
	if wait := retryAfter(h.McdfUploadLimit, ip); wait > 0 {
		h.Logger.Warn("mcdf upload held back", "ip", ip)
		return nil, tooMany(wait, "Too many uploads started from here. Try again later.")
	}
	if h.McdfUploadLimit != nil {
		h.McdfUploadLimit.Fail(ip)
	}
	l, err := h.grantedMcdfLink(ctx, in.ID)
	if err != nil {
		return nil, err
	}
	if l.UploadsOpen == 0 {
		return nil, mcdfPaused()
	}
	if !h.turnstile(ctx, in.Body.TurnstileToken, ip) {
		h.Logger.Warn("turnstile check failed", "ip", ip, "where", "mcdf upload")
		return nil, huma.Error403Forbidden("The bot check didn't pass. Complete it and try again.")
	}
	file := in.Body
	base, ok := onedrive.FileBase(strings.TrimSpace(file.FileName))
	if !ok || utf8.RuneCountInString(file.FileName) > maxMcdfFileName {
		return nil, fieldProblem("body.fileName", file.FileName, "Choose a .mcdf file.")
	}
	if file.Bytes > onedrive.MaxMcdfBytes {
		return nil, fieldProblem("body.bytes", file.Bytes, "An MCDF is at most 2 GB.")
	}
	if err := h.OneDrive.Available(ctx); err != nil {
		return nil, h.libraryProblem(err, "start an mcdf upload")
	}
	ctx = context.WithoutCancel(ctx)
	if out, err := h.carryOnMcdfUpload(ctx, l.ID, file); out != nil || err != nil {
		return out, err
	}
	q := h.read()
	used, err := q.McdfBytesUsed(ctx, onedrive.ScreenshotReserve)
	if err != nil {
		return nil, h.fail("read the library's size", err)
	}
	if used+file.Bytes+onedrive.ScreenshotReserve > onedrive.LibraryBytes {
		return nil, mcdfFull()
	}
	session, err := h.OneDrive.OpenUpload(ctx, l.FolderItemID, base+onedrive.McdfExt)
	if errors.Is(err, onedrive.ErrGone) {
		return nil, huma.Error503ServiceUnavailable("This folder is missing from OneDrive. Try again tomorrow, once the daily check has made it again.")
	}
	if err != nil {
		return nil, h.libraryProblem(err, "start an mcdf upload")
	}
	var id int64
	// Counted again inside the write lock, with this upload's row in, so two uploads at
	// once can't both take the last of the room.
	err = h.transact(ctx, func(q *db.Queries) error {
		var err error
		id, err = q.CreateMcdfUpload(ctx, db.CreateMcdfUploadParams{
			FolderID: l.FolderID, LinkID: l.ID, FileName: file.FileName, FileModified: file.FileModified,
			Bytes: file.Bytes, Session: session,
		})
		if err != nil {
			return err
		}
		used, err := q.McdfBytesUsed(ctx, onedrive.ScreenshotReserve)
		if err != nil {
			return err
		}
		if used > onedrive.LibraryBytes {
			return mcdfFull()
		}
		return q.TouchMcdfLink(ctx, l.ID)
	})
	if err != nil {
		h.OneDrive.CloseUpload(session)
		return nil, h.statusOr(err, "start an mcdf upload")
	}
	h.Logger.Info("mcdf upload started", "upload", id, "link", l.ID, "bytes", file.Bytes)
	return h.uploadState(id, 0, file.Bytes), nil
}

// carryOnMcdfUpload finds the upload of this file under way through the link and
// answers where it stands; nothing when there is none, or OneDrive no longer has it.
func (h handlers) carryOnMcdfUpload(ctx context.Context, linkID int64, file McdfUploadStart) (*mcdfUploadOutput, error) {
	id, err := h.read().FindMcdfUpload(ctx, db.FindMcdfUploadParams{
		LinkID: linkID, FileName: file.FileName, FileModified: file.FileModified, Bytes: file.Bytes,
	})
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, h.fail("find an upload", err)
	}
	u, err := h.read().GetMcdfUpload(ctx, id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, h.fail("read an upload", err)
	}
	if u.FileID != "" {
		return h.uploadState(u.ID, u.Bytes, u.Bytes), nil
	}
	at, err := h.OneDrive.UploadAt(ctx, u.Session)
	switch {
	case errors.Is(err, onedrive.ErrSession):
		// Microsoft let it go: it starts again.
		if _, err := h.write().DeleteMcdfUpload(ctx, u.ID); err != nil {
			return nil, h.fail("drop an upload", err)
		}
		return nil, nil
	case err != nil:
		return nil, h.libraryProblem(err, "carry on an mcdf upload")
	}
	if _, err := h.write().SetMcdfUploadReceived(ctx, db.SetMcdfUploadReceivedParams{Received: at, ID: u.ID}); err != nil {
		return nil, h.fail("note an upload's progress", err)
	}
	h.Logger.Info("mcdf upload carried on", "upload", u.ID, "received", at)
	return h.uploadState(u.ID, at, u.Bytes), nil
}

// countingReader counts what is read from a piece's body and keeps the error it ended
// with, to tell a piece that didn't all arrive from a refusal of Microsoft's.
type countingReader struct {
	r   io.Reader
	n   int64
	err error
}

func (c *countingReader) Read(p []byte) (int, error) {
	n, err := c.r.Read(p)
	c.n += int64(n)
	if err != nil && !errors.Is(err, io.EOF) {
		c.err = err
	}
	return n, err
}

func (h handlers) sendMcdfPiece(ctx context.Context, in *mcdfPieceInput) (*mcdfUploadOutput, error) {
	u, err := h.grantedMcdfUpload(ctx, in.ID)
	if err != nil {
		return nil, err
	}
	if u.UploadsOpen == 0 {
		return nil, mcdfPaused()
	}
	size, n := h.OneDrive.PieceBytes(), in.length
	if n < 0 {
		return nil, huma.NewError(http.StatusLengthRequired, "Send the piece with its Content-Length.")
	}
	if in.Offset%size != 0 || in.Offset >= u.Bytes || n != min(size, u.Bytes-in.Offset) {
		return nil, huma.Error422UnprocessableEntity(fmt.Sprintf(
			"A piece starts where the one before it ended and is %d bytes long, or the rest of the file for the last.", size))
	}
	// A piece OneDrive has already: a repeat after a lost answer.
	if u.FileID != "" || in.Offset+n <= u.Received {
		return h.uploadState(u.ID, u.Received, u.Bytes), nil
	}
	if in.Offset != u.Received {
		return nil, huma.Error409Conflict("That piece starts past what OneDrive has. Choose the same file again to carry on from where it stopped.")
	}
	// What is written after OneDrive answers must be kept, whether or not the browser
	// waits for it.
	keep := context.WithoutCancel(ctx)
	stream := io.LimitReader(in.body, n)
	if in.Offset == 0 {
		br := bufio.NewReaderSize(stream, 4096)
		head, _ := br.Peek(int(min(mcdfSniffBytes, n))) // a short read is judged on what came
		if !uploads.IsMCDF(head) {
			h.dropMcdfUpload(keep, u.ID, u.Session, "")
			return nil, huma.Error422UnprocessableEntity("This isn't an MCDF file. Choose the .mcdf Mare Synchronos saved.")
		}
		stream = br
	}
	piece := &countingReader{r: stream}
	next, item, err := h.OneDrive.SendPiece(ctx, u.Session, in.Offset, u.Bytes, piece, n)
	if piece.err != nil {
		return nil, huma.Error400BadRequest("The piece didn't all arrive. Send it again.")
	}
	switch {
	case errors.Is(err, onedrive.ErrOffset):
		if _, e := h.write().SetMcdfUploadReceived(keep, db.SetMcdfUploadReceivedParams{Received: next, ID: u.ID}); e != nil {
			h.Logger.Error("note an upload's progress", "upload", u.ID, "error", e)
		}
		return nil, huma.Error409Conflict("OneDrive expects another piece. Choose the same file again to carry on from where it stopped.")
	case errors.Is(err, onedrive.ErrSession):
		h.dropMcdfUpload(keep, u.ID, "", "")
		return nil, huma.Error404NotFound("OneDrive no longer has this upload. Start it again.")
	case errors.Is(err, onedrive.ErrNoRoom), errors.Is(err, onedrive.ErrNameTaken):
		// Kindred's finding of 2026-12-07: the session never names the file's size, so a
		// drive without the room refuses a piece (507), which ends the upload.
		h.dropMcdfUpload(keep, u.ID, u.Session, "")
		return nil, h.libraryProblem(err, "send a piece of an mcdf")
	case err != nil:
		return nil, h.libraryProblem(err, "send a piece of an mcdf")
	}
	if item.ID == "" {
		rows, err := h.write().SetMcdfUploadReceived(keep, db.SetMcdfUploadReceivedParams{Received: next, ID: u.ID})
		if err != nil {
			return nil, h.fail("note an upload's progress", err)
		}
		if rows == 0 {
			// Revoked or given up on meanwhile.
			h.OneDrive.CloseUpload(u.Session)
			return nil, noSuchMcdfUpload()
		}
		return h.uploadState(u.ID, next, u.Bytes), nil
	}
	rows, err := h.write().SetMcdfUploadArrived(keep, db.SetMcdfUploadArrivedParams{FileID: item.ID, ItemName: item.Name, ID: u.ID})
	if err != nil {
		return nil, h.fail("note an upload's file", err)
	}
	if rows == 0 {
		// Revoked or given up on meanwhile: the file is nobody's.
		if _, err := h.OneDrive.Remove(keep, item.ID); err != nil {
			h.Logger.Warn("delete the file of an upload revoked meanwhile", "upload", u.ID, "error", err)
		}
		return nil, noSuchMcdfUpload()
	}
	h.Logger.Info("mcdf upload arrived", "upload", u.ID, "bytes", u.Bytes)
	return h.uploadState(u.ID, u.Bytes, u.Bytes), nil
}

// dropMcdfUpload ends an upload: its row, its session at Microsoft when given, and a
// file that all arrived when given.
func (h handlers) dropMcdfUpload(ctx context.Context, id int64, session, fileID string) {
	if _, err := h.write().DeleteMcdfUpload(ctx, id); err != nil {
		h.Logger.Error("drop an upload", "upload", id, "error", err)
	}
	if session != "" {
		h.OneDrive.CloseUpload(session)
	}
	if fileID != "" {
		if _, err := h.OneDrive.Remove(ctx, fileID); err != nil {
			h.Logger.Warn("delete an upload's file never finished", "upload", id, "error", err)
		}
	}
}

func (h handlers) finishMcdfUpload(ctx context.Context, in *mcdfFinishRequest) (*mcdfFinishedOutput, error) {
	form := in.RawBody.Data()
	defer func() { _ = form.Screenshot.Close() }() // read in full below; nothing to report on close
	u, err := h.grantedMcdfUpload(ctx, in.ID)
	if err != nil {
		return nil, err
	}
	if u.UploadsOpen == 0 {
		return nil, mcdfPaused()
	}
	if u.FileID == "" {
		return nil, huma.Error409Conflict("The MCDF hasn't all arrived yet. Send the rest of it first.")
	}
	comment := strings.TrimSpace(strings.ReplaceAll(form.Comment, "\r\n", "\n"))
	if utf8.RuneCountInString(comment) > onedrive.MaxComment {
		return nil, fieldProblem("body.comment", nil, "A comment is at most 2,000 characters.")
	}
	data, err := io.ReadAll(io.LimitReader(form.Screenshot, onedrive.MaxScreenshotBytes+1))
	if err != nil {
		return nil, h.fail("read a screenshot", err)
	}
	if len(data) > onedrive.MaxScreenshotBytes {
		return nil, huma.Error413RequestEntityTooLarge("That screenshot is over 32 MB.")
	}
	checked, thumb, err := h.checkScreenshot(ctx, data)
	if err != nil {
		return nil, err
	}
	// Detached: once the screenshot is in OneDrive, the MCDF's record must be kept, or
	// the screenshot go.
	ctx = context.WithoutCancel(ctx)
	name := u.ItemName
	if len(name) > len(onedrive.McdfExt) && strings.EqualFold(name[len(name)-len(onedrive.McdfExt):], onedrive.McdfExt) {
		name = name[:len(name)-len(onedrive.McdfExt)]
	}
	shot, err := h.OneDrive.PutFile(ctx, u.FolderItemID, name+onedrive.ScreenshotExt(checked.Type), checked.Type, checked.Data)
	if err != nil {
		return nil, h.libraryProblem(err, "put a screenshot")
	}
	thumbName, err := h.McdfThumbs.Save(thumb)
	if err != nil {
		h.removeQuietly(ctx, shot.ID)
		return nil, h.fail("save a thumbnail", err)
	}
	err = h.transact(ctx, func(q *db.Queries) error {
		n, err := q.DeleteMcdfUpload(ctx, u.ID)
		if err != nil {
			return err
		}
		if n == 0 {
			// Revoked, given up on or finished meanwhile: whoever ended it saw to its MCDF.
			return noSuchMcdfUpload()
		}
		_, err = q.CreateMcdfFile(ctx, db.CreateMcdfFileParams{
			FolderID: u.FolderID, LinkID: sql.NullInt64{Int64: u.LinkID, Valid: true}, LinkLabel: u.LinkLabel, Name: name,
			McdfItemID: u.FileID, McdfBytes: u.Bytes, ScreenshotItemID: shot.ID, ScreenshotBytes: shot.Size,
			ScreenshotType: checked.Type, Thumbnail: thumbName, Comment: comment,
		})
		return err
	})
	if err != nil {
		h.removeQuietly(ctx, shot.ID)
		h.McdfThumbs.Remove(thumbName)
		return nil, h.statusOr(err, "keep an mcdf")
	}
	h.Logger.Info("mcdf arrived in the library", "upload", u.ID, "folder", u.FolderID, "link", u.LinkID)
	// The upload page's own write tells the staff pages itself.
	ResourceChanged(h.Live, "mcdf")
	return &mcdfFinishedOutput{Body: McdfFinished{Name: name}}, nil
}

// checkScreenshot judges a screenshot from its bytes and makes its thumbnail, one at a
// time, so the screenshots waiting don't pile up in memory beside the one being decoded.
func (h handlers) checkScreenshot(ctx context.Context, data []byte) (uploads.Checked, []byte, error) {
	release, err := h.OneDrive.ScreenshotTurn(ctx)
	if err != nil {
		return uploads.Checked{}, nil, err
	}
	defer release()
	checked, err := uploads.CheckImage(data, uploads.ImageRule{Types: screenshotTypes})
	switch {
	case errors.Is(err, uploads.ErrTooLarge):
		return uploads.Checked{}, nil, fieldProblem("body.screenshot", nil,
			"That screenshot is too large: "+uploads.TooLarge+".")
	case errors.Is(err, uploads.ErrNotImage):
		return uploads.Checked{}, nil, fieldProblem("body.screenshot", nil, "The screenshot must be a PNG, JPEG or WebP image.")
	case err != nil:
		return uploads.Checked{}, nil, h.fail("check a screenshot", err)
	}
	thumb, err := uploads.Thumbnail(checked.Data)
	if errors.Is(err, uploads.ErrNotImage) {
		// Only a WebP gets this far: its header alone has been read until now.
		return uploads.Checked{}, nil, fieldProblem("body.screenshot", nil,
			"That screenshot can't be opened. Send an ordinary PNG, JPEG or WebP image, not an animated one.")
	}
	if err != nil {
		return uploads.Checked{}, nil, h.fail("make a thumbnail", err)
	}
	return checked, thumb, nil
}

// removeQuietly deletes an item from OneDrive that nothing will hold, logging a failure.
func (h handlers) removeQuietly(ctx context.Context, id string) {
	if _, err := h.OneDrive.Remove(ctx, id); err != nil {
		h.Logger.Warn("delete an item nothing holds from onedrive", "error", err)
	}
}

func (h handlers) cancelMcdfUpload(ctx context.Context, in *mcdfIDInput) (*struct{}, error) {
	u, err := h.grantedMcdfUpload(ctx, in.ID)
	if err != nil {
		return nil, err
	}
	ctx = context.WithoutCancel(ctx)
	n, err := h.write().DeleteMcdfUpload(ctx, u.ID)
	if err != nil {
		return nil, h.fail("give up an upload", err)
	}
	if n == 0 {
		return nil, noSuchMcdfUpload()
	}
	h.OneDrive.CloseUpload(u.Session)
	if u.FileID != "" {
		h.removeQuietly(ctx, u.FileID)
	}
	return nil, nil
}
