package forms_test

import (
	"bytes"
	"encoding/csv"
	"encoding/json"
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"app-suite/internal/forms"
)

// fixture is testdata/visibility.json, which frontend/src/lib/formLogic.ts tests
// against too.
type fixture struct {
	Definition forms.Definition `json:"definition"`
	Cases      []struct {
		Name     string         `json:"name"`
		Answers  map[string]any `json:"answers"`
		Visible  []string       `json:"visible"`
		Kept     map[string]any `json:"kept"`
		Problems []string       `json:"problems"`
	} `json:"cases"`
}

func readFixture(t *testing.T) fixture {
	t.Helper()
	raw, err := os.ReadFile("testdata/visibility.json")
	if err != nil {
		t.Fatal(err)
	}
	var f fixture
	if err := json.Unmarshal(raw, &f); err != nil {
		t.Fatal(err)
	}
	return f
}

// asJSON is v as it reads back from JSON, so a stored answer compares with the
// fixture's whatever Go type holds it.
func asJSON(t *testing.T, v any) any {
	t.Helper()
	raw, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	var out any
	if err := json.Unmarshal(raw, &out); err != nil {
		t.Fatal(err)
	}
	return out
}

func sorted(s []string) []string {
	out := slices.Clone(s)
	slices.Sort(out)
	return out
}

func TestTheSharedFixture(t *testing.T) {
	f := readFixture(t)
	def, problems := forms.Check(f.Definition)
	if len(problems) > 0 {
		t.Fatalf("the fixture's definition is refused: %v", problems)
	}
	for _, c := range f.Cases {
		t.Run(c.Name, func(t *testing.T) {
			var shown []string
			for key, ok := range forms.Visible(def, c.Answers) {
				if ok {
					shown = append(shown, key)
				}
			}
			if got, want := sorted(shown), sorted(c.Visible); !slices.Equal(got, want) {
				t.Errorf("shows %v, want %v", got, want)
			}
			kept, problems := forms.CheckResponse(def, c.Answers)
			if got, want := asJSON(t, kept), asJSON(t, c.Kept); !reflect.DeepEqual(got, want) {
				t.Errorf("keeps %v, want %v", got, want)
			}
			paths := make([]string, 0, len(problems))
			for _, p := range problems {
				paths = append(paths, p.Path)
			}
			if got, want := sorted(paths), sorted(c.Problems); !slices.Equal(got, want) {
				t.Errorf("problems at %v, want %v (%v)", got, want, problems)
			}
		})
	}
}

// question is a short text question with key k, for the definitions below.
func question(k string) forms.Question {
	return forms.Question{Key: k, Type: forms.ShortText, Label: "Name " + k}
}

func choice(k string, options ...string) forms.Question {
	q := forms.Question{Key: k, Type: forms.SingleChoice, Label: "Pick " + k}
	for _, o := range options {
		q.Options = append(q.Options, forms.Option{Key: o, Label: "Option " + o})
	}
	return q
}

func when(question, op string, value any) *forms.Condition {
	return &forms.Condition{Match: "all", Rules: []forms.Rule{{Question: question, Op: op, Value: value}}}
}

func oneSection(questions ...forms.Question) forms.Definition {
	return forms.Definition{V: 1, Sections: []forms.Section{{Key: "sect0001", Questions: questions}}}
}

func TestCheckRefusesWhatCantBeAnswered(t *testing.T) {
	scale := forms.Question{Key: "qscale01", Type: forms.Scale, Label: "How much?", Settings: &forms.QuestionSettings{From: 1, To: 5}}
	multi := forms.Question{Key: "qmulti01", Type: forms.MultiChoice, Label: "Which?",
		Options: []forms.Option{{Key: "oa000001", Label: "A"}}, Settings: &forms.QuestionSettings{MaxPicks: 2}}
	later := question("qlater01")
	asks := question("qasks001")
	asks.ShowIf = when("qlater01", forms.OpAnswered, nil)
	statement := forms.Question{Key: "qstate01", Type: forms.Statement, Label: "Hello"}
	afterStatement := question("qafter01")
	afterStatement.ShowIf = when("qstate01", forms.OpAnswered, nil)

	cases := []struct {
		name string
		def  forms.Definition
		path string
	}{
		{"a newer format", forms.Definition{V: 2, Sections: []forms.Section{{Key: "sect0001"}}}, "v"},
		{"no section", forms.Definition{V: 1}, "sections"},
		{"a malformed key", oneSection(question("Q1")), "sections[0].questions[0].key"},
		{"a key used twice", oneSection(question("qsame001"), question("qsame001")), "sections[0].questions[1].key"},
		{"an option sharing a question's key", oneSection(choice("qsame001", "qsame001")), "sections[0].questions[0].options[0].key"},
		{"an unknown type", oneSection(forms.Question{Key: "qodd0001", Type: "essay", Label: "Write"}), "sections[0].questions[0].type"},
		{"no text", oneSection(forms.Question{Key: "qblank01", Type: forms.ShortText, Label: "  "}), "sections[0].questions[0].label"},
		{"a choice with no options", oneSection(choice("qpick001")), "sections[0].questions[0].options"},
		{"an option with no text", oneSection(forms.Question{Key: "qpick001", Type: forms.Dropdown, Label: "Pick",
			Options: []forms.Option{{Key: "oa000001", Label: ""}}}), "sections[0].questions[0].options[0].label"},
		{"a condition naming a later question", oneSection(asks, later), "sections[0].questions[0].showIf.rules[0].question"},
		{"a condition naming a statement", oneSection(statement, afterStatement), "sections[0].questions[1].showIf.rules[0].question"},
		{"a condition with no rules", oneSection(forms.Question{Key: "qnone001", Type: forms.ShortText, Label: "x",
			ShowIf: &forms.Condition{Match: "all"}}), "sections[0].questions[0].showIf.rules"},
		{"a test the type doesn't take", oneSection(question("qtext001"), forms.Question{Key: "qnext001", Type: forms.ShortText,
			Label: "x", ShowIf: when("qtext001", forms.OpIncludes, "abc")}), "sections[0].questions[1].showIf.rules[0].op"},
		{"a value that isn't an option", oneSection(choice("qpick001", "oa000001"), forms.Question{Key: "qnext001",
			Type: forms.ShortText, Label: "x", ShowIf: when("qpick001", forms.OpEquals, "ob000001")}),
			"sections[0].questions[1].showIf.rules[0].value"},
		{"a scale value off the scale", oneSection(scale, forms.Question{Key: "qnext001", Type: forms.ShortText, Label: "x",
			ShowIf: when("qscale01", forms.OpAtLeast, 6)}), "sections[0].questions[1].showIf.rules[0].value"},
		{"a value on an answered test", oneSection(question("qtext001"), forms.Question{Key: "qnext001", Type: forms.ShortText,
			Label: "x", ShowIf: when("qtext001", forms.OpAnswered, "yes")}), "sections[0].questions[1].showIf.rules[0].value"},
		{"a scale with no end", oneSection(forms.Question{Key: "qscale01", Type: forms.Scale, Label: "How much?"}),
			"sections[0].questions[0].settings.to"},
		{"more picks than options", oneSection(multi), "sections[0].questions[0].settings.maxPicks"},
		{"dates the wrong way round", oneSection(forms.Question{Key: "qdate001", Type: forms.Date, Label: "When?",
			Settings: &forms.QuestionSettings{Earliest: "2026-12-31", Latest: "2026-12-01"}}), "sections[0].questions[0].settings.latest"},
		{"a date that isn't one", oneSection(forms.Question{Key: "qdate001", Type: forms.Date, Label: "When?",
			Settings: &forms.QuestionSettings{Earliest: "2026-02-30"}}), "sections[0].questions[0].settings.earliest"},
		{"a section naming its own question", forms.Definition{V: 1, Sections: []forms.Section{{Key: "sect0001",
			ShowIf: when("qtext001", forms.OpAnswered, nil), Questions: []forms.Question{question("qtext001")}}}},
			"sections[0].showIf.rules[0].question"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			_, problems := forms.Check(c.def)
			for _, p := range problems {
				if p.Path == c.path {
					return
				}
			}
			t.Errorf("no problem at %s: %v", c.path, problems)
		})
	}
}

func TestCheckKeepsOnlyWhatEachTypeTakes(t *testing.T) {
	least := 1.0
	def := oneSection(
		forms.Question{Key: "qtext001", Type: forms.ShortText, Label: "  Name  ", Help: " Your own ",
			Options:  []forms.Option{{Key: "oa000001", Label: "A"}},
			Settings: &forms.QuestionSettings{MaxLength: 40, Min: &least, To: 5}},
		forms.Question{Key: "qstate01", Type: forms.Statement, Label: "Read this", Required: true},
		forms.Question{Key: "qyes0001", Type: forms.YesNo, Label: "Yes?", Settings: &forms.QuestionSettings{From: 1}},
	)
	out, problems := forms.Check(def)
	if len(problems) > 0 {
		t.Fatal(problems)
	}
	text, statement, yesNo := out.Sections[0].Questions[0], out.Sections[0].Questions[1], out.Sections[0].Questions[2]
	if text.Label != "Name" || text.Help != "Your own" {
		t.Errorf("text kept as %q, %q", text.Label, text.Help)
	}
	if text.Options != nil || text.Settings == nil || *text.Settings != (forms.QuestionSettings{MaxLength: 40}) {
		t.Errorf("a short text question kept options %v and settings %+v", text.Options, text.Settings)
	}
	if statement.Required {
		t.Error("a statement kept required")
	}
	if yesNo.Settings != nil {
		t.Errorf("a yes/no question kept settings %+v", yesNo.Settings)
	}
	again, _ := forms.Check(out)
	a, _ := json.Marshal(out)
	b, _ := json.Marshal(again)
	if !bytes.Equal(a, b) {
		t.Error("a checked definition changes when checked again")
	}
}

func TestTableReadsEachAnswerAgainstItsRevision(t *testing.T) {
	first := oneSection(
		forms.Question{Key: "qwho0001", Type: forms.Character, Label: "Who?"},
		forms.Question{Key: "qcolor01", Type: forms.MultiChoice, Label: "Colors", Options: []forms.Option{
			{Key: "ored0001", Label: "Red"}, {Key: "oblue001", Label: "Blue"}}},
		forms.Question{Key: "qgone001", Type: forms.YesNo, Label: "Old question"},
		forms.Question{Key: "qnever01", Type: forms.ShortText, Label: "Never answered, then removed"},
	)
	second := oneSection(
		forms.Question{Key: "qwho0001", Type: forms.Character, Label: "Who are you?"},
		forms.Question{Key: "qcolor01", Type: forms.MultiChoice, Label: "Colors", Options: []forms.Option{
			{Key: "ored0001", Label: "Crimson"}, {Key: "oblue001", Label: "Blue"}}},
		forms.Question{Key: "qnote001", Type: forms.Statement, Label: "Thanks"},
		forms.Question{Key: "qcount01", Type: forms.Number, Label: "How many?"},
	)
	revisions := []forms.Revision{{ID: 10, Number: 1, Definition: first}, {ID: 11, Number: 2, Definition: second}}
	responses := []forms.Response{
		{ID: 1, RevisionID: 10, SubmittedAt: "2026-12-07T20:00:00Z", Answers: map[string]any{
			"qwho0001": map[string]any{"name": "Yao Shi", "world": "Balmung"},
			"qcolor01": []any{"ored0001", "oblue001"},
			"qgone001": true,
		}},
		{ID: 2, RevisionID: 11, SubmittedAt: "2026-12-07T21:00:00Z", Answers: map[string]any{
			"qcolor01": []any{"ored0001"},
			"qcount01": 2.5,
		}},
	}
	cols, rows := forms.Table(second, revisions, responses)
	wantCols := []forms.Column{
		{Key: "qwho0001", Label: "Who are you?", Section: "Section 1"},
		{Key: "qcolor01", Label: "Colors", Section: "Section 1"},
		{Key: "qcount01", Label: "How many?", Section: "Section 1"},
		{Key: "qgone001", Label: "Old question", Section: "Section 1", Removed: true},
	}
	if !reflect.DeepEqual(cols, wantCols) {
		t.Fatalf("columns %+v, want %+v", cols, wantCols)
	}
	if got := forms.Cells(cols, rows[0]); !slices.Equal(got, []string{"Yao Shi @ Balmung", "Red; Blue", "", "Yes"}) {
		t.Errorf("the first response reads %q", got)
	}
	if got := forms.Cells(cols, rows[1]); !slices.Equal(got, []string{"", "Crimson", "2.5", ""}) {
		t.Errorf("the second response reads %q", got)
	}
	if rows[0].Revision != 1 || rows[1].Revision != 2 {
		t.Errorf("revisions %d and %d", rows[0].Revision, rows[1].Revision)
	}
	if got := forms.Header(cols); !slices.Equal(got, []string{"Submitted", "Who are you?", "Colors", "How many?", "(removed) Old question"}) {
		t.Errorf("header %q", got)
	}
}

func TestCSVIsSafeToOpenInASpreadsheet(t *testing.T) {
	cols := []forms.Column{{Key: "qa000001", Label: "=Sum"}, {Key: "qb000001", Label: "Notes"}}
	rows := []forms.Row{{SubmittedAt: "2026-12-07T20:00:00Z", Cells: map[string]string{
		"qa000001": "+1 555", "qb000001": "Line one\nLine \"two\", café",
	}}, {SubmittedAt: "2026-12-07T21:00:00Z", Cells: map[string]string{"qa000001": "@user", "qb000001": "-5"}}}
	out := forms.CSV(cols, rows)
	if !bytes.HasPrefix(out, []byte{0xEF, 0xBB, 0xBF}) {
		t.Fatal("no byte order mark")
	}
	if !bytes.Contains(out, []byte("\r\n")) {
		t.Error("records aren't ended by CRLF")
	}
	records, err := csv.NewReader(bytes.NewReader(out[3:])).ReadAll()
	if err != nil {
		t.Fatal(err)
	}
	want := [][]string{
		{"Submitted", "'=Sum", "Notes"},
		{"2026-12-07T20:00:00Z", "'+1 555", "Line one\nLine \"two\", café"},
		{"2026-12-07T21:00:00Z", "'@user", "'-5"},
	}
	if !reflect.DeepEqual(records, want) {
		t.Errorf("read back %q", records)
	}
	if strings.Contains(string(out), "\n=") {
		t.Error("a cell starts with =")
	}
}

func TestRefusalSaysWhyAFormTakesNoResponse(t *testing.T) {
	now := time.Date(2026, 12, 7, 20, 0, 0, 0, time.UTC)
	cases := []struct {
		name, status, from, to string
		most, held             int64
		want                   string
	}{
		{"open", forms.StatusOpen, "", "", 0, 9, ""},
		{"a draft", forms.StatusDraft, "", "", 0, 0, forms.RefusedDraft},
		{"closed", forms.StatusClosed, "", "", 0, 0, forms.RefusedClosed},
		{"a status it doesn't know", "archived", "", "", 0, 0, forms.RefusedClosed},
		{"before its window", forms.StatusOpen, "2026-12-08T00:00:00Z", "", 0, 0, forms.RefusedUpcoming},
		{"inside its window", forms.StatusOpen, "2026-12-07T00:00:00Z", "2026-12-07T20:00:00Z", 0, 0, ""},
		{"after its window", forms.StatusOpen, "", "2026-12-07T19:59:59Z", 0, 0, forms.RefusedEnded},
		{"full", forms.StatusOpen, "", "", 3, 3, forms.RefusedFull},
		{"one place left", forms.StatusOpen, "", "", 3, 2, ""},
	}
	for _, c := range cases {
		if got := forms.Refusal(c.status, c.from, c.to, c.most, c.held, now); got != c.want {
			t.Errorf("%s: %q, want %q", c.name, got, c.want)
		}
		if msg := forms.RefusalMessage(c.want); (msg == "") != (c.want == "") {
			t.Errorf("%s: message %q", c.name, msg)
		}
	}
}
