package main

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"math"
)

// shade is a color of the given hue (0 to 1), saturation and value.
func shade(hue, saturation, value float64) color.RGBA {
	channel := func(n float64) uint8 {
		k := math.Mod(n+hue*6, 6)
		return uint8(255 * value * (1 - saturation*max(0, min(k, 4-k, 1))))
	}
	return color.RGBA{channel(5), channel(3), channel(1), 255}
}

// drawing paints a w by h picture a pixel at a time; x and y run from 0 to 1.
func drawing(w, h int, at func(x, y float64) color.RGBA) []byte {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for py := range h {
		for px := range w {
			img.SetRGBA(px, py, at(float64(px)/float64(w), float64(py)/float64(h)))
		}
	}
	var out bytes.Buffer
	_ = png.Encode(&out, img) // a bytes.Buffer takes every write, and the size is in range
	return out.Bytes()
}

// scene is an evening in one hue: a sky, a moon and hills.
func scene(w, h int, hue float64) []byte {
	tall := float64(h) / float64(w)
	return drawing(w, h, func(x, y float64) color.RGBA {
		far := 0.62 + 0.07*math.Sin(x*7+hue*20)
		near := 0.78 + 0.06*math.Sin(x*4+hue*50)
		switch {
		case y > near:
			return shade(hue, 0.65, 0.22)
		case y > far:
			return shade(hue, 0.55, 0.36)
		case math.Hypot(x-0.72, (y-0.28)*tall) < 0.07:
			return shade(hue+0.5, 0.12, 0.98)
		}
		return shade(hue, 0.6, 0.5+0.4*y)
	})
}

// badge is a disc on a see-through ground, ringed and starred: a logo, a stamp or a prize.
func badge(size int, hue float64) []byte {
	return drawing(size, size, func(x, y float64) color.RGBA {
		from := math.Hypot(x-0.5, y-0.5)
		star := 0.2 + 0.09*math.Cos(5*math.Atan2(y-0.5, x-0.5)+math.Pi/2)
		switch {
		case from > 0.48:
			return color.RGBA{}
		case from > 0.43, from < star:
			return shade(hue, 0.25, 0.97)
		}
		return shade(hue, 0.6, 0.6)
	})
}

// plan is the festival's ground from above: a path round a pond, on grass.
func plan(w, h int) []byte {
	return drawing(w, h, func(x, y float64) color.RGBA {
		ring := math.Hypot((x-0.5)*1.1, y-0.5)
		switch {
		case ring < 0.13:
			return shade(0.56, 0.55, 0.75)
		case ring > 0.2 && ring < 0.26, math.Abs(x-0.5) < 0.03 && y > 0.7:
			return shade(0.1, 0.3, 0.85)
		}
		return shade(0.32, 0.45, 0.5+0.04*math.Sin(x*60)*math.Sin(y*45))
	})
}
