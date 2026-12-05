import { describe, it, expect } from 'vitest'
import { placeholderSide, placeholderStyle, stallName } from '@/lib/stampcard'

describe('stallName', () => {
  /**
   * Mirrors Go's StampRallyStamp.DisplayStall: first non-blank of the map
   * occupant's stall name, then the affiliate, then the venue's own default.
   *
   * The order is the whole point. A rally linked to a festival map takes its
   * stamps from pitch OCCUPANTS and the server joins that occupant's name, so
   * preferring the affiliate would label a map-linked stamp by the partner behind
   * the booth rather than the booth - and fall all the way back to "Senpan Tea House"
   * for an occupant with no affiliate at all, which is precisely the case a
   * festival map exists to describe.
   */
  it('prefers the occupant stall name over the affiliate', () => {
    expect(stallName('Flora Teahouse', 'Lunaria')).toBe('Flora Teahouse')
  })

  it('falls back to the affiliate when there is no stall name', () => {
    expect(stallName('', 'Lunaria')).toBe('Lunaria')
    expect(stallName('   ', 'Lunaria')).toBe('Lunaria')
  })

  it('falls back to the venue when neither is set', () => {
    expect(stallName('', '')).toBe('Senpan Tea House')
    expect(stallName('')).toBe('Senpan Tea House')
  })

  it('trims what it returns', () => {
    expect(stallName('  Flora Teahouse  ')).toBe('Flora Teahouse')
  })

  /**
   * The public card view passes a single already-resolved name (the server sends
   * DisplayStall in PublicStamp.affiliate_name), so the one-argument form has to
   * keep behaving as a plain "this name, or the default".
   */
  it('works with a single already-resolved name', () => {
    expect(stallName('Whoever Is Here Today')).toBe('Whoever Is Here Today')
  })
})

describe('placeholderSide', () => {
  const slot = (width: number, height: number) => ({ x: 0, y: 0, width, height, rotation: 0 })

  it('fits the smallest slot, measuring a height against the width of the card', () => {
    // A card twice as wide as it is tall: 20% of its height is 10% of its width.
    expect(placeholderSide([slot(12, 30), slot(30, 20), slot(40, 40)], 0.5)).toBe(10)
    // The same slots on a square card: the narrowest width wins.
    expect(placeholderSide([slot(12, 30), slot(30, 20), slot(40, 40)], 1)).toBe(12)
  })

  it("takes the rally's own size over the fit", () => {
    expect(placeholderSide([slot(12, 30)], 0.5, 18)).toBe(18)
    expect(placeholderSide([], 0, 18)).toBe(18)
  })

  it('draws nothing before the card is measured, or with no slots', () => {
    expect(placeholderSide([slot(12, 30)], 0)).toBe(0)
    expect(placeholderSide([], 1)).toBe(0)
  })
})

describe('placeholderStyle', () => {
  it('centers a square of the given side on its slot, upright', () => {
    const style = placeholderStyle({ x: 10, y: 20, width: 30, height: 10, rotation: 25 }, 8)
    expect(style).toEqual({
      left: '25%',
      top: '25%',
      width: '8%',
      aspectRatio: '1',
      transform: 'translate(-50%, -50%)',
    })
  })
})
