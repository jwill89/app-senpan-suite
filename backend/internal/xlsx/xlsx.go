// Package xlsx writes a spreadsheet of one sheet as an Office Open XML workbook
// (.xlsx), which Excel, LibreOffice and Google Sheets open: a bold header row, frozen,
// with a filter on it, then text and date cells. Every text cell is an inline string,
// so nothing written is ever read as a formula.
package xlsx

import (
	"archive/zip"
	"fmt"
	"io"
	"strconv"
	"strings"
	"time"
	"unicode/utf16"
	"unicode/utf8"
)

// Cell is one cell: its text, or, when Time is set, a date and time.
type Cell struct {
	Text string
	Time time.Time
}

// Text is a text cell.
func Text(s string) Cell { return Cell{Text: s} }

// Time is a date-and-time cell, shown to the minute.
func Time(t time.Time) Cell { return Cell{Time: t} }

// Sheet is what the workbook holds.
type Sheet struct {
	// Name is the sheet's name; what a sheet's name can't hold is dropped, and the
	// rest cut to 31 characters ("Responses" if nothing is left).
	Name   string
	Header []string
	Rows   [][]Cell
}

// The limits Excel holds a workbook to.
const (
	maxCellText  = 32767 // UTF-16 units in a cell
	maxSheetName = 31
	maxColWidth  = 60
	minColWidth  = 10
	dateColWidth = 18
)

// The cell styles styles.xml defines, by index.
const (
	styleText   = 0
	styleHeader = 1
	styleDate   = 2
)

// written is the moment every part of the archive is dated, so the same sheet always
// writes the same bytes.
var written = time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)

// Write writes s as an .xlsx workbook to w.
func Write(w io.Writer, s Sheet) error {
	z := zip.NewWriter(w)
	name := SheetName(s.Name)
	cols := len(s.Header)
	for _, r := range s.Rows {
		cols = max(cols, len(r))
	}
	last := fmt.Sprintf("%s%d", column(max(cols, 1)-1), len(s.Rows)+1)
	parts := []struct{ name, body string }{
		{"[Content_Types].xml", contentTypes},
		{"_rels/.rels", rootRels},
		{"xl/workbook.xml", workbook(name, last)},
		{"xl/_rels/workbook.xml.rels", workbookRels},
		{"xl/styles.xml", styles},
		{"xl/worksheets/sheet1.xml", worksheet(s, cols, last)},
	}
	for _, p := range parts {
		f, err := z.CreateHeader(&zip.FileHeader{Name: p.name, Method: zip.Deflate, Modified: written})
		if err != nil {
			return err
		}
		if _, err := io.WriteString(f, p.body); err != nil {
			return err
		}
	}
	return z.Close()
}

// SheetName is name as a sheet may be named: without the characters a sheet's name
// can't hold ([ ] : * ? / \), not starting or ending with an apostrophe, at most 31
// characters, and "Responses" when nothing is left.
func SheetName(name string) string {
	name = strings.Map(func(r rune) rune {
		if strings.ContainsRune(`[]:*?/\`, r) || !xmlChar(r) || r < ' ' {
			return -1
		}
		return r
	}, name)
	name = strings.Trim(strings.TrimSpace(name), "'")
	name = truncate(name, maxSheetName)
	if strings.TrimSpace(name) == "" {
		return "Responses"
	}
	return strings.TrimSpace(name)
}

// column is the letters naming the i-th column, from 0: A, B, ... Z, AA, AB...
func column(i int) string {
	var b []byte
	for i++; i > 0; i = (i - 1) / 26 {
		b = append([]byte{byte('A' + (i-1)%26)}, b...)
	}
	return string(b)
}

// serial is t as a spreadsheet date: days since 1899-12-30, the day as a fraction.
func serial(t time.Time) string {
	epoch := time.Date(1899, 12, 30, 0, 0, 0, 0, time.UTC)
	days := t.UTC().Sub(epoch).Seconds() / 86400
	return strconv.FormatFloat(days, 'f', -1, 64)
}

// xmlChar reports whether XML 1.0 can hold r.
func xmlChar(r rune) bool {
	return r == '\t' || r == '\n' || r == '\r' ||
		(r >= 0x20 && r <= 0xD7FF) || (r >= 0xE000 && r <= 0xFFFD) || (r >= 0x10000 && r <= 0x10FFFF)
}

// cleanText is s as a cell can hold it: what XML can't hold dropped, cut to Excel's
// limit.
func cleanText(s string) string {
	s = strings.ToValidUTF8(s, "�")
	s = strings.Map(func(r rune) rune {
		if !xmlChar(r) {
			return -1
		}
		return r
	}, s)
	return truncate(s, maxCellText)
}

// truncate cuts s to at most n UTF-16 units, the way Excel counts a cell's length.
func truncate(s string, n int) string {
	units := 0
	for i, r := range s {
		units += utf16.RuneLen(r)
		if units > n {
			return s[:i]
		}
	}
	return s
}

// escape writes s for an XML text node or attribute.
func escape(s string) string {
	var b strings.Builder
	for _, r := range s {
		switch r {
		case '&':
			b.WriteString("&amp;")
		case '<':
			b.WriteString("&lt;")
		case '>':
			b.WriteString("&gt;")
		case '"':
			b.WriteString("&quot;")
		case '\r':
			b.WriteString("&#13;")
		default:
			b.WriteRune(r)
		}
	}
	return b.String()
}

func worksheet(s Sheet, cols int, last string) string {
	widths := make([]int, cols)
	measure := func(i int, c Cell) {
		w := dateColWidth
		if c.Time.IsZero() {
			w = longestLine(c.Text) + 2
		}
		widths[i] = min(max(widths[i], w, minColWidth), maxColWidth)
	}
	for i, h := range s.Header {
		measure(i, Text(h))
	}
	for _, r := range s.Rows {
		for i, c := range r {
			measure(i, c)
		}
	}

	var b strings.Builder
	b.WriteString(xmlHeader)
	b.WriteString(`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`)
	fmt.Fprintf(&b, `<dimension ref="A1:%s"/>`, last)
	b.WriteString(`<sheetViews><sheetView workbookViewId="0">` +
		`<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>` +
		`<selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>`)
	b.WriteString(`<sheetFormatPr defaultRowHeight="15"/>`)
	if cols > 0 {
		b.WriteString(`<cols>`)
		for i, w := range widths {
			fmt.Fprintf(&b, `<col min="%d" max="%d" width="%d" customWidth="1"/>`, i+1, i+1, w)
		}
		b.WriteString(`</cols>`)
	}
	b.WriteString(`<sheetData>`)
	writeRow := func(n int, cells []Cell, style int) {
		fmt.Fprintf(&b, `<row r="%d">`, n)
		for i, c := range cells {
			ref := fmt.Sprintf("%s%d", column(i), n)
			switch {
			case !c.Time.IsZero():
				fmt.Fprintf(&b, `<c r="%s" s="%d"><v>%s</v></c>`, ref, styleDate, serial(c.Time))
			case c.Text != "":
				fmt.Fprintf(&b, `<c r="%s" s="%d" t="inlineStr"><is><t xml:space="preserve">%s</t></is></c>`,
					ref, style, escape(cleanText(c.Text)))
			}
		}
		b.WriteString(`</row>`)
	}
	header := make([]Cell, len(s.Header))
	for i, h := range s.Header {
		header[i] = Text(h)
	}
	writeRow(1, header, styleHeader)
	for i, r := range s.Rows {
		writeRow(i+2, r, styleText)
	}
	b.WriteString(`</sheetData>`)
	fmt.Fprintf(&b, `<autoFilter ref="A1:%s"/>`, last)
	b.WriteString(`</worksheet>`)
	return b.String()
}

// longestLine is the length of s's longest line, in characters.
func longestLine(s string) int {
	longest := 0
	for line := range strings.SplitSeq(s, "\n") {
		longest = max(longest, utf8.RuneCountInString(line))
	}
	return longest
}

func workbook(name, last string) string {
	quoted := "'" + strings.ReplaceAll(name, "'", "''") + "'"
	return xmlHeader +
		`<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ` +
		`xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
		`<sheets><sheet name="` + escape(name) + `" sheetId="1" r:id="rId1"/></sheets>` +
		`<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">` +
		escape(quoted+"!$A$1:$"+strings.TrimRight(last, "0123456789")+"$"+strings.TrimLeft(last, "ABCDEFGHIJKLMNOPQRSTUVWXYZ")) +
		`</definedName></definedNames></workbook>`
}

const xmlHeader = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` + "\n"

const contentTypes = xmlHeader +
	`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
	`<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
	`<Default Extension="xml" ContentType="application/xml"/>` +
	`<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
	`<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
	`<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
	`</Types>`

const rootRels = xmlHeader +
	`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
	`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
	`</Relationships>`

const workbookRels = xmlHeader +
	`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
	`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
	`<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
	`</Relationships>`

// styles defines three cell styles: plain (0), the bold header (1), and a date and
// time to the minute (2).
const styles = xmlHeader +
	`<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
	`<numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd hh:mm"/></numFmts>` +
	`<fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font>` +
	`<font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts>` +
	`<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>` +
	`<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
	`<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
	`<cellXfs count="3">` +
	`<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
	`<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>` +
	`<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
	`</cellXfs>` +
	`<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
	`</styleSheet>`
