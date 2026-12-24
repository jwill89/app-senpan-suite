package uploads

import (
	"bytes"
	"encoding/base64"
	"encoding/binary"
	"encoding/xml"
	"errors"
	"image"
	"image/gif"
	"io"
	"runtime"
	"strings"
	"testing"
)

// FuzzCheckImage checks made-up pictures and draws the thumbnail of each one kept, starting
// from a picture of every kind. A refusal says why, a kept picture is the size it is said to
// be, a GIF's frames are counted as the decoder reads them, and none of it takes much memory.
func FuzzCheckImage(f *testing.F) {
	webp, err := base64.StdEncoding.DecodeString("UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==")
	if err != nil {
		f.Fatal(err)
	}
	f.Add(jpegWith(f, 24, 16, exifSegment(binary.BigEndian, "MM", 6)))
	f.Add(jpegFrame(nil, 0xC2, 16, 16, 0x22))
	f.Add(pngOf(8, 8, 8, 0))
	f.Add(pngOf(8, 8, 16, 1))
	f.Add(animatedGIF(3))
	f.Add(webp)
	f.Fuzz(func(t *testing.T, data []byte) {
		// A larger picture is taken, only slower.
		if cfg, _, err := image.DecodeConfig(bytes.NewReader(data)); err == nil && cfg.Width*cfg.Height > 1<<16 {
			t.Skip()
		}
		var before, after runtime.MemStats
		runtime.ReadMemStats(&before)
		got, err := CheckImage(data, ImageRule{})
		var thumb []byte
		var thumbErr error
		if err == nil {
			thumb, thumbErr = Thumbnail(got.Data)
		}
		runtime.ReadMemStats(&after)
		if spent := after.TotalAlloc - before.TotalAlloc; spent > 256<<20 {
			t.Errorf("%d bytes took %d MiB", len(data), spent>>20)
		}
		for _, err := range []error{err, thumbErr} {
			if err != nil && !errors.Is(err, ErrNotImage) && !errors.Is(err, ErrTooLarge) {
				t.Errorf("refused with %v", err)
			}
		}
		if err != nil {
			return
		}
		if typ := SniffImage(got.Data); typ != got.Type {
			t.Errorf("kept a %s as a %s", typ, got.Type)
		}
		if cfg, _, err := image.DecodeConfig(bytes.NewReader(got.Data)); err != nil || cfg.Width != got.Width || cfg.Height != got.Height {
			t.Errorf("kept %d x %d (%v), not %d x %d", cfg.Width, cfg.Height, err, got.Width, got.Height)
		}
		if got.Type == "image/gif" {
			g, err := gif.DecodeAll(bytes.NewReader(got.Data))
			if frames, _, _ := gifFrames(got.Data); err != nil || frames != len(g.Image) {
				t.Errorf("counted %d frames of %d (%v)", frames, len(g.Image), err)
			}
		}
		if thumbErr != nil {
			// Only a WebP is kept with its header alone read.
			if got.Type != "image/webp" {
				t.Errorf("a %s was kept, and its thumbnail refused: %v", got.Type, thumbErr)
			}
			return
		}
		if cfg, format, err := image.DecodeConfig(bytes.NewReader(thumb)); err != nil || format != "jpeg" || cfg.Width > 480 {
			t.Errorf("a thumbnail %d wide of format %q (%v)", cfg.Width, format, err)
		}
	})
}

// FuzzSanitizeSVG cleans made-up drawings, starting from one with every kind of script a
// drawing can carry. What comes out reads as XML, runs nothing and names nothing outside the
// drawing, and passes a second time.
func FuzzSanitizeSVG(f *testing.F) {
	f.Add(`<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY x "y">]><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" onload="alert(1)">` +
		`<style>@import url(//example.com)</style><g style="fill: red; stroke: url(#a) !important; opacity:.5"><use xlink:href="#a" href="//example.com/a"/></g>` +
		`<foreignObject><p>&nbsp;</p></foreignObject><a xlink:href="javascript:alert(1)"><text>Hi &lt;b&gt; &eacute;</text></a></svg>`)
	f.Add(`<svg:svg xmlns:svg="http://www.w3.org/2000/svg" xmlns:h="http://www.w3.org/1999/xhtml"><h:script>alert(1)</h:script><svg:set attributeName=" xlink:HREF " to="javascript:alert(1)"/></svg:svg>`)
	f.Add(`<svg><animate attributeName=onclick values=alert(1)><path d="M0 0"></svg><![CDATA[<script>]]><!-- -->`)
	f.Fuzz(func(t *testing.T, raw string) {
		clean, ok := SanitizeSVG([]byte(raw))
		if !ok {
			return
		}
		if _, ok := SanitizeSVG(clean); !ok {
			t.Errorf("refused its own drawing %q", clean)
		}
		dec := xml.NewDecoder(bytes.NewReader(clean))
		dec.Strict = false
		for {
			token, err := dec.Token()
			if errors.Is(err, io.EOF) {
				return
			}
			switch token := token.(type) {
			case xml.StartElement:
				inert(t, token)
			case xml.EndElement, xml.CharData:
			default:
				t.Fatalf("holds %T (%v): %q", token, err, clean)
			}
		}
	})
}

// inert fails the test when an element, or one of its attributes, could run or load something.
func inert(t *testing.T, e xml.StartElement) {
	t.Helper()
	last := func(name string) string { return strings.ToLower(name[strings.LastIndexByte(name, ':')+1:]) }
	name := last(e.Name.Local)
	switch name {
	case "script", "style", "foreignobject":
		t.Errorf("a %s was kept", name)
	}
	for _, a := range e.Attr {
		attr := last(a.Name.Local)
		if strings.HasPrefix(attr, "on") || attr == "style" && a.Name.Space == "" {
			t.Errorf("%s=%q was kept", attr, a.Value)
		}
		if (attr == "href" || attr == "src") && !strings.HasPrefix(strings.TrimSpace(a.Value), "#") {
			t.Errorf("%s=%q was kept", attr, a.Value)
		}
		target := last(strings.TrimSpace(a.Value))
		if attr == "attributename" && (name == "set" || strings.HasPrefix(name, "animate")) &&
			(target == "href" || target == "src" || strings.HasPrefix(target, "on")) {
			t.Errorf("a %s of %q was kept", name, a.Value)
		}
	}
}

// FuzzIsMCDF reads the start of made-up files, starting from one stored and one compressed.
// Only a file with the signature within its first few bytes is taken for an MCDF.
func FuzzIsMCDF(f *testing.F) {
	f.Add([]byte("\x00\x40MCDF\x01\x00"))
	f.Add([]byte("\x01\x80\x02\x40\xf0\x0aMCDF\x01\x02"))
	f.Fuzz(func(t *testing.T, head []byte) {
		if at := bytes.Index(head, []byte("MCDF")); IsMCDF(head) && (at < 2 || at > 64) {
			t.Errorf("took %q for an MCDF", head)
		}
	})
}
