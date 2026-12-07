package uploads

import (
	"bytes"
	"errors"
	"image"
	"image/jpeg"
	"image/png"
	"testing"
)

// noisePNG is a w x h PNG of noise, which neither PNG nor JPEG compresses much.
func noisePNG(t *testing.T, w, h int) []byte {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	seed := uint32(7)
	for i := 0; i < len(img.Pix); i += 4 {
		seed = seed*1664525 + 1013904223
		img.Pix[i], img.Pix[i+1], img.Pix[i+2], img.Pix[i+3] = uint8(seed>>24), uint8(seed>>16), uint8(seed>>8), 255
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func jpegSize(t *testing.T, data []byte) (int, int) {
	t.Helper()
	cfg, err := jpeg.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		t.Fatalf("not a JPEG: %v", err)
	}
	return cfg.Width, cfg.Height
}

func TestFitJPEGKeepsWhatFits(t *testing.T) {
	data := noisePNG(t, 20, 20)
	got, typ, err := FitJPEG(data, "image/png", len(data))
	if err != nil || typ != "image/png" || !bytes.Equal(got, data) {
		t.Errorf("FitJPEG of a picture that fits = %d bytes, %q, %v; want it as it was", len(got), typ, err)
	}
}

func TestFitJPEGEncodesAJPEGAtFullSizeWhenThatFits(t *testing.T) {
	data := noisePNG(t, 300, 200)
	img, err := png.Decode(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	var full bytes.Buffer
	if err := jpeg.Encode(&full, img, &jpeg.Options{Quality: jpegQuality}); err != nil {
		t.Fatal(err)
	}
	if full.Len() >= len(data) {
		t.Fatalf("the JPEG (%d bytes) is no smaller than the PNG (%d)", full.Len(), len(data))
	}
	got, typ, err := FitJPEG(data, "image/png", full.Len())
	if err != nil || typ != "image/jpeg" || len(got) > full.Len() {
		t.Fatalf("FitJPEG = %d bytes, %q, %v; want a JPEG of at most %d", len(got), typ, err, full.Len())
	}
	if w, h := jpegSize(t, got); w != 300 || h != 200 {
		t.Errorf("FitJPEG scaled it to %dx%d, want 300x200", w, h)
	}
}

func TestFitJPEGScalesDownUntilItFits(t *testing.T) {
	data := noisePNG(t, 300, 200)
	limit := len(data) / 10
	got, typ, err := FitJPEG(data, "image/png", limit)
	if err != nil || typ != "image/jpeg" || len(got) > limit {
		t.Fatalf("FitJPEG = %d bytes, %q, %v; want a JPEG of at most %d", len(got), typ, err, limit)
	}
	w, h := jpegSize(t, got)
	if w >= 300 || h >= 200 || w*2 < h*3-6 || w*2 > h*3+6 {
		t.Errorf("FitJPEG answered %dx%d, want smaller than 300x200 in the same proportions", w, h)
	}
}

func TestFitJPEGRefusesWhatCantFitOrIsntAPicture(t *testing.T) {
	if _, _, err := FitJPEG(noisePNG(t, 50, 50), "image/png", 10); !errors.Is(err, ErrTooLarge) {
		t.Errorf("FitJPEG into 10 bytes = %v, want ErrTooLarge", err)
	}
	if _, _, err := FitJPEG([]byte("not a picture at all"), "image/png", 5); !errors.Is(err, ErrNotImage) {
		t.Errorf("FitJPEG of text = %v, want ErrNotImage", err)
	}
}
