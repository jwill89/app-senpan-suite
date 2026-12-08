package xlsx_test

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"errors"
	"io"
	"strconv"
	"strings"
	"testing"
	"time"

	"app-suite/internal/xlsx"
)

// read opens a written workbook and answers each of its parts, after checking each is
// well-formed XML.
func read(t *testing.T, s xlsx.Sheet) map[string]string {
	t.Helper()
	var buf bytes.Buffer
	if err := xlsx.Write(&buf, s); err != nil {
		t.Fatal(err)
	}
	z, err := zip.NewReader(bytes.NewReader(buf.Bytes()), int64(buf.Len()))
	if err != nil {
		t.Fatal(err)
	}
	parts := map[string]string{}
	for _, f := range z.File {
		r, err := f.Open()
		if err != nil {
			t.Fatal(err)
		}
		body, err := io.ReadAll(r)
		_ = r.Close() // read in full
		if err != nil {
			t.Fatal(err)
		}
		d := xml.NewDecoder(bytes.NewReader(body))
		for {
			if _, err := d.Token(); errors.Is(err, io.EOF) {
				break
			} else if err != nil {
				t.Fatalf("%s isn't well-formed: %v", f.Name, err)
			}
		}
		parts[f.Name] = string(body)
	}
	return parts
}

type sheetXML struct {
	Pane struct {
		YSplit string `xml:"ySplit,attr"`
		State  string `xml:"state,attr"`
	} `xml:"sheetViews>sheetView>pane"`
	Rows []struct {
		R     string `xml:"r,attr"`
		Cells []struct {
			Ref    string `xml:"r,attr"`
			Style  string `xml:"s,attr"`
			Type   string `xml:"t,attr"`
			Value  string `xml:"v"`
			Inline string `xml:"is>t"`
			F      string `xml:"f"`
		} `xml:"c"`
	} `xml:"sheetData>row"`
	Filter struct {
		Ref string `xml:"ref,attr"`
	} `xml:"autoFilter"`
}

func TestAWorkbookReadsBackAsWritten(t *testing.T) {
	sent := time.Date(2026, 12, 7, 18, 30, 0, 0, time.UTC)
	parts := read(t, xlsx.Sheet{
		Name:   "Gpose sign-up: winter/2026?",
		Header: []string{"Submitted", "Who?", "Notes"},
		Rows: [][]xlsx.Cell{
			{xlsx.Time(sent), xlsx.Text("Yao Shi @ Balmung"), xlsx.Text("=HYPERLINK(\"x\") & <b>\x01")},
			{xlsx.Time(sent.Add(time.Hour)), xlsx.Text(""), xlsx.Text("Two\nlines")},
		},
	})
	for _, name := range []string{"[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels",
		"xl/styles.xml", "xl/worksheets/sheet1.xml"} {
		if _, ok := parts[name]; !ok {
			t.Errorf("no %s", name)
		}
	}
	if !strings.Contains(parts["xl/workbook.xml"], `name="Gpose sign-up winter2026"`) {
		t.Errorf("the sheet isn't named as it may be: %s", parts["xl/workbook.xml"])
	}
	if !strings.Contains(parts["xl/workbook.xml"], `'Gpose sign-up winter2026'!$A$1:$C$3`) {
		t.Errorf("the filter isn't named over the table: %s", parts["xl/workbook.xml"])
	}

	var sheet sheetXML
	if err := xml.Unmarshal([]byte(parts["xl/worksheets/sheet1.xml"]), &sheet); err != nil {
		t.Fatal(err)
	}
	if sheet.Pane.YSplit != "1" || sheet.Pane.State != "frozen" {
		t.Errorf("the header isn't frozen: %+v", sheet.Pane)
	}
	if sheet.Filter.Ref != "A1:C3" {
		t.Errorf("the filter covers %q", sheet.Filter.Ref)
	}
	if len(sheet.Rows) != 3 {
		t.Fatalf("%d rows", len(sheet.Rows))
	}
	for _, c := range sheet.Rows[0].Cells {
		if c.Style != "1" || c.Type != "inlineStr" {
			t.Errorf("header cell %s isn't bold text: %+v", c.Ref, c)
		}
	}
	first := sheet.Rows[1].Cells
	if first[0].Ref != "A2" || first[0].Style != "2" || first[0].Type != "" {
		t.Errorf("the date cell is %+v", first[0])
	}
	days, err := strconv.ParseFloat(first[0].Value, 64)
	if err != nil || days < 46363.77 || days > 46363.78 { // 2026-12-07 18:30
		t.Errorf("the date reads as %s", first[0].Value)
	}
	if first[2].Type != "inlineStr" || first[2].F != "" || first[2].Inline != "=HYPERLINK(\"x\") & <b>" {
		t.Errorf("text that looks like a formula is %+v", first[2])
	}
	second := sheet.Rows[2].Cells
	if len(second) != 2 || second[1].Ref != "C3" || second[1].Inline != "Two\nlines" {
		t.Errorf("an empty cell isn't left out, or a line break lost: %+v", second)
	}
}

func TestSheetNames(t *testing.T) {
	for in, want := range map[string]string{
		"":         "Responses",
		"[]:*?/\\": "Responses",
		"'Quoted'": "Quoted",
		"A form with a very long title that goes on": "A form with a very long title t",
	} {
		if got := xlsx.SheetName(in); got != want {
			t.Errorf("SheetName(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestColumnsPastZ(t *testing.T) {
	header := make([]string, 28)
	for i := range header {
		header[i] = "Q" + strconv.Itoa(i)
	}
	parts := read(t, xlsx.Sheet{Header: header})
	if !strings.Contains(parts["xl/worksheets/sheet1.xml"], `r="AB1"`) {
		t.Error("the 28th column isn't AB")
	}
}

func TestWritingTheSameSheetTwiceWritesTheSameBytes(t *testing.T) {
	s := xlsx.Sheet{Name: "Same", Header: []string{"A"}, Rows: [][]xlsx.Cell{{xlsx.Text("x")}}}
	var a, b bytes.Buffer
	if err := xlsx.Write(&a, s); err != nil {
		t.Fatal(err)
	}
	if err := xlsx.Write(&b, s); err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(a.Bytes(), b.Bytes()) {
		t.Error("two writes differ")
	}
}
