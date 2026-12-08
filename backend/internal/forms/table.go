package forms

import (
	"bytes"
	"cmp"
	"encoding/csv"
	"fmt"
	"slices"
	"strings"

	"app-suite/internal/model"
)

// Revision is one saved version of a form's questions.
type Revision struct {
	ID         int64
	Number     int64
	Definition Definition
}

// Response is a stored response: its answers as decoded from their JSON, under the
// revision it was answered on.
type Response struct {
	ID          int64
	RevisionID  int64
	SubmittedAt string
	Answers     map[string]any
}

// Column is one question's column in the responses table.
type Column struct {
	// Key is the question's key.
	Key string
	// Label is the question's text, as the current revision has it, or as the last
	// revision that had it, for one removed since.
	Label string
	// Section is the title of the section it is in, or "Section N" for an untitled one.
	Section string
	// Removed says no question of the current revision has the key.
	Removed bool
}

// Row is one response in the responses table.
type Row struct {
	ID          int64
	SubmittedAt string
	// Revision is the number of the revision it was answered on.
	Revision int64
	// Cells are its answers as they read, by question key; a question it didn't
	// answer has none.
	Cells map[string]string
}

// Table lays the responses out as a table: a column per question of the current
// revision, in its order, then a column per removed question that any response
// answered, newest revision first; a row per response, each answer read against the
// revision it was answered on (a choice as its option's label, a character as
// "Name @ World").
func Table(current Definition, revisions []Revision, responses []Response) ([]Column, []Row) {
	byID := make(map[int64]Revision, len(revisions))
	for _, r := range revisions {
		byID[r.ID] = r
	}
	answered := map[string]bool{}
	for _, resp := range responses {
		for key := range resp.Answers {
			answered[key] = true
		}
	}

	var cols []Column
	have := map[string]bool{}
	addColumns := func(def Definition, removed bool) {
		for i, s := range def.Sections {
			section := s.Title
			if section == "" {
				section = fmt.Sprintf("Section %d", i+1)
			}
			for _, q := range s.Questions {
				if !answerable(q.Type) || have[q.Key] || (removed && !answered[q.Key]) {
					continue
				}
				have[q.Key] = true
				cols = append(cols, Column{Key: q.Key, Label: q.Label, Section: section, Removed: removed})
			}
		}
	}
	addColumns(current, false)
	// A removed question is labeled as the last revision that had it reads.
	newest := slices.Clone(revisions)
	slices.SortFunc(newest, func(a, b Revision) int { return cmp.Compare(b.Number, a.Number) })
	for _, r := range newest {
		addColumns(r.Definition, true)
	}

	rows := make([]Row, 0, len(responses))
	for _, resp := range responses {
		rev, ok := byID[resp.RevisionID]
		def := current
		if ok {
			def = rev.Definition
		}
		questions := questionsOf(def)
		row := Row{ID: resp.ID, SubmittedAt: resp.SubmittedAt, Revision: rev.Number, Cells: map[string]string{}}
		for key, v := range resp.Answers {
			q, known := questions[key]
			if !known {
				// An answer its own revision doesn't name can't happen; it reads as
				// stored rather than vanishing.
				q = Question{Key: key, Type: ShortText}
			}
			row.Cells[key] = Cell(q, v)
		}
		rows = append(rows, row)
	}
	return cols, rows
}

func questionsOf(def Definition) map[string]Question {
	out := map[string]Question{}
	for _, s := range def.Sections {
		for _, q := range s.Questions {
			out[q.Key] = q
		}
	}
	return out
}

// Cell is how an answer to q reads in a table: text as written, a number briefly, a
// choice as its option's label, a multiple choice as "A; B", yes or no as "Yes" or
// "No", a character as "Name @ World".
func Cell(q Question, v any) string {
	switch q.Type {
	case SingleChoice, Dropdown:
		key, _ := v.(string)
		return optionLabel(q, key)
	case MultiChoice:
		var labels []string
		switch list := v.(type) {
		case []any:
			for _, item := range list {
				key, _ := item.(string)
				labels = append(labels, optionLabel(q, key))
			}
		case []string:
			for _, key := range list {
				labels = append(labels, optionLabel(q, key))
			}
		}
		return strings.Join(labels, "; ")
	case YesNo:
		if b, _ := v.(bool); b {
			return "Yes"
		}
		return "No"
	case Character:
		switch c := v.(type) {
		case CharacterAnswer:
			return model.ParticipantLabel(c.Name, c.World)
		case map[string]any:
			name, _ := c["name"].(string)
			world, _ := c["world"].(string)
			return model.ParticipantLabel(name, world)
		}
		return ""
	}
	switch x := v.(type) {
	case string:
		return x
	case bool:
		if x {
			return "Yes"
		}
		return "No"
	}
	if n, ok := toNumber(v); ok {
		return formatNumber(n)
	}
	return fmt.Sprint(v)
}

func optionLabel(q Question, key string) string {
	for _, o := range q.Options {
		if o.Key == key {
			return o.Label
		}
	}
	return key
}

// Header is the export's header row: Submitted, then each column's label, a removed
// question's as "(removed) Label".
func Header(cols []Column) []string {
	out := make([]string, 0, len(cols)+1)
	out = append(out, "Submitted")
	for _, c := range cols {
		label := c.Label
		if c.Removed {
			label = "(removed) " + label
		}
		out = append(out, label)
	}
	return out
}

// Cells are a row's cells in the columns' order, after its Submitted cell.
func Cells(cols []Column, row Row) []string {
	out := make([]string, len(cols))
	for i, c := range cols {
		out[i] = row.Cells[c.Key]
	}
	return out
}

// CSV writes the responses as RFC 4180 CSV with a UTF-8 byte order mark, so a
// spreadsheet reads its accents. A cell a spreadsheet would read as a formula (one
// starting with =, +, -, @, a tab or a carriage return) is written after an apostrophe.
func CSV(cols []Column, rows []Row) []byte {
	var buf bytes.Buffer
	buf.Write(bom)
	w := csv.NewWriter(&buf)
	w.UseCRLF = true
	record := make([]string, 0, len(cols)+1)
	_ = w.Write(escapeFormulas(Header(cols))) // a bytes.Buffer doesn't fail
	for _, r := range rows {
		record = append(record[:0], r.SubmittedAt)
		record = append(record, Cells(cols, r)...)
		_ = w.Write(escapeFormulas(record))
	}
	w.Flush()
	return buf.Bytes()
}

// bom is the UTF-8 byte order mark.
var bom = []byte{0xEF, 0xBB, 0xBF}

func escapeFormulas(record []string) []string {
	for i, cell := range record {
		if cell != "" && strings.ContainsRune("=+-@\t\r", rune(cell[0])) {
			record[i] = "'" + cell
		}
	}
	return record
}
