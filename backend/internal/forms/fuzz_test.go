package forms_test

import (
	"bytes"
	"encoding/csv"
	"encoding/json"
	"os"
	"reflect"
	"strings"
	"testing"

	"app-suite/internal/forms"
)

// FuzzResponse gives made-up answers to made-up forms, or to the shared example where the form
// made up is refused, starting from the example's answers. A checked form checks clean again,
// an answer is kept only for a question that shows, what is kept passes a second time, and the
// responses export as a table in which no cell is a formula.
func FuzzResponse(f *testing.F) {
	raw, err := os.ReadFile("testdata/visibility.json")
	if err != nil {
		f.Fatal(err)
	}
	var example struct {
		Definition forms.Definition `json:"definition"`
		Cases      []struct {
			Answers json.RawMessage `json:"answers"`
		} `json:"cases"`
	}
	if err := json.Unmarshal(raw, &example); err != nil {
		f.Fatal(err)
	}
	for _, c := range example.Cases {
		f.Add([]byte(nil), []byte(c.Answers))
	}
	sound, problems := forms.Check(example.Definition)
	if len(problems) > 0 {
		f.Fatal(problems)
	}
	whole, err := json.Marshal(sound)
	if err != nil {
		f.Fatal(err)
	}
	f.Add(whole, []byte(`{}`))
	f.Add([]byte(`{"v":1,"sections":[{"key":"s1aaaaaa","questions":[{"key":"q1aaaaaa","type":"long_text","label":"=1+1"},{"key":"q2aaaaaa","type":"number","label":"-"}]}]}`),
		[]byte(`{"q1aaaaaa":"\u0001=HYPERLINK(\"a\")\r\n\ud800","q2aaaaaa":-1e300}`))
	f.Fuzz(func(t *testing.T, definition, given []byte) {
		var typed forms.Definition
		var answers map[string]any
		if len(definition) > forms.MaxDefinitionBytes || json.Unmarshal(given, &answers) != nil {
			return
		}
		def := sound
		if json.Unmarshal(definition, &typed) == nil {
			if checked, problems := forms.Check(typed); len(problems) == 0 {
				def = checked
			}
		}
		if again, problems := forms.Check(def); len(problems) > 0 || !reflect.DeepEqual(again, def) {
			t.Errorf("a checked form changed when checked again: %v", problems)
		}

		kept, problems := forms.CheckResponse(def, answers)
		visible := forms.Visible(def, answers)
		for key := range kept {
			if !visible[key] {
				t.Errorf("kept an answer to %s, which doesn't show", key)
			}
		}
		if len(problems) > 0 {
			return
		}
		stored, err := json.Marshal(kept)
		if err != nil {
			t.Fatalf("answers that can't be stored: %v", err)
		}
		var read map[string]any
		if err := json.Unmarshal(stored, &read); err != nil {
			t.Fatal(err)
		}
		again, problems := forms.CheckResponse(def, read)
		if same, err := json.Marshal(again); err != nil || len(problems) > 0 || !bytes.Equal(same, stored) {
			t.Errorf("%s came back as %s with %v", stored, same, problems)
		}

		cols, rows := forms.Table(def, []forms.Revision{{ID: 1, Number: 1, Definition: def}}, []forms.Response{{ID: 1, RevisionID: 1, SubmittedAt: "2026-10-12T01:00:00Z", Answers: read}})
		table, err := csv.NewReader(bytes.NewReader(bytes.TrimPrefix(forms.CSV(cols, rows), []byte("\ufeff")))).ReadAll()
		if err != nil || len(table) != 2 {
			t.Fatalf("a table of %d rows: %v", len(table), err)
		}
		for _, row := range table {
			for _, cell := range row {
				if cell != "" && strings.ContainsRune("=+-@\t\r", rune(cell[0])) {
					t.Errorf("a cell is a formula: %q", cell)
				}
			}
		}
	})
}
