import {
  COLOR_TOKENS,
  TOKEN_PAIRS,
  describePair,
  mixRgb,
  pairRatio,
  parseHex,
  type Rgb,
} from '@jwill89/shared-components-vue/contrast'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  LENT,
  WORKED_OUT,
  applyKitTheme,
  kitThemeCss,
  workOutKitColors,
  type WorkedOutColors,
} from '@/lib/kitTheme'
import STYLESHEET from '@/assets/styles/kit-theme.css?raw'
import { applyCustomCSS, onThemeApplied } from '@/lib/theme'
import { defaultTokens } from '@/lib/theme-tokens'

const DEFAULT_TOKENS = defaultTokens()

/** What `kit-theme.css` gives each of the kit's tokens, by its name without `--kit-`. */
const GIVEN = new Map(
  [...STYLESHEET.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/--kit-([\w-]+):\s*([^;]+);/g)].map(
    (match) => [match[1] ?? '', (match[2] ?? '').trim()] as const,
  ),
)

/** A color as the stylesheet writes one, in a theme's colors: a hex, a `var()` or a mix. */
function colorIn(theme: Record<string, string>, css: string): Rgb {
  const mix = /^color-mix\(in srgb, (.+) (\d+)%, (.+)\)$/.exec(css)
  if (mix) {
    const [, base = '', share = '', toward = ''] = mix
    return mixRgb(colorIn(theme, base), colorIn(theme, toward), 1 - Number(share) / 100)
  }
  const name = /^var\(--([\w-]+)\)$/.exec(css)?.[1]
  if (name?.startsWith('kit-')) {
    return colorIn(theme, GIVEN.get(name.slice('kit-'.length)) ?? '')
  }
  const hex = name ? (theme[name] ?? '') : css
  const [, r, g, b] = /^#(.)(.)(.)$/.exec(hex) ?? []
  return parseHex(r && g && b ? `#${r}${r}${g}${g}${b}${b}` : hex)
}

function workedOut(theme: Record<string, string>): WorkedOutColors {
  return workOutKitColors(
    (token) => colorIn(theme, GIVEN.get(token) ?? ''),
    Object.fromEntries(
      WORKED_OUT.map((token) => [token, colorIn(theme, `var(--${token})`)]),
    ) as WorkedOutColors,
  )
}

/** The pairs that fall short of their floor in a theme, in words. */
function shortfalls(theme: Record<string, string>): string[] {
  const colors = workedOut(theme)
  const colorOf = (token: string): Rgb => {
    const same = token === 'focus-ring' || token === 'info' ? 'accent' : token
    return (colors as Partial<Record<string, Rgb>>)[same] ?? colorIn(theme, GIVEN.get(same) ?? '')
  }
  return TOKEN_PAIRS.filter((pair) => pairRatio(pair, colorOf) < pair.floor).map(
    (pair) => `${describePair(pair)}: ${pairRatio(pair, colorOf).toFixed(2)}`,
  )
}

/** A dark theme in cool colors, and a light one. */
const NIGHT = {
  ...DEFAULT_TOKENS,
  'page-bg': '#10131c',
  'panel-bg': '#1b2030',
  'panel-raised-bg': '#232a3d',
  'input-bg': '#1b2030',
  accent: '#7f9cf5',
  highlight: '#f5c26b',
  text: '#f2f5ff',
  'text-muted': '#cdd5ee',
  'text-on-accent': '#0c0f18',
}
const DAY = {
  ...DEFAULT_TOKENS,
  'page-bg': '#f7f3ea',
  'panel-bg': '#ffffff',
  'panel-raised-bg': '#f1ebdd',
  'input-bg': '#ffffff',
  'control-border': '#cbbfa6',
  accent: '#6b4a2f',
  highlight: '#7a5230',
  text: '#1d1710',
  'text-muted': '#463c2e',
  'text-on-accent': '#ffffff',
}

describe('kit-theme.css', () => {
  it('sets every color the kit draws with', () => {
    expect(COLOR_TOKENS.filter((token) => !GIVEN.has(token))).toEqual([])
  })

  it('holds what is worked out for the built-in theme', () => {
    const colors = workedOut(DEFAULT_TOKENS)
    expect(Object.fromEntries(WORKED_OUT.map((token) => [token, GIVEN.get(token)]))).toEqual(
      Object.fromEntries(
        WORKED_OUT.map((token) => [
          token,
          `#${colors[token].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`,
        ]),
      ),
    )
  })
})

describe('workOutKitColors', () => {
  it.each([
    ['the built-in theme', DEFAULT_TOKENS],
    ['a dark theme', NIGHT],
    ['a light theme', DAY],
  ])('clears every pair the kit draws in %s', (_name, theme) => {
    expect(shortfalls(theme)).toEqual([])
  })

  it('leaves a color that already clears its pairs as the theme has it', () => {
    const colors = workedOut({ ...NIGHT, highlight: '#ffe9b8' })
    expect(colors.highlight).toEqual([255, 233, 184])
  })

  it('comes as near as it can where no mix clears the pairs', () => {
    // Text and page of one gray: nothing between them can be read, and it still ends.
    const flat = { ...DEFAULT_TOKENS, text: '#777777', 'page-bg': '#777777' }
    expect(shortfalls(flat)).not.toEqual([])
  })
})

describe('kitThemeCss', () => {
  it('writes each color on :root', () => {
    const colors = workedOut(DEFAULT_TOKENS)
    const css = kitThemeCss(colors)
    expect(css).toMatch(/^:root\{--kit-accent:rgb\(\d+, \d+, \d+\);/)
    expect(css.match(/--kit-/g)).toHaveLength(WORKED_OUT.length)
  })
})

describe('applyKitTheme', () => {
  let theme: Record<string, string> = NIGHT
  /** The one color the browser gives back in a form that isn't sRGB. */
  let unreadable = ''

  beforeEach(() => {
    theme = NIGHT
    unreadable = ''
    // jsdom works out no `var()`, so the probe's color is answered from the theme here.
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => {
      const css = resolved((element as HTMLElement).style.color)
      const color = css === unreadable ? 'lab(50% 40 59)' : `rgb(${colorIn(theme, css).join(', ')})`
      return { color } as CSSStyleDeclaration
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    document.getElementById('kit-theme')?.remove()
    document.getElementById('bingo-custom-theme')?.remove()
  })

  /** A color of the kit's as the stylesheet gives it, and any other as it is. */
  function resolved(css: string): string {
    const name = /^var\(--kit-([\w-]+)\)$/.exec(css)?.[1]
    return name ? (GIVEN.get(name) ?? '') : css
  }

  function written(): string {
    return document.getElementById('kit-theme')?.textContent ?? ''
  }

  it('writes the colors of the theme on the page, and leaves nothing else behind', () => {
    applyKitTheme()
    expect(written()).toBe(kitThemeCss(workedOut(NIGHT)))
    expect(document.body.childElementCount).toBe(0)
  })

  it('writes over its last colors when the theme changes', () => {
    applyKitTheme()
    theme = DAY
    applyKitTheme()
    expect(document.querySelectorAll('#kit-theme')).toHaveLength(1)
    expect(written()).toBe(kitThemeCss(workedOut(DAY)))
  })

  it('leaves the last colors standing when one can’t be read', () => {
    applyKitTheme()
    const before = written()
    theme = DAY
    unreadable = 'var(--text)'
    applyKitTheme()
    expect(written()).toBe(before)
  })

  it('follows a theme as it is applied, until it is stopped', () => {
    const stop = onThemeApplied(applyKitTheme)
    applyCustomCSS(':root{--accent:#fff}')
    expect(written()).toBe(kitThemeCss(workedOut(NIGHT)))
    stop()
    theme = DAY
    applyCustomCSS('')
    expect(written()).toBe(kitThemeCss(workedOut(NIGHT)))
  })
})

describe('LENT', () => {
  it('holds every kit color but the six worked out and the two that are the accent', () => {
    expect([...LENT, ...WORKED_OUT, 'focus-ring', 'info'].sort()).toEqual([...COLOR_TOKENS].sort())
  })
})
