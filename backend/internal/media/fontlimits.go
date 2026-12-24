package media

import (
	"bytes"
	"compress/zlib"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"slices"

	"github.com/tdewolff/font"
)

// The font parser takes a file at its word, so a small one made for it could fill the
// server's memory. What is here refuses those before the parser spends anything on them.

// errFontTooLarge is a font that would grow far past its own size as it is converted.
var errFontTooLarge = errors.New("font unpacks to more than it should")

// maxCharMaps is how many character maps a font may name. A real one names a handful.
const maxCharMaps = 64

// checkWOFF refuses a WOFF with a table that unpacks to more than the size it gives: the
// parser compares the two only once it holds the whole table. Another format passes.
func checkWOFF(data []byte) error {
	const header, entry = 44, 20
	if !bytes.HasPrefix(data, []byte("wOFF")) {
		return nil
	}
	if len(data) < header || len(data) < header+entry*int(binary.BigEndian.Uint16(data[12:])) {
		return font.ErrInvalidFontData
	}
	var total uint64
	for table := range slices.Chunk(data[header:header+entry*int(binary.BigEndian.Uint16(data[12:]))], entry) {
		start := uint64(binary.BigEndian.Uint32(table[4:]))
		packed := uint64(binary.BigEndian.Uint32(table[8:]))
		size := uint64(binary.BigEndian.Uint32(table[12:]))
		if total += size; total > uint64(font.MaxMemory) {
			return errFontTooLarge
		}
		if start+packed > uint64(len(data)) {
			return font.ErrInvalidFontData
		}
		if packed == size {
			continue // kept as it is
		}
		r, err := zlib.NewReader(bytes.NewReader(data[start : start+packed]))
		if err != nil {
			return fmt.Errorf("unpack font: %w", err)
		}
		n, err := io.Copy(io.Discard, io.LimitReader(r, int64(size)+1)) //nolint:gosec // size fits in 32 bits
		if err != nil {
			return fmt.Errorf("unpack font: %w", err)
		}
		if uint64(n) > size { //nolint:gosec // a count of bytes is never negative
			return errFontTooLarge
		}
	}
	return nil
}

// parseSFNT parses a TrueType or OpenType font, a collection's first, for WriteWOFF2.
// The parser never sees the OS/2 table, which goes into the converted font as it is: from
// an old version of it the parser measures the letter x, and one built from nested glyphs
// has it draw the innermost millions of times.
func parseSFNT(data []byte) (*font.SFNT, error) {
	const os2, hidden = "OS/2", "os/2"
	at := uint64(0)
	if bytes.HasPrefix(data, []byte("ttcf")) && len(data) >= 16 {
		at = uint64(binary.BigEndian.Uint32(data[12:]))
	}
	if at+12 > uint64(len(data)) {
		return nil, font.ErrInvalidFontData
	}
	tables := at + 12
	end := tables + 16*uint64(binary.BigEndian.Uint16(data[at+4:]))
	if end > uint64(len(data)) {
		return nil, font.ErrInvalidFontData
	}
	data = slices.Clone(data)
	for table := range slices.Chunk(data[tables:end], 16) {
		switch string(table[:4]) {
		case os2:
			copy(table, hidden)
		case "cmap":
			// Maps may share their bytes, and the parser copies each one out.
			start := uint64(binary.BigEndian.Uint32(table[8:]))
			if start+4 <= uint64(len(data)) && binary.BigEndian.Uint16(data[start+2:]) > maxCharMaps {
				return nil, errFontTooLarge
			}
		}
	}
	sfnt, err := font.ParseSFNT(data, 0)
	if err != nil {
		return nil, err
	}
	if table, ok := sfnt.Tables[hidden]; ok {
		delete(sfnt.Tables, hidden)
		sfnt.Tables[os2] = table
	}
	return sfnt, checkOutlines(sfnt)
}

// checkOutlines refuses a font whose outlines have more points than bytes. A point that is
// anywhere but on the one before it takes a byte or more, while a pile of them on one spot
// packs 256 into two, which converting writes out one by one.
func checkOutlines(sfnt *font.SFNT) error {
	if sfnt.Glyf == nil {
		return nil
	}
	points := 0
	for id := range sfnt.NumGlyphs() {
		glyph := sfnt.Glyf.Get(id)
		if len(glyph) < 10 {
			continue
		}
		contours := int(int16(binary.BigEndian.Uint16(glyph))) //nolint:gosec // the count is signed, below zero for a glyph made of others
		if contours > 0 && len(glyph) >= 10+2*contours {
			points += int(binary.BigEndian.Uint16(glyph[8+2*contours:])) + 1
		}
	}
	if points > len(sfnt.Tables["glyf"]) {
		return errFontTooLarge
	}
	return nil
}
