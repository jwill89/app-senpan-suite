import { describe, expect, it } from 'vitest'
import { parseCssColor, toHexColor } from '@/lib/color'

describe('parseCssColor', () => {
  it('reads a hex and an rgb color, leaving any alpha out', () => {
    expect(parseCssColor('#d6bdae')).toEqual([214, 189, 174])
    expect(parseCssColor('rgba(229, 49, 112, 0.55)')).toEqual([229, 49, 112])
  })

  it('gives nothing for a color written another way', () => {
    expect(parseCssColor('rebeccapurple')).toBeNull()
    expect(parseCssColor('#d6')).toBeNull()
  })
})

describe('toHexColor', () => {
  it('writes a color in the form the color field takes, its alpha with it', () => {
    expect(toHexColor('#d6bdae')).toBe('#d6bdaeff')
    expect(toHexColor('rgba(229,49,112,0.55)')).toBe('#e531708c')
    expect(toHexColor('#e531708c')).toBe('#e531708c')
  })

  it('gives nothing for one it can’t read', () => {
    expect(toHexColor('')).toBe('')
    expect(toHexColor('rebeccapurple')).toBe('')
  })
})
