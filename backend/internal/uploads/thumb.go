package uploads

import (
	"bytes"
	"fmt"
	"image"
	"image/jpeg"

	xdraw "golang.org/x/image/draw"
)

const (
	// ThumbnailWidth is the width a thumbnail is scaled to.
	ThumbnailWidth = 480
	// thumbnailQuality is the quality a thumbnail is saved at.
	thumbnailQuality = 80
)

// Thumbnail scales a picture to ThumbnailWidth pixels wide, never wider than it is, and
// answers it as a JPEG, on white where it was transparent. Its size is read first and
// held to the package's limits before any pixel is decoded, one picture at a time.
func Thumbnail(data []byte) ([]byte, error) {
	cfg, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || cfg.Width <= 0 || cfg.Height <= 0 {
		return nil, ErrNotImage
	}
	if cfg.Width > MaxSide || cfg.Height > MaxSide || int64(cfg.Width)*int64(cfg.Height) > MaxPixels ||
		tooHeavy(data, SniffImage(data), cfg) {
		return nil, ErrTooLarge
	}
	defer decodeTurn()()
	img, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, ErrNotImage
	}
	b := img.Bounds()
	w, h := b.Dx(), b.Dy()
	if w > ThumbnailWidth {
		h = max(1, h*ThumbnailWidth/w)
		w = ThumbnailWidth
	}
	dst := image.NewRGBA(image.Rect(0, 0, w, h))
	xdraw.Draw(dst, dst.Bounds(), image.White, image.Point{}, xdraw.Src)
	xdraw.CatmullRom.Scale(dst, dst.Bounds(), img, b, xdraw.Over, nil)
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, dst, &jpeg.Options{Quality: thumbnailQuality}); err != nil {
		return nil, fmt.Errorf("encode jpeg: %w", err)
	}
	return buf.Bytes(), nil
}
