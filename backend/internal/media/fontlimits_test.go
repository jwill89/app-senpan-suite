package media

import (
	"bytes"
	"compress/zlib"
	"encoding/binary"
	"errors"
	"maps"
	"runtime"
	"slices"
	"testing"

	"golang.org/x/image/font/gofont/goregular"
)

// words are 16-bit numbers as a font holds them.
func words(ns ...int) []byte {
	var out []byte
	for _, n := range ns {
		out = append(out, byte(n>>8), byte(n))
	}
	return out
}

// long is a 32-bit number as a font holds it.
func long(n int) []byte { return words(n>>16, n) }

// square is a glyph with four points.
var square = slices.Concat(words(1, 0, 0, 500, 500, 3, 0), []byte{1, 1, 1, 1}, words(0, 500, 0, -500, 0, 0, 500, 0))

// fontTables are the tables of a TrueType font of glyphs, the second of them the letter x.
func fontTables(glyphs ...[]byte) map[string][]byte {
	padded := func(size int, at map[int][]byte) []byte {
		out := make([]byte, size)
		for i, b := range at {
			copy(out[i:], b)
		}
		return out
	}
	var glyf, loca []byte
	for _, glyph := range glyphs {
		loca = append(loca, long(len(glyf))...)
		glyf = append(glyf, glyph...)
	}
	return map[string][]byte{
		"OS/2": make([]byte, 78),
		"cmap": words(0, 1, 3, 1, 0, 12, 6, 12, 0, 'x', 1, 1),
		"glyf": glyf,
		"head": padded(54, map[int][]byte{0: words(1), 12: long(0x5F0F3CF5), 18: words(1000), 50: words(1)}),
		"hhea": padded(36, map[int][]byte{0: words(1), 34: words(1)}),
		"hmtx": make([]byte, 2+2*len(glyphs)),
		"loca": append(loca, long(len(glyf))...),
		"maxp": padded(32, map[int][]byte{0: words(1, 0, len(glyphs))}),
		"name": words(0, 0, 6),
		"post": padded(32, map[int][]byte{0: words(3)}),
	}
}

// ttf is a TrueType font holding tables.
func ttf(tables map[string][]byte) []byte {
	out := slices.Concat(words(1, 0, len(tables)), make([]byte, 6))
	at := len(out) + 16*len(tables)
	var body []byte
	for _, tag := range slices.Sorted(maps.Keys(tables)) {
		out = slices.Concat(out, []byte(tag), long(0), long(at+len(body)), long(len(tables[tag])))
		body = append(body, tables[tag]...)
		body = append(body, make([]byte, -len(body)&3)...)
	}
	return append(out, body...)
}

// woff is a WOFF of one table, packed, that says it holds size bytes.
func woff(tb testing.TB, table []byte, size int) []byte {
	tb.Helper()
	var packed bytes.Buffer
	w, err := zlib.NewWriterLevel(&packed, zlib.BestCompression)
	if err != nil {
		tb.Fatal(err)
	}
	if _, err := w.Write(table); err != nil {
		tb.Fatal(err)
	}
	if err := w.Close(); err != nil {
		tb.Fatal(err)
	}
	const start = 64
	return slices.Concat([]byte("wOFF"), words(1, 0), long(start+packed.Len()), words(1, 0), long(28+size), make([]byte, 24),
		[]byte("head"), long(start), long(packed.Len()), long(size), long(0), packed.Bytes())
}

// nested is glyphs whose second draws the first 20 times over for each of depth levels.
func nested(depth int) [][]byte {
	glyphs := [][]byte{square}
	for level := 1; level <= depth; level++ {
		glyph := words(-1, 0, 0, 0, 0)
		for part := range 20 {
			flags, inner := 0x22, level+1
			if part == 19 {
				flags = 2
			}
			if level == depth {
				inner = 0
			}
			glyph = append(glyph, words(flags, inner, 0)...)
		}
		glyphs = append(glyphs, glyph)
	}
	return glyphs
}

// converting converts data and answers the bytes it allocated.
func converting(data []byte) (spent uint64, out []byte, err error) {
	var before, after runtime.MemStats
	runtime.ReadMemStats(&before)
	out, err = ConvertToWOFF2(data)
	runtime.ReadMemStats(&after)
	return after.TotalAlloc - before.TotalAlloc, out, err
}

// A small font made to unpack or unfold into a vast one costs the server no memory to speak of.
func TestConvertStaysSmall(t *testing.T) {
	piled := slices.Concat(words(1, 0, 0, 0, 0, 65535, 0), bytes.Repeat([]byte{0x39, 255}, 256))
	shared := fontTables(square, square)
	const count, first = 2000, 70000
	cmap := words(0, count)
	for i := range count {
		cmap = append(cmap, slices.Concat(words(3, 1), long(first+10*i))...)
	}
	shared["cmap"] = slices.Concat(cmap, make([]byte, first-len(cmap)), bytes.Repeat(words(6, 65000, 0, 0, 32000), count), make([]byte, 65000))

	for name, c := range map[string]struct {
		data    []byte
		refused bool
	}{
		"a WOFF that unpacks past the size it gives": {woff(t, make([]byte, 100<<20), 500_000), true},
		"a letter of nested glyphs":                  {ttf(fontTables(nested(5)...)), false},
		"points piled on one spot":                   {ttf(fontTables(slices.Repeat([][]byte{piled}, 500)...)), true},
		"character maps that share their bytes":      {ttf(shared), true},
	} {
		spent, _, err := converting(c.data)
		if spent > 64<<20 {
			t.Errorf("%s: %d bytes took %d MiB to convert", name, len(c.data), spent>>20)
		}
		if errors.Is(err, errFontTooLarge) != c.refused {
			t.Errorf("%s: answered %v", name, err)
		}
	}
}

// Each table reaches the converted font, the one kept from the parser included.
func TestConvertKeepsEveryTable(t *testing.T) {
	for name, data := range map[string][]byte{"small": ttf(fontTables(square, square)), "Go": goregular.TTF} {
		before := slices.Clone(data)
		out, err := ConvertToWOFF2(data)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if !bytes.Equal(before, data) {
			t.Errorf("%s: converting changed the font it was given", name)
		}
		if got, want := binary.BigEndian.Uint16(out[12:]), binary.BigEndian.Uint16(data[4:]); got != want {
			t.Errorf("%s: %d tables of %d reached the converted font", name, got, want)
		}
		// A WOFF2 is what converting makes already.
		if again, err := ConvertToWOFF2(out); err != nil || !bytes.Equal(again, out) {
			t.Errorf("%s: the converted font didn't come back as it was: %v", name, err)
		}
	}
}
