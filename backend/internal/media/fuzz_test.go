package media

import (
	"bytes"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
)

// FuzzConvertToWOFF2 converts made-up fonts: a small sound one with one of its tables made up,
// or, with no table named, a file made up whole, starting from a WOFF and a TrueType font.
// Converting never costs far more than the font's own size, and what it makes is a WOFF2.
func FuzzConvertToWOFF2(f *testing.F) {
	for tag, table := range fontTables(nested(2)...) {
		f.Add(tag, table)
	}
	f.Add("cmap", words(0, 1, 0, 3, 0, 12, 4, 32, 0, 4, 4, 1, 0, 'x', 0xFFFF, 0, 'x', 0xFFFF, 1-'x', 1, 0, 0))
	f.Add("kern", words(0, 1, 0, 20, 1, 1, 6, 0, 0, 1, 1, -50))
	f.Add("CFF ", cff)
	f.Add("", woff(f, make([]byte, 54), 54))
	f.Add("", ttf(fontTables(square, square)))
	f.Fuzz(func(t *testing.T, tag string, data []byte) {
		if len(data) > 1<<20 {
			t.Skip()
		}
		if len(tag) == 4 {
			tables := fontTables(nested(2)...)
			tables[tag] = data
			if tag == "CFF " {
				data = otf(tables)
			} else {
				data = ttf(tables)
			}
		}
		spent, out, err := converting(data)
		if spent > 256<<20 {
			t.Errorf("%d bytes took %d MiB to convert", len(data), spent>>20)
		}
		if err == nil && !bytes.HasPrefix(out, []byte(woff2Magic)) {
			t.Errorf("made %q...", out[:min(8, len(out))])
		}
	})
}

// cff is an OpenType font's outlines: a header, the font's name, where its glyphs are, no
// strings or subroutines, then three glyphs that end at once.
var cff = slices.Concat([]byte{1, 0, 4, 1}, []byte{0, 1, 1, 1, 2, 'A'}, []byte{0, 1, 1, 1, 5, 28, 0, 23, 17}, []byte{0, 0}, []byte{0, 0},
	[]byte{0, 3, 1, 1, 2, 3, 4, 14, 14, 14})

// otf is an OpenType font holding tables, which keeps its outlines in the CFF table.
func otf(tables map[string][]byte) []byte {
	delete(tables, "glyf")
	delete(tables, "loca")
	tables["maxp"] = words(0, 0x5000, 3)
	font := ttf(tables)
	copy(font, "OTTO")
	return font
}

// google answers for Google Fonts: css for a family, a font file for anything else. It keeps
// the addresses asked for.
type google struct {
	css   string
	mu    sync.Mutex
	asked []*url.URL
}

func (g *google) RoundTrip(r *http.Request) (*http.Response, error) {
	resp := &http.Response{StatusCode: http.StatusOK, Header: http.Header{"Content-Type": {"text/css"}}, Request: r}
	if r.URL.Host == "fonts.googleapis.com" {
		resp.Body = io.NopCloser(strings.NewReader(g.css))
		return resp, nil
	}
	g.mu.Lock()
	g.asked = append(g.asked, r.URL)
	g.mu.Unlock()
	resp.Body = io.NopCloser(strings.NewReader(woff2Magic + r.URL.Path))
	return resp, nil
}

// FuzzGoogleStylesheet keeps families whose stylesheets are made up, starting from one of
// Google's. Files are fetched from the font host alone, and the stylesheet kept names only
// this server's copies.
func FuzzGoogleStylesheet(f *testing.F) {
	f.Add("/* latin */\n@font-face {\n  font-family: 'Lora';\n  src: url(https://fonts.gstatic.com/s/lora/v35/a.woff2) format('woff2');\n  unicode-range: U+0000-00FF;\n}")
	f.Add(`@font-face{src:url( "https://fonts.gstatic.com/s/a b/../c.woff2" ),URL('https://fonts.gstatic.com@example.com/')}`)
	f.Add("@Import 'https://example.com/a.css';src:url(//fonts.gstatic.com/a)")
	f.Fuzz(func(t *testing.T, css string) {
		const files = "/api/v1/google-fonts/files/"
		g := NewGoogleFonts("", files)
		if _, err := g.sources([]byte(css)); err != nil {
			if !errors.Is(err, ErrGoogleRefused) {
				t.Errorf("refused with %v", err)
			}
			return
		}
		g.root = t.TempDir()
		to := &google{css: css}
		g.HTTP = &http.Client{Transport: to}
		if err := g.Fetch(t.Context(), "Lora"); err != nil {
			t.Fatalf("a stylesheet whose sources are fine wasn't kept: %v", err)
		}
		for _, u := range to.asked {
			if u.Scheme != "https" || u.Host != "fonts.gstatic.com" || u.User != nil {
				t.Errorf("fetched from %s", u)
			}
		}
		kept, err := os.ReadFile(filepath.Join(g.cssDir(), familyKey("Lora")+".css"))
		if err != nil {
			t.Fatal(err)
		}
		lower := bytes.ToLower(kept)
		if named := bytes.Count(kept, []byte("url("+files)); named == 0 || named != bytes.Count(lower, []byte("url(")) {
			t.Errorf("kept a stylesheet that names other files: %q", kept)
		}
	})
}
