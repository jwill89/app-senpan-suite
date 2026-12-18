package uploads

import (
	"bytes"
	"encoding/binary"
	"errors"
	"hash/crc32"
	"image"
	"image/color"
	"image/jpeg"
	"testing"
	"time"
)

// pngOf is the start of a PNG: a header saying w x h at depth bits a channel, with color
// type 6 (RGBA), and no pixels.
func pngOf(w, h uint32, depth, interlaced byte) []byte {
	ihdr := []byte{'I', 'H', 'D', 'R', byte(w >> 24), byte(w >> 16), byte(w >> 8), byte(w),
		byte(h >> 24), byte(h >> 16), byte(h >> 8), byte(h), depth, 6, 0, 0, interlaced}
	sum := crc32.ChecksumIEEE(ihdr)
	out := append([]byte("\x89PNG\r\n\x1a\n\x00\x00\x00\x0d"), ihdr...)
	return append(out, byte(sum>>24), byte(sum>>16), byte(sum>>8), byte(sum))
}

// jpegFrame is the start of a JPEG: before, then a frame header of the given kind saying
// w x h with three components, the first sampled at factors, up to its first scan.
func jpegFrame(before []byte, marker byte, w, h int, factors byte) []byte {
	out := append([]byte{0xFF, 0xD8}, before...)
	return append(out, 0xFF, marker, 0, 17, 8, byte(h>>8), byte(h), byte(w>>8), byte(w), 3,
		1, factors, 0, 2, 0x11, 0, 3, 0x11, 0, 0xFF, 0xDA, 0, 12)
}

// TestCheckImageRefusesWhatTakesTooMuchMemory: a picture is refused from its header when
// opening it would take more than maxDecoded, though its pixels are within the limit.
func TestCheckImageRefusesWhatTakesTooMuchMemory(t *testing.T) {
	for name, data := range map[string][]byte{
		"a 16-bit png":                       pngOf(6300, 6300, 16, 0),
		"a 16-bit interlaced png":            pngOf(5000, 5000, 16, 1),
		"a progressive jpeg in full color":   jpegFrame(nil, 0xC2, 6300, 6300, 0x11),
		"a progressive jpeg behind a marker": jpegFrame([]byte{0xFF, 0xD0}, 0xC2, 6300, 6300, 0x11),
	} {
		if _, err := CheckImage(data, ImageRule{}); !errors.Is(err, ErrTooLarge) {
			t.Errorf("%s: %v; want ErrTooLarge", name, err)
		}
		if _, err := Thumbnail(data); !errors.Is(err, ErrTooLarge) {
			t.Errorf("a thumbnail of %s: %v; want ErrTooLarge", name, err)
		}
	}
}

// TestTooHeavyLetsOrdinaryPicturesThrough: the largest ordinary pictures, 40 megapixels
// from a camera or a paint program, fit.
func TestTooHeavyLetsOrdinaryPicturesThrough(t *testing.T) {
	upright := exifSegment(binary.BigEndian, "MM", 6)
	for name, tc := range map[string]struct {
		typ  string
		data []byte
	}{
		"png":                         {"image/png", pngOf(6300, 6300, 8, 0)},
		"interlaced png":              {"image/png", pngOf(6300, 6300, 8, 1)},
		"jpeg in full color":          {"image/jpeg", jpegFrame(nil, 0xC0, 6300, 6300, 0x11)},
		"photo turned on its side":    {"image/jpeg", jpegFrame(upright, 0xC0, 6300, 6300, 0x22)},
		"progressive jpeg, 4K screen": {"image/jpeg", jpegFrame(nil, 0xC2, 3840, 2160, 0x11)},
	} {
		cfg, _, err := image.DecodeConfig(bytes.NewReader(tc.data))
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if tooHeavy(tc.data, tc.typ, cfg) {
			t.Errorf("%s is refused at %.1f bytes a pixel", name, decodedDepth(tc.data, tc.typ, cfg))
		}
	}
}

// TestJPEGSamples reads the frame header of a JPEG Go wrote.
func TestJPEGSamples(t *testing.T) {
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, image.NewRGBA(image.Rect(0, 0, 32, 32)), nil); err != nil {
		t.Fatal(err)
	}
	if n, progressive := jpegSamples(buf.Bytes()); n != 1.5 || progressive {
		t.Errorf("color: %v, %v; want 1.5, not progressive", n, progressive)
	}
	buf.Reset()
	gray := image.NewGray(image.Rect(0, 0, 32, 32))
	gray.Set(3, 3, color.White)
	if err := jpeg.Encode(&buf, gray, nil); err != nil {
		t.Fatal(err)
	}
	if n, progressive := jpegSamples(buf.Bytes()); n != 1 || progressive {
		t.Errorf("gray: %v, %v; want 1, not progressive", n, progressive)
	}
}

// TestOnePictureAtATime: a picture waits while another is open, and goes on once it is
// done.
func TestOnePictureAtATime(t *testing.T) {
	data := jpegWith(t, 16, 16, nil)
	done := decodeTurn()
	finished := make(chan error, 1)
	go func() {
		_, err := CheckImage(data, ImageRule{})
		finished <- err
	}()
	select {
	case err := <-finished:
		t.Fatalf("checked while another picture was open (%v)", err)
	case <-time.After(50 * time.Millisecond):
	}
	done()
	if err := <-finished; err != nil {
		t.Fatal(err)
	}
}
