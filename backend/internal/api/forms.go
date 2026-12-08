package api

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"mime"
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
	"app-suite/internal/forms"
	"app-suite/internal/links"
	"app-suite/internal/permissions"
	"app-suite/internal/random"
	"app-suite/internal/seal"
	"app-suite/internal/xlsx"
)

// Forms: staff build a form of sections and questions, some shown only when an earlier
// answer says so (internal/forms), and share it by a secret link, /f/<token>
// (internal/links). Opening the link grants the browser's session the form, and only
// a session holding the grant reads the form and sends a response to it. Each save of
// the questions is a new revision, and every response keeps the revision it was
// answered on, so the responses table reads each answer as it was asked.

var formTags = []string{"Forms"}

// The most a form's title, description and confirmation hold, in characters.
const (
	maxFormTitle        = 200
	maxFormDescription  = 10000
	maxFormConfirmation = 5000
)

// maxFormResponseBytes caps a response's body: the answers of the largest form.
const maxFormResponseBytes = 256 << 10

// The content types an export is written as.
const (
	csvType  = "text/csv; charset=utf-8"
	xlsxType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
)

// Form is a form as the Forms page's staff see it in the list.
type Form struct {
	ID            int64   `json:"id" doc:"The form's id."`
	Title         string  `json:"title" doc:"The form's title."`
	Description   string  `json:"description" doc:"Shown above its first section (Markdown)."`
	Confirmation  string  `json:"confirmation" doc:"Shown to whoever sends a response, once it is sent (Markdown)."`
	Status        string  `json:"status" enum:"draft,open,closed" doc:"draft is being built and takes no responses; open takes them inside its window until it is full; closed takes none."`
	AvailableFrom *string `json:"availableFrom" nullable:"true" doc:"When it starts taking responses, RFC 3339 in UTC; null for no limit."`
	AvailableTo   *string `json:"availableTo" nullable:"true" doc:"When it stops taking responses, RFC 3339 in UTC; null for no end."`
	MaxResponses  int64   `json:"maxResponses" doc:"The most responses it takes; 0 for no limit."`
	Responses     int64   `json:"responses" doc:"How many responses it holds."`
	Revision      int64   `json:"revision" doc:"The number of its current revision of questions, which save-form-definition names."`
	HasLink       bool    `json:"hasLink" doc:"Whether it has a link to open it from."`
	Refusal       string  `json:"refusal" enum:",draft,closed,upcoming,ended,full" doc:"Why it takes no responses now: a draft, closed, before or after its window, or full. Empty when it takes them."`
	CreatedAt     string  `json:"createdAt" doc:"When it was made, RFC 3339 in UTC."`
	UpdatedAt     string  `json:"updatedAt" doc:"When it was last changed, RFC 3339 in UTC."`
}

// FormDetail is a form with its questions and its link.
type FormDetail struct {
	Form
	Definition forms.Definition `json:"definition" doc:"Its questions, as its current revision has them."`
	Link       *string          `json:"link" nullable:"true" doc:"Its link, to copy again. Null when it has none, or when the link was made under another seal key (one pulled from production into development, say): make a new one."`
}

// FormList is every form, newest first.
type FormList struct {
	Forms []Form `json:"forms" doc:"Every form, newest first."`
}

// FormCreateInput is what a new form starts from.
type FormCreateInput struct {
	Title string `json:"title" minLength:"1" maxLength:"200" doc:"The form's title."`
}

// FormInput is what a form's settings edit; its status, questions and link have their
// own operations.
type FormInput struct {
	Title         string  `json:"title" minLength:"1" maxLength:"200" doc:"The form's title."`
	Description   string  `json:"description" maxLength:"10000" doc:"Shown above its first section (Markdown)."`
	Confirmation  string  `json:"confirmation" maxLength:"5000" doc:"Shown to whoever sends a response, once it is sent (Markdown)."`
	AvailableFrom *string `json:"availableFrom,omitempty" nullable:"true" doc:"When it starts taking responses, RFC 3339; null or left out for no limit."`
	AvailableTo   *string `json:"availableTo,omitempty" nullable:"true" doc:"When it stops taking responses, RFC 3339; null or left out for no end."`
	MaxResponses  int64   `json:"maxResponses" minimum:"0" maximum:"100000" doc:"The most responses it takes; 0 for no limit."`
}

// FormChanges are the changes a patch sends.
type FormChanges struct {
	Status string `json:"status" enum:"draft,open,closed" doc:"Where the form stands: draft takes no responses, open takes them inside its window until it is full, closed takes none."`
}

// FormDefinitionInput is a save of a form's questions.
type FormDefinitionInput struct {
	Revision   int64            `json:"revision" minimum:"1" doc:"The number of the revision these questions were edited from. One no longer current is a 409: another page has saved them since."`
	Definition forms.Definition `json:"definition" doc:"The form's questions."`
}

// FormLink is a form's link.
type FormLink struct {
	Link string `json:"link" doc:"The address that opens the form for answering."`
}

// FormResponseColumn is one question's column in a form's responses table.
type FormResponseColumn struct {
	Key     string `json:"key" doc:"The question's key."`
	Label   string `json:"label" doc:"The question, as the current revision asks it, or as the last revision that had it."`
	Section string `json:"section" doc:"The title of the section it is in; Section N for an untitled one."`
	Removed bool   `json:"removed" doc:"Whether the current revision no longer has it."`
}

// FormResponseRow is one response in a form's responses table.
type FormResponseRow struct {
	ID          int64             `json:"id" doc:"The response's id."`
	SubmittedAt string            `json:"submittedAt" doc:"When it was sent, RFC 3339 in UTC."`
	Revision    int64             `json:"revision" doc:"The number of the revision of questions it answered."`
	Cells       map[string]string `json:"cells" doc:"Its answers as they read, by question key: a choice as its option's label, a multiple choice as A; B, yes or no as Yes or No, a character as Name @ World. A question it didn't answer has none."`
}

// FormResponses is a form's responses as a table, each answer read against the
// revision it was answered on, so the page and the exports read alike.
type FormResponses struct {
	Columns   []FormResponseColumn `json:"columns" doc:"A column per question of the current revision, in its order, then one per removed question that a response answered."`
	Responses []FormResponseRow    `json:"responses" doc:"Every response, newest first."`
}

// PublicForm is a form as whoever opened its link sees it.
type PublicForm struct {
	ID             int64             `json:"id" doc:"The form's id."`
	Title          string            `json:"title" doc:"The form's title."`
	Description    string            `json:"description" doc:"Shown above its first section (Markdown)."`
	AvailableFrom  *string           `json:"availableFrom" nullable:"true" doc:"When it starts taking responses, RFC 3339 in UTC; null for no limit."`
	AvailableTo    *string           `json:"availableTo" nullable:"true" doc:"When it stops taking responses, RFC 3339 in UTC; null for no end."`
	Refusal        string            `json:"refusal" enum:",draft,closed,upcoming,ended,full" doc:"Why it takes no responses now: not opened yet, closed, before or after its window, or full. Empty when it takes them."`
	RefusalMessage string            `json:"refusalMessage" doc:"That reason as the page says it; empty when it takes responses."`
	Revision       int64             `json:"revision" doc:"The number of the revision of questions it asks, which a response names; 0 when it takes no responses."`
	Definition     *forms.Definition `json:"definition,omitempty" doc:"Its questions; left out when it takes no responses."`
}

// FormResponseInput is a response to a form.
type FormResponseInput struct {
	Revision       int64          `json:"revision" minimum:"1" doc:"The number of the revision of questions answered, from get-public-form. One no longer current is a 409, and the page reads the questions again."`
	Answers        map[string]any `json:"answers" doc:"The answers, by question key: text as a string, a number, an option's key, a list of option keys for a multiple choice, true or false, a date as YYYY-MM-DD, a character as {name, world}. Answers to questions not shown are dropped."`
	TurnstileToken string         `json:"turnstileToken,omitempty" maxLength:"2048" doc:"The Cloudflare Turnstile response, when the check is on (GET /config gives its site key)."`
}

// FormSent is what sending a response answers.
type FormSent struct {
	Confirmation string `json:"confirmation" doc:"The form's confirmation (Markdown); empty for none."`
}

type formIDInput struct {
	ID int64 `path:"id" doc:"The form's id."`
}

type formResponseIDInput struct {
	ID         int64 `path:"id" doc:"The form's id."`
	ResponseID int64 `path:"responseId" doc:"The response's id."`
}

type formCreateRequest struct{ Body FormCreateInput }

type formSaveInput struct {
	ID   int64 `path:"id" doc:"The form's id."`
	Body FormInput
}

type formChangeInput struct {
	ID   int64 `path:"id" doc:"The form's id."`
	Body FormChanges
}

type formDefinitionRequest struct {
	ID   int64 `path:"id" doc:"The form's id."`
	Body FormDefinitionInput
}

type formExportInput struct {
	ID     int64  `path:"id" doc:"The form's id."`
	Format string `query:"format" enum:"csv,xlsx" default:"csv" doc:"csv for a CSV file, xlsx for an Excel workbook."`
}

type formResponseRequest struct {
	ID   int64 `path:"id" doc:"The form's id."`
	Body FormResponseInput
}

type formListOutput struct{ Body FormList }

type formOutput struct{ Body FormDetail }

type formLinkOutput struct{ Body FormLink }

type formResponsesOutput struct{ Body FormResponses }

type publicFormOutput struct{ Body PublicForm }

type formSentOutput struct{ Body FormSent }

// formExportOutput is a file the handler writes itself, with its own headers.
type formExportOutput struct {
	Body func(ctx huma.Context)
}

func (h handlers) registerForms(api huma.API) {
	page := huma.Middlewares{h.permitted(api, permissions.AtelierForms)}
	guarded := []int{http.StatusUnauthorized, http.StatusForbidden}
	notFound := slices.Concat(guarded, []int{http.StatusNotFound})
	invalid := slices.Concat(notFound, []int{http.StatusUnprocessableEntity})
	binary := &huma.Schema{Type: "string", Format: "binary"}

	huma.Register(api, huma.Operation{
		OperationID: "list-forms", Method: http.MethodGet, Path: "/forms",
		Summary: "Every form", Description: "Newest first, each with its responses counted.",
		Tags: formTags, Security: secured, Middlewares: page, Errors: guarded,
	}, h.listForms)
	huma.Register(api, huma.Operation{
		OperationID: "create-form", Method: http.MethodPost, Path: "/forms",
		Summary: "Make a form", Description: "A draft with one empty section, no link and no window.",
		Tags: formTags, DefaultStatus: http.StatusCreated, Security: secured, Middlewares: page,
		Errors: slices.Concat(guarded, []int{http.StatusUnprocessableEntity}),
	}, h.createForm)
	huma.Register(api, huma.Operation{
		OperationID: "get-form", Method: http.MethodGet, Path: "/forms/{id}",
		Summary: "One form", Description: "With its current questions and its link, to copy again.",
		Tags: formTags, Security: secured, Middlewares: page, Errors: notFound,
	}, h.getForm)
	huma.Register(api, huma.Operation{
		OperationID: "update-form", Method: http.MethodPut, Path: "/forms/{id}",
		Summary: "Replace a form's settings",
		Description: "Its title, description, confirmation, window and most responses. Its status, questions and " +
			"link are kept: change-form, save-form-definition and make-form-link change those. A most responses " +
			"below the responses it holds leaves it full.",
		Tags: formTags, Security: secured, Middlewares: page, Errors: invalid,
	}, h.updateForm)
	huma.Register(api, huma.Operation{
		OperationID: "change-form", Method: http.MethodPatch, Path: "/forms/{id}",
		Summary: "Open, close or draft a form", Description: "Its responses are kept whatever its status.",
		Tags: formTags, Security: secured, Middlewares: page, Errors: invalid,
	}, h.changeForm)
	huma.Register(api, huma.Operation{
		OperationID: "delete-form", Method: http.MethodDelete, Path: "/forms/{id}",
		Summary: "Delete a form", Description: "Its revisions and responses go with it, and its link opens nothing.",
		Tags: formTags, DefaultStatus: http.StatusNoContent, Security: secured, Middlewares: page, Errors: notFound,
	}, h.deleteForm)
	huma.Register(api, huma.Operation{
		OperationID: "save-form-definition", Method: http.MethodPut, Path: "/forms/{id}/definition",
		Summary: "Save a form's questions",
		Description: "A change makes a new revision, which responses sent from then on answer; a save that changes " +
			"nothing makes none. Each response keeps the revision it answered, so editing a form with responses is " +
			"safe, but a question with answers can't change its type (add a new question instead). A revision no " +
			"longer current is a 409: another page saved since. A problem is a 422 whose location is the path to it " +
			"(body.definition.sections[1].questions[2].showIf.rules[0].question).",
		Tags: formTags, Security: secured, Middlewares: page,
		MaxBodyBytes: forms.MaxDefinitionBytes + 16<<10,
		Errors:       slices.Concat(invalid, []int{http.StatusConflict, http.StatusRequestEntityTooLarge}),
	}, h.saveFormDefinition)
	huma.Register(api, huma.Operation{
		OperationID: "duplicate-form", Method: http.MethodPost, Path: "/forms/{id}/duplicate",
		Summary:     "Copy a form",
		Description: "A draft titled (Copy), with the same questions, settings and most responses, and no link, window or responses.",
		Tags:        formTags, DefaultStatus: http.StatusCreated, Security: secured, Middlewares: page, Errors: notFound,
	}, h.duplicateForm)
	huma.Register(api, huma.Operation{
		OperationID: "make-form-link", Method: http.MethodPost, Path: "/forms/{id}/link",
		Summary: "Make a form a new link",
		Description: "The old link opens nothing from now on, and whoever opened it can no longer read the form or " +
			"send a response. The link is kept sealed, so get-form gives it again. A server without a seal key " +
			"(APPSUITE_SEAL_KEY) makes none (500).",
		Tags: formTags, DefaultStatus: http.StatusCreated, Security: secured, Middlewares: page,
		Errors: slices.Concat(notFound, []int{http.StatusInternalServerError}),
	}, h.makeFormLink)
	huma.Register(api, huma.Operation{
		OperationID: "delete-form-link", Method: http.MethodDelete, Path: "/forms/{id}/link",
		Summary:     "Take a form's link away",
		Description: "It opens nothing from now on, and whoever opened it can no longer read the form or send a response.",
		Tags:        formTags, DefaultStatus: http.StatusNoContent, Security: secured, Middlewares: page, Errors: notFound,
	}, h.deleteFormLink)
	huma.Register(api, huma.Operation{
		OperationID: "list-form-responses", Method: http.MethodGet, Path: "/forms/{id}/responses",
		Summary: "A form's responses",
		Description: "As a table: a column per question, and a row per response with each answer read against the " +
			"revision it was answered on. The exports read the same.",
		Tags: formTags, Security: secured, Middlewares: page, Errors: notFound,
	}, h.listFormResponses)
	huma.Register(api, huma.Operation{
		OperationID: "export-form-responses", Method: http.MethodGet, Path: "/forms/{id}/responses/export",
		Summary: "Download a form's responses",
		Description: "Every response, as a CSV file or an Excel workbook, read as list-form-responses reads them, " +
			"Submitted first. A cell a spreadsheet would read as a formula is written as text.",
		Tags: formTags, Security: secured, Middlewares: page, Errors: invalid,
		Responses: map[string]*huma.Response{"200": {Description: "The file.", Content: map[string]*huma.MediaType{
			"text/csv": {Schema: binary},
			xlsxType:   {Schema: binary},
		}}},
	}, h.exportFormResponses)
	huma.Register(api, huma.Operation{
		OperationID: "delete-all-form-responses", Method: http.MethodDelete, Path: "/forms/{id}/responses/all",
		Summary: "Delete every response to a form",
		Tags:    formTags, Security: secured, Middlewares: page, Errors: notFound,
	}, h.deleteAllFormResponses)
	huma.Register(api, huma.Operation{
		OperationID: "delete-form-response", Method: http.MethodDelete, Path: "/forms/{id}/responses/{responseId}",
		Summary: "Delete a response",
		Tags:    formTags, DefaultStatus: http.StatusNoContent, Security: secured, Middlewares: page, Errors: notFound,
	}, h.deleteFormResponse)
	huma.Register(api, huma.Operation{
		OperationID: "get-public-form", Method: http.MethodGet, Path: "/forms/{id}/public",
		Summary: "A form, for answering",
		Description: "For a browser whose session opened the form's current link; any other is a 404, as for a form " +
			"that isn't there. Its questions come only while it takes responses; otherwise it says why not.",
		Tags: formTags, Middlewares: huma.Middlewares{public}, Errors: []int{http.StatusNotFound},
	}, h.getPublicForm)
	huma.Register(api, huma.Operation{
		OperationID: "send-form-response", Method: http.MethodPost, Path: "/forms/{id}/responses",
		Summary: "Send a response to a form",
		Description: "For a browser whose session opened the form's current link; any other is a 404. Answers to " +
			"questions not shown are dropped; a question shown and required, or an answer that doesn't fit its " +
			"question, is a 422 at body.answers.<key>. A form that takes no responses now, or whose questions have " +
			"changed since the revision named, is a 409. Twenty tries from one address in ten minutes, sent or not " +
			"(429, with Retry-After).",
		Tags: formTags, DefaultStatus: http.StatusCreated, MaxBodyBytes: maxFormResponseBytes,
		Errors: []int{http.StatusForbidden, http.StatusNotFound, http.StatusConflict, http.StatusRequestEntityTooLarge,
			http.StatusUnprocessableEntity, http.StatusTooManyRequests},
	}, h.sendFormResponse)
}

func noSuchForm() error { return huma.Error404NotFound("There is no such form.") }

// formLinkPurpose is what a form's sealed link is bound to: its form, so a sealed link
// can't be moved to another form's row.
func formLinkPurpose(id int64) seal.Purpose {
	return seal.Purpose("form-link/" + strconv.FormatInt(id, 10))
}

// newFormKey is a fresh key for a section, question or option, as the builder makes.
func newFormKey() string {
	const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789"
	b := make([]byte, 8)
	for i := range b {
		b[i] = alphabet[random.IntN(len(alphabet))]
	}
	return string(b)
}

// loadForm reads a form with its current questions; a 404 when there is none.
func (h handlers) loadForm(ctx context.Context, q *db.Queries, id int64) (*db.GetFormRow, error) {
	f, err := q.GetForm(ctx, id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, noSuchForm()
	}
	if err != nil {
		return nil, h.fail("read a form", err)
	}
	return f, nil
}

// definitionOf decodes a stored definition.
func definitionOf(raw string) (forms.Definition, error) {
	var def forms.Definition
	if err := json.Unmarshal([]byte(raw), &def); err != nil {
		return forms.Definition{}, fmt.Errorf("decode a form's definition: %w", err)
	}
	return def, nil
}

// refusal is why f takes no response at now: "" when it takes one.
func refusal(f *db.GetFormRow, now time.Time) string {
	return forms.Refusal(f.Status, deref(f.AvailableFrom), deref(f.AvailableTo), f.MaxResponses, f.ResponseCount, now)
}

func formOf(f *db.GetFormRow, now time.Time) Form {
	return Form{
		ID: f.ID, Title: f.Title, Description: f.Description, Confirmation: f.Confirmation, Status: f.Status,
		AvailableFrom: f.AvailableFrom, AvailableTo: f.AvailableTo, MaxResponses: f.MaxResponses,
		Responses: f.ResponseCount, Revision: f.Revision, HasLink: f.HasLink != 0, Refusal: refusal(f, now),
		CreatedAt: f.CreatedAt, UpdatedAt: f.UpdatedAt,
	}
}

// formDetail is f as get-form answers it, its link opened when this server's key can.
func (h handlers) formDetail(ctx context.Context, f *db.GetFormRow) (FormDetail, error) {
	def, err := definitionOf(f.Definition)
	if err != nil {
		return FormDetail{}, h.fail("read a form", err)
	}
	out := FormDetail{Form: formOf(f, time.Now().UTC()), Definition: def}
	if f.HasLink != 0 && h.Sealer != nil {
		if sealer := h.Sealer(); sealer != nil {
			token, err := sealer.Open(f.LinkSealed, formLinkPurpose(f.ID))
			if err == nil {
				link := formLinkURL(ctx, token)
				out.Link = &link
			} else {
				h.Logger.Debug("a form's link was sealed under another key", "form", f.ID)
			}
		}
	}
	return out, nil
}

// formLinkURL is the address a form's link token opens it at.
func formLinkURL(ctx context.Context, token string) string {
	return requestOf(ctx).Site + "/f/" + token
}

// answerForm reads form id afresh and answers it as get-form does.
func (h handlers) answerForm(ctx context.Context, id int64) (*formOutput, error) {
	f, err := h.loadForm(ctx, h.read(), id)
	if err != nil {
		return nil, err
	}
	out, err := h.formDetail(ctx, f)
	if err != nil {
		return nil, err
	}
	return &formOutput{Body: out}, nil
}

// granted reports whether this request's session opened f's current link.
func (h handlers) granted(ctx context.Context, f *db.GetFormRow) bool {
	return f.HasLink != 0 && links.Holds(ctx, h.Sessions, links.Grant{Kind: links.Form, ID: f.ID, Generation: f.LinkGeneration})
}

// grantedForm reads a form for a browser that opened its link: a 404, as for a form
// that isn't there, for one that didn't.
func (h handlers) grantedForm(ctx context.Context, q *db.Queries, id int64) (*db.GetFormRow, error) {
	f, err := h.loadForm(ctx, q, id)
	if err != nil {
		return nil, err
	}
	if !h.granted(ctx, f) {
		return nil, noSuchForm()
	}
	return f, nil
}

// detailProblems turns the forms package's problems into a 422's details, each at
// prefix and its path.
func detailProblems(prefix string, problems []forms.Problem) []error {
	out := make([]error, 0, len(problems))
	for _, p := range problems {
		out = append(out, &huma.ErrorDetail{Location: prefix + p.Path, Message: p.Message})
	}
	return out
}

func (h handlers) listForms(ctx context.Context, _ *struct{}) (*formListOutput, error) {
	rows, err := h.read().ListForms(ctx)
	if err != nil {
		return nil, h.fail("list the forms", err)
	}
	now := time.Now().UTC()
	out := FormList{Forms: make([]Form, 0, len(rows))}
	for _, r := range rows {
		out.Forms = append(out.Forms, formOf(&db.GetFormRow{
			ID: r.ID, Title: r.Title, Description: r.Description, Confirmation: r.Confirmation, Status: r.Status,
			AvailableFrom: r.AvailableFrom, AvailableTo: r.AvailableTo, MaxResponses: r.MaxResponses,
			HasLink: r.HasLink, CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt, Revision: r.Revision,
			ResponseCount: r.ResponseCount,
		}, now))
	}
	return &formListOutput{Body: out}, nil
}

// addRevision saves def as the form's next revision and makes it current.
func addRevision(ctx context.Context, q *db.Queries, formID int64, def forms.Definition) error {
	raw, err := json.Marshal(def)
	if err != nil {
		return err
	}
	rev, err := q.AddFormRevision(ctx, db.AddFormRevisionParams{FormID: formID, Definition: string(raw)})
	if err != nil {
		return err
	}
	return q.SetFormRevision(ctx, db.SetFormRevisionParams{RevisionID: sql.NullInt64{Int64: rev.ID, Valid: true}, ID: formID})
}

// newForm makes a draft form with def as its first revision and answers its id.
func newForm(ctx context.Context, q *db.Queries, p db.CreateFormParams, def forms.Definition) (int64, error) {
	id, err := q.CreateForm(ctx, p)
	if err != nil {
		return 0, err
	}
	return id, addRevision(ctx, q, id, def)
}

func (h handlers) createForm(ctx context.Context, in *formCreateRequest) (*formOutput, error) {
	title := strings.TrimSpace(in.Body.Title)
	if title == "" {
		return nil, huma.Error422UnprocessableEntity("The form can't be made as it is.",
			&huma.ErrorDetail{Location: "body.title", Value: in.Body.Title, Message: "A form needs a title."})
	}
	// The builder's starting point, put through the rules every save is.
	def, _ := forms.Check(forms.Definition{V: forms.Format, Sections: []forms.Section{{Key: newFormKey()}}})
	ctx = context.WithoutCancel(ctx)
	var id int64
	err := h.transact(ctx, func(q *db.Queries) error {
		var err error
		id, err = newForm(ctx, q, db.CreateFormParams{Title: title}, def)
		return err
	})
	if err != nil {
		return nil, h.fail("make a form", err)
	}
	return h.answerForm(ctx, id)
}

func (h handlers) getForm(ctx context.Context, in *formIDInput) (*formOutput, error) {
	return h.answerForm(ctx, in.ID)
}

func (h handlers) updateForm(ctx context.Context, in *formSaveInput) (*formOutput, error) {
	b := in.Body
	var problems []error
	title := strings.TrimSpace(b.Title)
	if title == "" {
		problems = append(problems, &huma.ErrorDetail{Location: "body.title", Value: b.Title, Message: "A form needs a title."})
	}
	from, to, bad := availabilityWindow(b.AvailableFrom, b.AvailableTo)
	problems = append(problems, bad...)
	if len(problems) > 0 {
		return nil, huma.Error422UnprocessableEntity("The form can't be saved as it is.", problems...)
	}
	ctx = context.WithoutCancel(ctx)
	n, err := h.write().UpdateForm(ctx, db.UpdateFormParams{
		Title: title, Description: strings.TrimSpace(b.Description), Confirmation: strings.TrimSpace(b.Confirmation),
		AvailableFrom: from, AvailableTo: to, MaxResponses: b.MaxResponses, ID: in.ID,
	})
	if err != nil {
		return nil, h.fail("save a form", err)
	}
	if n == 0 {
		return nil, noSuchForm()
	}
	return h.answerForm(ctx, in.ID)
}

func (h handlers) changeForm(ctx context.Context, in *formChangeInput) (*formOutput, error) {
	ctx = context.WithoutCancel(ctx)
	n, err := h.write().SetFormStatus(ctx, db.SetFormStatusParams{Status: in.Body.Status, ID: in.ID})
	if err != nil {
		return nil, h.fail("set a form's status", err)
	}
	if n == 0 {
		return nil, noSuchForm()
	}
	return h.answerForm(ctx, in.ID)
}

func (h handlers) deleteForm(ctx context.Context, in *formIDInput) (*struct{}, error) {
	n, err := h.write().DeleteForm(context.WithoutCancel(ctx), in.ID)
	if err != nil {
		return nil, h.fail("delete a form", err)
	}
	if n == 0 {
		return nil, noSuchForm()
	}
	return nil, nil
}

func (h handlers) saveFormDefinition(ctx context.Context, in *formDefinitionRequest) (*formOutput, error) {
	def, problems := forms.Check(in.Body.Definition)
	if len(problems) > 0 {
		return nil, huma.Error422UnprocessableEntity("The questions can't be saved as they are.",
			detailProblems("body.definition.", problems)...)
	}
	raw, err := json.Marshal(def)
	if err != nil {
		return nil, h.fail("save a form's questions", err)
	}
	if len(raw) > forms.MaxDefinitionBytes {
		return nil, huma.Error422UnprocessableEntity("The questions can't be saved as they are.", &huma.ErrorDetail{
			Location: "body.definition",
			Message:  fmt.Sprintf("A form's questions come to at most %d KiB.", forms.MaxDefinitionBytes>>10),
		})
	}
	ctx = context.WithoutCancel(ctx)
	// Inside the write lock, so a response can't arrive between the checks and the save.
	err = h.transact(ctx, func(q *db.Queries) error {
		f, err := h.loadForm(ctx, q, in.ID)
		if err != nil {
			return err
		}
		if f.Revision != in.Body.Revision {
			return huma.Error409Conflict("These questions were saved from another page since you opened them. " +
				"Reload to see them, then make your changes again.")
		}
		if f.Definition == string(raw) {
			return nil
		}
		if problems, err := typeChanges(ctx, q, f, def); err != nil || len(problems) > 0 {
			if err != nil {
				return err
			}
			return huma.Error422UnprocessableEntity("The questions can't be saved as they are.", problems...)
		}
		return addRevision(ctx, q, in.ID, def)
	})
	if err != nil {
		return nil, h.statusOr(err, "save a form's questions")
	}
	return h.answerForm(ctx, in.ID)
}

// typeChanges are the questions of def whose type differs from the current revision's
// while a response answers them: their answers would no longer read as that type.
// Only the current revision is compared, which is what the builder edits; a response
// is always read against its own revision.
func typeChanges(ctx context.Context, q *db.Queries, f *db.GetFormRow, def forms.Definition) ([]error, error) {
	current, err := definitionOf(f.Definition)
	if err != nil {
		return nil, err
	}
	types := map[string]string{}
	for _, s := range current.Sections {
		for _, qu := range s.Questions {
			types[qu.Key] = qu.Type
		}
	}
	var problems []error
	for i, s := range def.Sections {
		for j, qu := range s.Questions {
			was, ok := types[qu.Key]
			if !ok || was == qu.Type {
				continue
			}
			answered, err := q.FormQuestionAnswered(ctx, db.FormQuestionAnsweredParams{FormID: f.ID, QuestionKey: qu.Key})
			if err != nil {
				return nil, err
			}
			if answered {
				problems = append(problems, &huma.ErrorDetail{
					Location: fmt.Sprintf("body.definition.sections[%d].questions[%d].type", i, j), Value: qu.Type,
					Message: "This question has answers, so its type can't change. Add a new question instead.",
				})
			}
		}
	}
	return problems, nil
}

// statusOr answers a problem a transaction returned as it is, and any other error as
// the failure of what.
func (h handlers) statusOr(err error, what string) error {
	var problem huma.StatusError
	if errors.As(err, &problem) {
		return problem
	}
	return h.fail(what, err)
}

// copyTitle is title with " (Copy)" after it, shortened to fit a title.
func copyTitle(title string) string {
	const suffix = " (Copy)"
	room := maxFormTitle - utf8.RuneCountInString(suffix)
	if utf8.RuneCountInString(title) > room {
		title = strings.TrimSpace(string([]rune(title)[:room]))
	}
	return title + suffix
}

func (h handlers) duplicateForm(ctx context.Context, in *formIDInput) (*formOutput, error) {
	ctx = context.WithoutCancel(ctx)
	var id int64
	err := h.transact(ctx, func(q *db.Queries) error {
		f, err := h.loadForm(ctx, q, in.ID)
		if err != nil {
			return err
		}
		def, err := definitionOf(f.Definition)
		if err != nil {
			return err
		}
		id, err = newForm(ctx, q, db.CreateFormParams{
			Title: copyTitle(f.Title), Description: f.Description, Confirmation: f.Confirmation, MaxResponses: f.MaxResponses,
		}, def)
		return err
	})
	if err != nil {
		return nil, h.statusOr(err, "copy a form")
	}
	return h.answerForm(ctx, id)
}

func (h handlers) makeFormLink(ctx context.Context, in *formIDInput) (*formLinkOutput, error) {
	var sealer *seal.Sealer
	if h.Sealer != nil {
		sealer = h.Sealer()
	}
	if sealer == nil {
		h.Logger.Warn("a form link was asked for, but the server has no seal key", "form", in.ID)
		return nil, huma.Error500InternalServerError("This server can't make links: it has no seal key (APPSUITE_SEAL_KEY).")
	}
	token, hash, err := auth.NewLinkToken()
	if err != nil {
		return nil, h.fail("make a form's link", err)
	}
	n, err := h.write().SetFormLink(context.WithoutCancel(ctx), db.SetFormLinkParams{
		LinkHash: sql.NullString{String: hash, Valid: true}, LinkSealed: sealer.Seal(token, formLinkPurpose(in.ID)), ID: in.ID,
	})
	if err != nil {
		return nil, h.fail("make a form's link", err)
	}
	if n == 0 {
		return nil, noSuchForm()
	}
	h.Logger.Info("form link made", "form", in.ID, "by", Who(ctx).Username)
	return &formLinkOutput{Body: FormLink{Link: formLinkURL(ctx, token)}}, nil
}

func (h handlers) deleteFormLink(ctx context.Context, in *formIDInput) (*struct{}, error) {
	n, err := h.write().DeleteFormLink(context.WithoutCancel(ctx), in.ID)
	if err != nil {
		return nil, h.fail("take a form's link away", err)
	}
	if n == 0 {
		return nil, noSuchForm()
	}
	return nil, nil
}

// formTable reads form id's responses as a table.
func (h handlers) formTable(ctx context.Context, id int64) (*db.GetFormRow, []forms.Column, []forms.Row, error) {
	q := h.read()
	f, err := h.loadForm(ctx, q, id)
	if err != nil {
		return nil, nil, nil, err
	}
	current, err := definitionOf(f.Definition)
	if err != nil {
		return nil, nil, nil, h.fail("read a form", err)
	}
	revRows, err := q.ListFormRevisions(ctx, id)
	if err != nil {
		return nil, nil, nil, h.fail("read a form's revisions", err)
	}
	revisions := make([]forms.Revision, 0, len(revRows))
	for _, r := range revRows {
		def, err := definitionOf(r.Definition)
		if err != nil {
			return nil, nil, nil, h.fail("read a form's revisions", err)
		}
		revisions = append(revisions, forms.Revision{ID: r.ID, Number: r.Number, Definition: def})
	}
	respRows, err := q.ListFormResponses(ctx, id)
	if err != nil {
		return nil, nil, nil, h.fail("read a form's responses", err)
	}
	responses := make([]forms.Response, 0, len(respRows))
	for _, r := range respRows {
		var answers map[string]any
		if err := json.Unmarshal([]byte(r.Answers), &answers); err != nil {
			return nil, nil, nil, h.fail("read a form's responses", err)
		}
		responses = append(responses, forms.Response{ID: r.ID, RevisionID: r.RevisionID, SubmittedAt: r.SubmittedAt, Answers: answers})
	}
	cols, rows := forms.Table(current, revisions, responses)
	return f, cols, rows, nil
}

func (h handlers) listFormResponses(ctx context.Context, in *formIDInput) (*formResponsesOutput, error) {
	_, cols, rows, err := h.formTable(ctx, in.ID)
	if err != nil {
		return nil, err
	}
	out := FormResponses{
		Columns:   make([]FormResponseColumn, 0, len(cols)),
		Responses: make([]FormResponseRow, 0, len(rows)),
	}
	for _, c := range cols {
		out.Columns = append(out.Columns, FormResponseColumn{Key: c.Key, Label: c.Label, Section: c.Section, Removed: c.Removed})
	}
	for _, r := range rows {
		out.Responses = append(out.Responses, FormResponseRow{ID: r.ID, SubmittedAt: r.SubmittedAt, Revision: r.Revision, Cells: r.Cells})
	}
	return &formResponsesOutput{Body: out}, nil
}

// exportName is the file an export of the form titled title is saved as, on day.
func exportName(title, ext string, day time.Time) string {
	clean := strings.Map(func(r rune) rune {
		if r < ' ' || r == 0x7f || strings.ContainsRune(`/\:*?"<>|`, r) {
			return ' '
		}
		return r
	}, title)
	clean = strings.Join(strings.Fields(clean), " ")
	if clean == "" {
		clean = "Form"
	}
	return fmt.Sprintf("%s responses %s.%s", clean, day.Format(time.DateOnly), ext)
}

// workbook writes the responses as an Excel workbook, Submitted as a date.
func workbook(title string, cols []forms.Column, rows []forms.Row) ([]byte, error) {
	sheet := xlsx.Sheet{Name: xlsx.SheetName(title), Header: forms.Header(cols), Rows: make([][]xlsx.Cell, 0, len(rows))}
	for _, r := range rows {
		cells := make([]xlsx.Cell, 0, len(cols)+1)
		if t, err := time.Parse(time.RFC3339, r.SubmittedAt); err == nil {
			cells = append(cells, xlsx.Time(t))
		} else {
			cells = append(cells, xlsx.Text(r.SubmittedAt))
		}
		for _, c := range forms.Cells(cols, r) {
			cells = append(cells, xlsx.Text(c))
		}
		sheet.Rows = append(sheet.Rows, cells)
	}
	var buf bytes.Buffer
	if err := xlsx.Write(&buf, sheet); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func (h handlers) exportFormResponses(ctx context.Context, in *formExportInput) (*formExportOutput, error) {
	f, cols, rows, err := h.formTable(ctx, in.ID)
	if err != nil {
		return nil, err
	}
	var body []byte
	contentType, ext := csvType, "csv"
	if in.Format == "xlsx" {
		contentType, ext = xlsxType, "xlsx"
		if body, err = workbook(f.Title, cols, rows); err != nil {
			return nil, h.fail("write a form's responses", err)
		}
	} else {
		body = forms.CSV(cols, rows)
	}
	disposition := mime.FormatMediaType("attachment", map[string]string{"filename": exportName(f.Title, ext, time.Now().UTC())})
	return &formExportOutput{Body: func(c huma.Context) {
		_, w := humago.Unwrap(c)
		hdr := w.Header()
		hdr.Set("Content-Type", contentType)
		hdr.Set("Content-Disposition", disposition)
		hdr.Set("Content-Length", strconv.Itoa(len(body)))
		hdr.Set("X-Content-Type-Options", "nosniff")
		// The responses are staff's alone, and change with each one sent.
		hdr.Set("Cache-Control", "no-store")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(body) // nobody is left to tell when the client has gone
	}}, nil
}

func (h handlers) deleteFormResponse(ctx context.Context, in *formResponseIDInput) (*struct{}, error) {
	n, err := h.write().DeleteFormResponse(context.WithoutCancel(ctx), db.DeleteFormResponseParams{ID: in.ResponseID, FormID: in.ID})
	if err != nil {
		return nil, h.fail("delete a form's response", err)
	}
	if n == 0 {
		return nil, huma.Error404NotFound("There is no such response.")
	}
	return nil, nil
}

func (h handlers) deleteAllFormResponses(ctx context.Context, in *formIDInput) (*deletedCountOutput, error) {
	if _, err := h.loadForm(ctx, h.read(), in.ID); err != nil {
		return nil, err
	}
	n, err := h.write().DeleteFormResponses(context.WithoutCancel(ctx), in.ID)
	if err != nil {
		return nil, h.fail("delete a form's responses", err)
	}
	return &deletedCountOutput{Body: DeletedCount{Deleted: n}}, nil
}

// -- The public side -----------------------------------------------------------------

func (h handlers) getPublicForm(ctx context.Context, in *formIDInput) (*publicFormOutput, error) {
	f, err := h.grantedForm(ctx, h.read(), in.ID)
	if err != nil {
		return nil, err
	}
	reason := refusal(f, time.Now().UTC())
	out := PublicForm{
		ID: f.ID, Title: f.Title, Description: f.Description, AvailableFrom: f.AvailableFrom, AvailableTo: f.AvailableTo,
		Refusal: reason, RefusalMessage: forms.RefusalMessage(reason),
	}
	if reason == "" {
		def, err := definitionOf(f.Definition)
		if err != nil {
			return nil, h.fail("read a form", err)
		}
		out.Revision, out.Definition = f.Revision, &def
	}
	return &publicFormOutput{Body: out}, nil
}

func (h handlers) sendFormResponse(ctx context.Context, in *formResponseRequest) (*formSentOutput, error) {
	ip := requestOf(ctx).IP
	if wait := retryAfter(h.FormSubmitLimit, ip); wait > 0 {
		h.Logger.Warn("form response held back", "ip", ip)
		return nil, tooMany(wait, "Too many responses from here. Try again later.")
	}
	// Every try counts, sent or not, so nobody can flood a form.
	if h.FormSubmitLimit != nil {
		h.FormSubmitLimit.Fail(ip)
	}
	if _, err := h.grantedForm(ctx, h.read(), in.ID); err != nil {
		return nil, err
	}
	if !h.turnstile(ctx, in.Body.TurnstileToken, ip) {
		h.Logger.Warn("turnstile check failed", "ip", ip, "where", "form response")
		return nil, huma.Error403Forbidden("The bot check didn't pass. Complete it and try again.")
	}
	ctx = context.WithoutCancel(ctx)
	var confirmation string
	// Inside the write lock, so the last place of a form with a most can't be taken
	// twice, and the questions can't change between the check and the save.
	err := h.transact(ctx, func(q *db.Queries) error {
		f, err := h.grantedForm(ctx, q, in.ID)
		if err != nil {
			return err
		}
		if reason := refusal(f, time.Now().UTC()); reason != "" {
			return huma.Error409Conflict(forms.RefusalMessage(reason))
		}
		if f.Revision != in.Body.Revision {
			return huma.Error409Conflict("This form's questions changed while you were answering them. " +
				"Your answers are kept: check them and send again.")
		}
		def, err := definitionOf(f.Definition)
		if err != nil {
			return err
		}
		kept, problems := forms.CheckResponse(def, in.Body.Answers)
		if len(problems) > 0 {
			return huma.Error422UnprocessableEntity("Some answers need another look.", detailProblems("body.", problems)...)
		}
		raw, err := json.Marshal(kept)
		if err != nil {
			return err
		}
		if _, err := q.AddFormResponse(ctx, db.AddFormResponseParams{FormID: f.ID, RevisionID: f.RevisionID, Answers: string(raw)}); err != nil {
			return err
		}
		confirmation = f.Confirmation
		return nil
	})
	if err != nil {
		return nil, h.statusOr(err, "save a form's response")
	}
	// The server's write middleware leaves the public response out, so tell the page.
	ResourceChanged(h.Live, "forms")
	return &formSentOutput{Body: FormSent{Confirmation: confirmation}}, nil
}
