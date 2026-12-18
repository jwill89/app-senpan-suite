package uploads

import (
	"image"
	"image/color"
)

// maxDecoded is the most memory opening one picture may take (256 MiB): a 40-megapixel
// picture at 4 bytes a pixel, with room for turning a photo upright. Pixels alone don't
// bound it, since a 16-bit PNG takes 8 bytes for each and a progressive JPEG up to 15, so
// half a megabyte of file could take the service past its memory cap (docs/ops.md, Memory).
const maxDecoded = 256 << 20

// TooLarge says, after "too large: ", what ErrTooLarge refuses a picture for.
const TooLarge = "over 40 megapixels or 16384 pixels on a side, or a 16-bit or progressive picture " +
	"that takes too much memory to open (save it as an ordinary PNG or JPEG)"

// decoding is held while a picture is open. The memory cap leaves room for one at a time,
// whoever sent it, so the rest wait their turn.
var decoding = make(chan struct{}, 1)

// decodeTurn waits for the picture being worked on to be done and answers the function
// that ends this one's turn.
func decodeTurn() func() {
	decoding <- struct{}{}
	return func() { <-decoding }
}

// tooHeavy reports whether opening a picture of type typ, whose header is cfg, would take
// more than maxDecoded.
func tooHeavy(data []byte, typ string, cfg image.Config) bool {
	return float64(cfg.Width)*float64(cfg.Height)*decodedDepth(data, typ, cfg) > maxDecoded
}

// decodedDepth is the most bytes a pixel takes while a picture is opened, judged from its
// header: for each type, what Go's decoder allocates.
func decodedDepth(data []byte, typ string, cfg image.Config) float64 {
	switch typ {
	case "image/png":
		// The header chunk is first and of one shape: the bit depth is at 24 and the
		// interlacing at 28. An interlaced picture's last pass is half of it, held beside
		// the whole.
		depth := 4.0
		if len(data) > 24 && data[24] == 16 {
			depth = 8
		}
		if len(data) > 28 && data[28] != 0 {
			depth *= 1.5
		}
		return depth
	case "image/jpeg":
		samples, progressive := jpegSamples(data)
		depth := samples
		if progressive {
			depth += 4 * samples // every coefficient is kept, 4 bytes each, until the last scan
		}
		if cfg.ColorModel == color.RGBAModel || cfg.ColorModel == color.CMYKModel {
			depth += 4 // turned into RGBA or CMYK beside its planes
		}
		if jpegOrientation(data) > 1 {
			depth += 4 // turned upright in a copy
		}
		return depth
	default:
		return 4
	}
}

// jpegSamples reads a JPEG's frame header: how many samples it holds a pixel (3 for full
// color, 1.5 when color is kept at half size each way) and whether it is progressive. A
// file whose header isn't found is taken at the most, 4 and progressive.
func jpegSamples(data []byte) (perPixel float64, progressive bool) {
	for i := 2; i+4 <= len(data); {
		if data[i] != 0xFF {
			break
		}
		marker := data[i+1]
		if marker == 0xFF { // a fill byte
			i++
			continue
		}
		// A marker with no length, or one that is too short, has no place before the frame
		// header. Stepping over it could land past the header the decoder goes by.
		size := int(data[i+2])<<8 | int(data[i+3])
		if marker < 0x02 || (marker >= 0xD0 && marker <= 0xD9) || size < 2 {
			break
		}
		if marker < 0xC0 || marker > 0xC2 {
			i += 2 + size
			continue
		}
		components := 0
		if i+10 <= len(data) {
			components = int(data[i+9])
		}
		if components < 1 || components > 4 || i+10+3*components > len(data) {
			break
		}
		if components == 1 {
			return 1, marker == 0xC2
		}
		var widest, tallest, total int
		for c := range components {
			factors := data[i+10+3*c+1]
			wide, tall := int(factors>>4), int(factors&0x0F)
			widest, tallest = max(widest, wide), max(tallest, tall)
			total += wide * tall
		}
		if total == 0 {
			break
		}
		return float64(total) / float64(widest*tallest), marker == 0xC2
	}
	return 4, true
}
