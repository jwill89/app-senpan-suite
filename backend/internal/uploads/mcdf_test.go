package uploads

import (
	"bytes"
	"encoding/binary"
	"errors"
	"hash/crc32"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"testing"
)

func TestIsMCDF(t *testing.T) {
	for _, c := range []struct {
		name string
		head string
		want bool
	}{
		// lz4net's chunk: flags, the chunk's length, then the data as it is.
		{"stored", "\x00\x40MCDF\x01\x00", true},
		// Compressed: flags 1, the length, the compressed length, then the first
		// sequence's token, whose high four bits are its literal run.
		{"compressed", "\x01\x80\x01\x30\x50MCDF\x01", true},
		// A literal run of 15 or more says so in the bytes after the token.
		{"long literal run", "\x01\x80\x02\x40\xf0\x0aMCDF\x01\x02", true},
		{"other flag bits", "\x03\x80\x01\x30\x50MCDF", true},
		{"literal run too short", "\x01\x80\x01\x30\x30MCD", false},
		{"other data", "\x00\x40PNGS\x01", false},
		{"flags out of range", "\x20\x40MCDF", false},
		{"length under the signature", "\x00\x02MCDF", false},
		{"no compressed length", "\x01\x40", false},
		{"compressed length 0", "\x01\x40\x00\x50MCDF", false},
		{"a PNG", "\x89PNG\r\n\x1a\n", false},
		{"nothing", "", false},
	} {
		if got := IsMCDF([]byte(c.head)); got != c.want {
			t.Errorf("%s: IsMCDF(%q) = %v; want %v", c.name, c.head, got, c.want)
		}
	}
}

func TestThumbnail(t *testing.T) {
	// A transparent PNG wider than a thumbnail: scaled to 480 wide on white.
	img := image.NewNRGBA(image.Rect(0, 0, 960, 540))
	img.Set(10, 10, color.NRGBA{R: 255, A: 255})
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	thumb, err := Thumbnail(buf.Bytes())
	if err != nil {
		t.Fatal(err)
	}
	got, err := jpeg.Decode(bytes.NewReader(thumb))
	if err != nil {
		t.Fatalf("not a JPEG: %v", err)
	}
	if b := got.Bounds(); b.Dx() != ThumbnailWidth || b.Dy() != 270 {
		t.Errorf("thumbnail is %dx%d; want %dx270", b.Dx(), b.Dy(), ThumbnailWidth)
	}
	if r, g, b, _ := got.At(400, 200).RGBA(); r>>8 < 240 || g>>8 < 240 || b>>8 < 240 {
		t.Errorf("transparent pixels came out (%d, %d, %d); want white", r>>8, g>>8, b>>8)
	}

	// A small picture keeps its size.
	small := noisePNG(t, 200, 100)
	thumb, err = Thumbnail(small)
	if err != nil {
		t.Fatal(err)
	}
	if w, h := jpegSize(t, thumb); w != 200 || h != 100 {
		t.Errorf("a small picture became %dx%d; want 200x100", w, h)
	}

	if _, err := Thumbnail([]byte("not a picture")); !errors.Is(err, ErrNotImage) {
		t.Errorf("Thumbnail(text) = %v; want ErrNotImage", err)
	}
	// A header claiming more pixels than the limits is refused before decoding.
	huge := pngHeader(t, MaxSide+1, 10)
	if _, err := Thumbnail(huge); !errors.Is(err, ErrTooLarge) {
		t.Errorf("Thumbnail(%d wide) = %v; want ErrTooLarge", MaxSide+1, err)
	}
}

// pngHeader is the start of a PNG w x h: its signature and IHDR, all DecodeConfig reads.
func pngHeader(t *testing.T, w, h int) []byte {
	t.Helper()
	ihdr := make([]byte, 0, 17)
	ihdr = append(ihdr, "IHDR"...)
	ihdr = binary.BigEndian.AppendUint32(ihdr, uint32(w))
	ihdr = binary.BigEndian.AppendUint32(ihdr, uint32(h))
	ihdr = append(ihdr, 8, 2, 0, 0, 0) // 8-bit RGB
	out := []byte("\x89PNG\r\n\x1a\n")
	out = binary.BigEndian.AppendUint32(out, uint32(len(ihdr)-4))
	out = append(out, ihdr...)
	return binary.BigEndian.AppendUint32(out, crc32.ChecksumIEEE(ihdr))
}
