package uploads

import (
	"bytes"
	"fmt"
	"image"
	"image/jpeg"
	"math"

	xdraw "golang.org/x/image/draw"
)

// fitAttempts bounds how many times FitJPEG scales a picture down before it gives up.
const fitAttempts = 6

// FitJPEG answers a picture of at most limit bytes, for a place that takes no larger
// file, such as a Discord attachment: data itself when it fits, otherwise the picture
// encoded as a JPEG at quality 90, scaled down until it fits. typ is data's content
// type as CheckImage judged it, and the type of the answer comes back with it. Meant
// for a picture CheckImage has accepted, which it decodes once more.
func FitJPEG(data []byte, typ string, limit int) ([]byte, string, error) {
	if len(data) <= limit {
		return data, typ, nil
	}
	defer decodeTurn()()
	img, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, "", ErrNotImage
	}
	for range fitAttempts {
		var buf bytes.Buffer
		if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: jpegQuality}); err != nil {
			return nil, "", fmt.Errorf("encode jpeg: %w", err)
		}
		if buf.Len() <= limit {
			return buf.Bytes(), "image/jpeg", nil
		}
		// A JPEG's size follows its pixels, so both sides shrink by the square root of
		// how far over it is, and a little more.
		scale := math.Sqrt(float64(limit)/float64(buf.Len())) * 0.95
		b := img.Bounds()
		w, h := max(1, int(float64(b.Dx())*scale)), max(1, int(float64(b.Dy())*scale))
		dst := image.NewRGBA(image.Rect(0, 0, w, h))
		xdraw.CatmullRom.Scale(dst, dst.Bounds(), img, b, xdraw.Src, nil)
		img = dst
	}
	return nil, "", ErrTooLarge
}
