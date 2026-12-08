package server_test

import (
	"archive/zip"
	"bytes"
	"encoding/csv"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"

	"app-suite/internal/api"
	"app-suite/internal/seal"
)

// -- Forms -----------------------------------------------------------------------------

func formPath(id int64, tail string) string {
	return fmt.Sprintf("/api/v1/forms/%d", id) + tail
}

// newFormsEnv is a test server with a seal key, signed in as the admin.
func newFormsEnv(t *testing.T) *testEnv {
	t.Helper()
	env := newTestEnv(t)
	sealer, err := seal.New(seal.NewKey())
	if err != nil {
		t.Fatal(err)
	}
	env.srv.SetSealer(sealer)
	env.loginAdmin(t)
	return env
}

// createForm makes a form titled title (201) and answers it.
func (e *testEnv) createForm(t *testing.T, title string) api.FormDetail {
	t.Helper()
	var f api.FormDetail
	decodeInto(t, e.postJSON(t, "/api/v1/forms", map[string]any{"title": title}), http.StatusCreated, &f)
	return f
}

// openForm sets a form's status to open.
func (e *testEnv) openForm(t *testing.T, id int64) {
	t.Helper()
	decodeInto(t, e.patchJSON(t, formPath(id, ""), map[string]any{"status": "open"}), http.StatusOK, nil)
}

// saveQuestions saves def as a form's questions over revision, and answers the form.
func (e *testEnv) saveQuestions(t *testing.T, id, revision int64, def map[string]any, want int) api.FormDetail {
	t.Helper()
	var f api.FormDetail
	decodeInto(t, e.putJSON(t, formPath(id, "/definition"), map[string]any{"revision": revision, "definition": def}), want, &f)
	return f
}

// question is a question as a save sends it; over replaces or adds fields.
func question(key, kind, label string, over map[string]any) map[string]any {
	q := map[string]any{"key": key, "type": kind, "label": label, "help": "", "required": false}
	for k, v := range over {
		q[k] = v
	}
	return q
}

// options are a choice question's options, each key with its label.
func options(pairs ...string) []any {
	out := []any{}
	for i := 0; i+1 < len(pairs); i += 2 {
		out = append(out, map[string]any{"key": pairs[i], "label": pairs[i+1]})
	}
	return out
}

// gposeQuestions is a form asking who you are, whether you have posed before, and
// about it only if you have.
func gposeQuestions() map[string]any {
	return map[string]any{"v": 1, "sections": []any{map[string]any{
		"key": "s1aaaaaa", "title": "About you", "description": "",
		"questions": []any{
			question("qchar001", "character", "Who are you?", map[string]any{"required": true}),
			question("qposed01", "single_choice", "Have you posed before?", map[string]any{
				"required": true, "options": options("oyes0001", "Yes", "ono00001", "No"),
			}),
			question("qtell001", "long_text", "Tell us about it", map[string]any{
				"required": true,
				"showIf":   map[string]any{"match": "all", "rules": []any{map[string]any{"question": "qposed01", "op": "equals", "value": "oyes0001"}}},
			}),
		},
	}}}
}

// visitor is a browser with no account, which stops at each redirect.
func visitor(t *testing.T, e *testEnv) *http.Client {
	t.Helper()
	c := newClient(t, e)
	c.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	return c
}

// follow opens link in c's browser and answers where the server sends it.
func follow(t *testing.T, c *http.Client, e *testEnv, link string) string {
	t.Helper()
	u, err := url.Parse(link)
	if err != nil {
		t.Fatal(err)
	}
	resp, err := c.Get(e.url(u.Path))
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusSeeOther {
		t.Fatalf("GET %s: %d, want 303", u.Path, resp.StatusCode)
	}
	return resp.Header.Get("Location")
}

// makeLink gives a form a new link and answers it.
func (e *testEnv) makeLink(t *testing.T, id int64) string {
	t.Helper()
	var l api.FormLink
	decodeInto(t, e.postJSON(t, formPath(id, "/link"), nil), http.StatusCreated, &l)
	return l.Link
}

// send sends answers to form id as c, over revision.
func send(t *testing.T, c *http.Client, e *testEnv, id, revision int64, answers map[string]any) *http.Response {
	t.Helper()
	return reqAs(t, c, e, http.MethodPost, formPath(id, "/responses"), map[string]any{"revision": revision, "answers": answers})
}

// problemAt reports whether a problem's errors name location.
func problemAt(t *testing.T, resp *http.Response, want int, location string) bool {
	t.Helper()
	var p struct {
		Errors []struct {
			Location string `json:"location"`
		} `json:"errors"`
	}
	decodeInto(t, resp, want, &p)
	for _, e := range p.Errors {
		if e.Location == location {
			return true
		}
	}
	t.Logf("errors: %+v", p.Errors)
	return false
}

// The Forms page's permission guards every staff operation.
func TestFormsGuard(t *testing.T) {
	env := newFormsEnv(t)
	id := env.createForm(t, "Gpose sign-up").ID
	env.signOut(t)

	staff := []struct{ method, path string }{
		{http.MethodGet, "/api/v1/forms"},
		{http.MethodPost, "/api/v1/forms"},
		{http.MethodGet, formPath(id, "")},
		{http.MethodPut, formPath(id, "")},
		{http.MethodPatch, formPath(id, "")},
		{http.MethodDelete, formPath(id, "")},
		{http.MethodPut, formPath(id, "/definition")},
		{http.MethodPost, formPath(id, "/duplicate")},
		{http.MethodPost, formPath(id, "/link")},
		{http.MethodDelete, formPath(id, "/link")},
		{http.MethodGet, formPath(id, "/responses")},
		{http.MethodGet, formPath(id, "/responses/export")},
		{http.MethodDelete, formPath(id, "/responses/all")},
		{http.MethodDelete, formPath(id, "/responses/1")},
	}
	for _, c := range staff {
		if got := status(env.reqJSON(t, c.method, c.path, map[string]any{})); got != http.StatusUnauthorized {
			t.Errorf("%s %s signed out: %d, want 401", c.method, c.path, got)
		}
	}
	addAccount(t, env, "carrd", "correct horse battery", []string{"atelier-carrd"})
	env.signIn(t, "carrd", "correct horse battery")
	for _, c := range staff {
		if got := status(env.reqJSON(t, c.method, c.path, map[string]any{})); got != http.StatusForbidden {
			t.Errorf("%s %s without the page: %d, want 403", c.method, c.path, got)
		}
	}
	addAccount(t, env, "forms", "correct horse battery", []string{"atelier-forms"})
	env.signIn(t, "forms", "correct horse battery")
	decodeInto(t, env.get(t, "/api/v1/forms"), http.StatusOK, nil)
}

// A form starts as a draft with one empty section; its settings, status and questions
// each save on their own, and a copy is a fresh draft with the same questions.
func TestAFormIsMadeEditedAndCopied(t *testing.T) {
	env := newFormsEnv(t)
	f := env.createForm(t, "  Gpose sign-up  ")
	if f.Title != "Gpose sign-up" || f.Status != "draft" || f.Revision != 1 || f.HasLink || f.Link != nil ||
		f.Refusal != "draft" || len(f.Definition.Sections) != 1 || len(f.Definition.Sections[0].Questions) != 0 {
		t.Fatalf("new form: %+v", f)
	}
	if got := status(env.postJSON(t, "/api/v1/forms", map[string]any{"title": "   "})); got != http.StatusUnprocessableEntity {
		t.Errorf("a blank title: %d, want 422", got)
	}

	settings := map[string]any{
		"title": "Gpose booth sign-up", "description": "Tell us about you.", "confirmation": "See you there!",
		"availableFrom": "2026-12-01T00:00:00Z", "availableTo": "2099-01-01T00:00:00Z", "maxResponses": 30,
	}
	var saved api.FormDetail
	decodeInto(t, env.putJSON(t, formPath(f.ID, ""), settings), http.StatusOK, &saved)
	if saved.Title != "Gpose booth sign-up" || saved.Confirmation != "See you there!" || saved.MaxResponses != 30 ||
		saved.AvailableFrom == nil || *saved.AvailableFrom != "2026-12-01T00:00:00Z" || saved.Status != "draft" {
		t.Errorf("saved settings: %+v", saved)
	}
	settings["availableTo"] = "2026-11-01T00:00:00Z"
	if !problemAt(t, env.putJSON(t, formPath(f.ID, ""), settings), http.StatusUnprocessableEntity, "body.availableTo") {
		t.Error("a window ending before it starts isn't refused at body.availableTo")
	}
	delete(settings, "availableTo")
	if got := status(env.putJSON(t, formPath(9999, ""), settings)); got != http.StatusNotFound {
		t.Errorf("an unknown form: %d, want 404", got)
	}

	var opened api.FormDetail
	decodeInto(t, env.patchJSON(t, formPath(f.ID, ""), map[string]any{"status": "open"}), http.StatusOK, &opened)
	if opened.Status != "open" || opened.Refusal != "" {
		t.Errorf("opened: status %q, refusal %q", opened.Status, opened.Refusal)
	}

	// Questions: a change makes a revision, the same questions again make none, and a
	// save from a revision no longer current is refused.
	q := env.saveQuestions(t, f.ID, 1, gposeQuestions(), http.StatusOK)
	if q.Revision != 2 || len(q.Definition.Sections[0].Questions) != 3 {
		t.Fatalf("saved questions: revision %d, %+v", q.Revision, q.Definition)
	}
	if again := env.saveQuestions(t, f.ID, 2, gposeQuestions(), http.StatusOK); again.Revision != 2 {
		t.Errorf("an unchanged save made revision %d", again.Revision)
	}
	if got := status(env.putJSON(t, formPath(f.ID, "/definition"), map[string]any{"revision": 1, "definition": gposeQuestions()})); got != http.StatusConflict {
		t.Errorf("a stale revision: %d, want 409", got)
	}
	// A rule naming a question below the one it decides is refused at its path.
	bad := gposeQuestions()
	questions := bad["sections"].([]any)[0].(map[string]any)["questions"].([]any)
	questions[0], questions[2] = questions[2], questions[0]
	resp := env.putJSON(t, formPath(f.ID, "/definition"), map[string]any{"revision": 2, "definition": bad})
	if !problemAt(t, resp, http.StatusUnprocessableEntity, "body.definition.sections[0].questions[0].showIf.rules[0].question") {
		t.Error("a rule naming a later question isn't refused at its path")
	}

	var dup api.FormDetail
	decodeInto(t, env.postJSON(t, formPath(f.ID, "/duplicate"), nil), http.StatusCreated, &dup)
	if dup.ID == f.ID || dup.Title != "Gpose booth sign-up (Copy)" || dup.Status != "draft" || dup.Revision != 1 ||
		dup.HasLink || dup.AvailableFrom != nil || dup.MaxResponses != 30 || dup.Responses != 0 ||
		len(dup.Definition.Sections[0].Questions) != 3 {
		t.Errorf("copy: %+v", dup)
	}

	var list api.FormList
	decodeInto(t, env.get(t, "/api/v1/forms"), http.StatusOK, &list)
	if len(list.Forms) != 2 || list.Forms[0].ID != dup.ID {
		t.Errorf("list, newest first: %+v", list.Forms)
	}

	if got := status(env.del(t, formPath(f.ID, ""))); got != http.StatusNoContent {
		t.Errorf("delete: %d, want 204", got)
	}
	if got := status(env.get(t, formPath(f.ID, ""))); got != http.StatusNotFound {
		t.Errorf("a deleted form: %d, want 404", got)
	}
	if got := status(env.del(t, formPath(f.ID, ""))); got != http.StatusNotFound {
		t.Errorf("delete again: %d, want 404", got)
	}
}

// A form opens only from its current link: whoever opened it reads it and sends
// responses, and a new link, or none, ends that for everyone who opened the old one.
func TestAFormLinkGrantsTheFormToWhoeverOpensIt(t *testing.T) {
	env := newFormsEnv(t)
	f := env.createForm(t, "Gpose sign-up")
	env.saveQuestions(t, f.ID, 1, gposeQuestions(), http.StatusOK)
	decodeInto(t, env.putJSON(t, formPath(f.ID, ""), map[string]any{
		"title": "Gpose sign-up", "description": "", "confirmation": "Thank you!", "maxResponses": 0,
	}), http.StatusOK, nil)
	env.openForm(t, f.ID)

	guest := visitor(t, env)
	if got := status(reqAs(t, guest, env, http.MethodGet, formPath(f.ID, "/public"), nil)); got != http.StatusNotFound {
		t.Errorf("without its link: %d, want 404", got)
	}
	link := env.makeLink(t, f.ID)
	if !strings.Contains(link, "/f/") {
		t.Fatalf("link %q", link)
	}
	var detail api.FormDetail
	decodeInto(t, env.get(t, formPath(f.ID, "")), http.StatusOK, &detail)
	if !detail.HasLink || detail.Link == nil || *detail.Link != link {
		t.Errorf("get-form's link: %v, want %q", detail.Link, link)
	}

	if got := follow(t, guest, env, link); got != formPath(f.ID, "")[len("/api/v1"):] {
		t.Fatalf("the link sends the browser to %q", got)
	}
	var page api.PublicForm
	decodeInto(t, reqAs(t, guest, env, http.MethodGet, formPath(f.ID, "/public"), nil), http.StatusOK, &page)
	if page.Refusal != "" || page.Revision != 2 || page.Definition == nil || len(page.Definition.Sections[0].Questions) != 3 {
		t.Fatalf("the public form: %+v", page)
	}

	// Required applies to what shows: "Tell us" shows only for a Yes.
	yes := map[string]any{"qchar001": map[string]any{"name": "Tara Moon", "world": "Balmung"}, "qposed01": "oyes0001"}
	if !problemAt(t, send(t, guest, env, f.ID, 2, yes), http.StatusUnprocessableEntity, "body.answers.qtell001") {
		t.Error("a required question that shows, unanswered, isn't refused at its key")
	}
	no := map[string]any{
		"qchar001": map[string]any{"name": "Tara Moon", "world": "Balmung"}, "qposed01": "ono00001",
		"qtell001": "kept on the page, never stored",
	}
	var sent api.FormSent
	decodeInto(t, send(t, guest, env, f.ID, 2, no), http.StatusCreated, &sent)
	if sent.Confirmation != "Thank you!" {
		t.Errorf("confirmation %q", sent.Confirmation)
	}
	if got := status(send(t, guest, env, f.ID, 1, no)); got != http.StatusConflict {
		t.Errorf("answers to an old revision: %d, want 409", got)
	}

	// Somebody without the link can't send either.
	stranger := visitor(t, env)
	if got := status(send(t, stranger, env, f.ID, 2, no)); got != http.StatusNotFound {
		t.Errorf("a response without the link: %d, want 404", got)
	}

	// A new link ends what the old one granted, and the old one opens nothing.
	env.makeLink(t, f.ID)
	if got := status(reqAs(t, guest, env, http.MethodGet, formPath(f.ID, "/public"), nil)); got != http.StatusNotFound {
		t.Errorf("after a new link: %d, want 404", got)
	}
	if got := follow(t, stranger, env, link); got != "/link?error=invalid" {
		t.Errorf("the old link sends the browser to %q", got)
	}

	if got := status(env.del(t, formPath(f.ID, "/link"))); got != http.StatusNoContent {
		t.Errorf("delete the link: %d, want 204", got)
	}
	decodeInto(t, env.get(t, formPath(f.ID, "")), http.StatusOK, &detail)
	if detail.HasLink || detail.Link != nil {
		t.Errorf("after deleting the link: %+v", detail)
	}

	// Without a seal key there is no link to keep, so none is made.
	env.srv.SetSealer(nil)
	if got := status(env.postJSON(t, formPath(f.ID, "/link"), nil)); got != http.StatusInternalServerError {
		t.Errorf("a link without a seal key: %d, want 500", got)
	}
}

// A form takes responses only while open, inside its window and short of its most, and
// says why not; it hides its questions while it takes none.
func TestAFormTakesResponsesOnlyWhileItIsOpen(t *testing.T) {
	env := newFormsEnv(t)
	f := env.createForm(t, "Raffle wishes")
	def := map[string]any{"v": 1, "sections": []any{map[string]any{
		"key": "s1aaaaaa", "title": "", "description": "",
		"questions": []any{question("qwish001", "short_text", "Your wish", map[string]any{"required": true})},
	}}}
	env.saveQuestions(t, f.ID, 1, def, http.StatusOK)
	guest := visitor(t, env)
	follow(t, guest, env, env.makeLink(t, f.ID))
	answers := map[string]any{"qwish001": "A tea set"}

	refusal := func(want string) {
		t.Helper()
		var page api.PublicForm
		decodeInto(t, reqAs(t, guest, env, http.MethodGet, formPath(f.ID, "/public"), nil), http.StatusOK, &page)
		if page.Refusal != want || (want == "") != (page.Definition != nil) || (want == "") != (page.RefusalMessage == "") {
			t.Errorf("refusal %q, message %q, questions %v; want %q", page.Refusal, page.RefusalMessage, page.Definition != nil, want)
		}
		if want != "" {
			if got := status(send(t, guest, env, f.ID, 2, answers)); got != http.StatusConflict {
				t.Errorf("a response to a form refusing %q: %d, want 409", want, got)
			}
		}
	}
	settings := func(from, to string, most int) {
		t.Helper()
		body := map[string]any{"title": "Raffle wishes", "description": "", "confirmation": "", "maxResponses": most}
		if from != "" {
			body["availableFrom"] = from
		}
		if to != "" {
			body["availableTo"] = to
		}
		decodeInto(t, env.putJSON(t, formPath(f.ID, ""), body), http.StatusOK, nil)
	}

	refusal("draft")
	env.openForm(t, f.ID)
	settings(time.Now().Add(time.Hour).UTC().Format(time.RFC3339), "", 0)
	refusal("upcoming")
	settings("", time.Now().Add(-time.Hour).UTC().Format(time.RFC3339), 0)
	refusal("ended")
	settings("", "", 1)
	refusal("")
	decodeInto(t, send(t, guest, env, f.ID, 2, answers), http.StatusCreated, nil)
	refusal("full")
	settings("", "", 0)
	decodeInto(t, env.patchJSON(t, formPath(f.ID, ""), map[string]any{"status": "closed"}), http.StatusOK, nil)
	refusal("closed")
}

// Each response reads against the revision it answered: a renamed option and a removed
// question still read as they were asked, and a question with answers keeps its type.
func TestFormResponsesReadAsTheyWereAsked(t *testing.T) {
	env := newFormsEnv(t)
	f := env.createForm(t, "Gpose sign-up")
	env.saveQuestions(t, f.ID, 1, gposeQuestions(), http.StatusOK)
	env.openForm(t, f.ID)
	guest := visitor(t, env)
	follow(t, guest, env, env.makeLink(t, f.ID))
	for _, name := range []string{"Tara Moon", "=cmd"} {
		decodeInto(t, send(t, guest, env, f.ID, 2, map[string]any{
			"qchar001": map[string]any{"name": name, "world": "Balmung"}, "qposed01": "oyes0001", "qtell001": "Twice",
		}), http.StatusCreated, nil)
	}

	// The answered choice question can't become another type.
	changed := gposeQuestions()
	posed := changed["sections"].([]any)[0].(map[string]any)["questions"].([]any)[1].(map[string]any)
	posed["type"] = "yes_no"
	delete(posed, "options")
	// Its condition named an option, which a yes/no question hasn't, so drop it.
	tell := changed["sections"].([]any)[0].(map[string]any)["questions"].([]any)[2].(map[string]any)
	delete(tell, "showIf")
	resp := env.putJSON(t, formPath(f.ID, "/definition"), map[string]any{"revision": 2, "definition": changed})
	if !problemAt(t, resp, http.StatusUnprocessableEntity, "body.definition.sections[0].questions[1].type") {
		t.Error("changing the type of an answered question isn't refused")
	}

	// Renaming an option and removing a question are fine.
	next := gposeQuestions()
	qs := next["sections"].([]any)[0].(map[string]any)["questions"].([]any)
	qs[1].(map[string]any)["options"] = options("oyes0001", "Yes, I have", "ono00001", "No")
	next["sections"].([]any)[0].(map[string]any)["questions"] = qs[:2]
	env.saveQuestions(t, f.ID, 2, next, http.StatusOK)

	var table api.FormResponses
	decodeInto(t, env.get(t, formPath(f.ID, "/responses")), http.StatusOK, &table)
	if len(table.Columns) != 3 || table.Columns[2].Key != "qtell001" || !table.Columns[2].Removed ||
		table.Columns[0].Section != "About you" {
		t.Fatalf("columns: %+v", table.Columns)
	}
	if len(table.Responses) != 2 {
		t.Fatalf("responses: %+v", table.Responses)
	}
	newest := table.Responses[0]
	if newest.Revision != 2 || newest.Cells["qchar001"] != "=cmd @ Balmung" || newest.Cells["qposed01"] != "Yes" ||
		newest.Cells["qtell001"] != "Twice" {
		t.Errorf("a response read against its revision: %+v", newest)
	}

	// Exports read the same: CSV with formulas made text, and a workbook.
	csvResp := env.get(t, formPath(f.ID, "/responses/export?format=csv"))
	body, _ := io.ReadAll(csvResp.Body)
	csvResp.Body.Close()
	if csvResp.StatusCode != http.StatusOK || !strings.HasPrefix(csvResp.Header.Get("Content-Type"), "text/csv") ||
		!strings.Contains(csvResp.Header.Get("Content-Disposition"), "Gpose sign-up responses") ||
		csvResp.Header.Get("Cache-Control") != "no-store" {
		t.Fatalf("CSV export: %d %v", csvResp.StatusCode, csvResp.Header)
	}
	records, err := csv.NewReader(bytes.NewReader(bytes.TrimPrefix(body, []byte{0xEF, 0xBB, 0xBF}))).ReadAll()
	if err != nil {
		t.Fatal(err)
	}
	if len(records) != 3 || records[0][3] != "(removed) Tell us about it" || records[1][1] != "'=cmd @ Balmung" {
		t.Errorf("CSV: %q", records)
	}

	xlsxResp := env.get(t, formPath(f.ID, "/responses/export?format=xlsx"))
	book, _ := io.ReadAll(xlsxResp.Body)
	xlsxResp.Body.Close()
	if xlsxResp.StatusCode != http.StatusOK || !strings.Contains(xlsxResp.Header.Get("Content-Disposition"), ".xlsx") {
		t.Fatalf("XLSX export: %d %v", xlsxResp.StatusCode, xlsxResp.Header)
	}
	zr, err := zip.NewReader(bytes.NewReader(book), int64(len(book)))
	if err != nil {
		t.Fatal(err)
	}
	var sheet bool
	for _, file := range zr.File {
		sheet = sheet || file.Name == "xl/worksheets/sheet1.xml"
	}
	if !sheet {
		t.Error("the workbook has no sheet")
	}
	if got := status(env.get(t, formPath(f.ID, "/responses/export?format=pdf"))); got != http.StatusUnprocessableEntity {
		t.Errorf("an unknown format: %d, want 422", got)
	}

	// Deleting one, then the rest.
	if got := status(env.del(t, formPath(f.ID, fmt.Sprintf("/responses/%d", newest.ID)))); got != http.StatusNoContent {
		t.Errorf("delete a response: %d, want 204", got)
	}
	if got := status(env.del(t, formPath(f.ID, fmt.Sprintf("/responses/%d", newest.ID)))); got != http.StatusNotFound {
		t.Errorf("delete it again: %d, want 404", got)
	}
	var deleted api.DeletedCount
	decodeInto(t, env.del(t, formPath(f.ID, "/responses/all")), http.StatusOK, &deleted)
	if deleted.Deleted != 1 {
		t.Errorf("delete all: %d, want 1", deleted.Deleted)
	}
	if got := status(env.del(t, formPath(9999, "/responses/all"))); got != http.StatusNotFound {
		t.Errorf("delete all of an unknown form: %d, want 404", got)
	}
}
