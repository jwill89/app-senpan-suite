import { describe, expect, it } from 'vitest'
import { containedShare } from '@/lib/lightbox'

describe('containedShare', () => {
  // A 1000 x 500 frame at (100, 50) holding a 400 x 400 picture: drawn 500 x 500,
  // centered, so 250 px bands sit either side of it.
  const box = { left: 100, top: 50, width: 1000, height: 500 }
  const square = { width: 400, height: 400 }

  it('measures from the picture as drawn, not the frame around it', () => {
    expect(containedShare(box, square, { x: 350, y: 50 })).toEqual({ x: 0, y: 0 })
    expect(containedShare(box, square, { x: 600, y: 300 })).toEqual({ x: 0.5, y: 0.5 })
    expect(containedShare(box, square, { x: 850, y: 550 })).toEqual({ x: 1, y: 1 })
  })

  it('takes a click in a band beside the picture as its nearest edge', () => {
    expect(containedShare(box, square, { x: 120, y: 300 })).toEqual({ x: 0, y: 0.5 })
    expect(containedShare(box, square, { x: 1090, y: 300 })).toEqual({ x: 1, y: 0.5 })
  })

  it('measures a wide picture letterboxed top and bottom', () => {
    // 2000 x 500 into 1000 x 500: drawn 1000 x 250, with 125 px bands above and below.
    expect(containedShare(box, { width: 2000, height: 500 }, { x: 350, y: 300 })).toEqual({
      x: 0.25,
      y: 0.5,
    })
    expect(containedShare(box, { width: 2000, height: 500 }, { x: 350, y: 60 })).toEqual({
      x: 0.25,
      y: 0,
    })
  })

  it('has nothing to measure before the picture has loaded', () => {
    expect(containedShare(box, { width: 0, height: 0 }, { x: 1, y: 1 })).toBeNull()
    expect(containedShare({ ...box, width: 0 }, square, { x: 1, y: 1 })).toBeNull()
  })
})
