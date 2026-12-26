/**
 * The component kit's colors in any theme, worked out from the theme's tokens alone.
 *
 * `applyKitTheme` (`kitTheme.ts`) reads the theme on the page. The theme editor needs the
 * same colors for a theme that is still being edited, or that no page wears, so this reads
 * what `kit-theme.css` gives each of the kit's tokens and follows it through the theme's.
 * The stylesheet stays the one place that says which color is which.
 */
import {
  COLOR_TOKENS,
  mixRgb,
  type Rgb,
  type TokenPair,
} from '@jwill89/shared-components-vue/contrast'
import STYLESHEET from '@/assets/styles/kit-theme.css?raw'
import { parseCssColor } from '@/lib/color'
import { WORKED_OUT, workOutKitColors, type WorkedOutColors } from '@/lib/kitTheme'

/** What `kit-theme.css` gives each of the kit's tokens, by its name without `--kit-`. */
export const KIT_GIVEN: ReadonlyMap<string, string> = new Map(
  [...STYLESHEET.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/--kit-([\w-]+):\s*([^;]+);/g)].map(
    (match) => [match[1] ?? '', (match[2] ?? '').trim()] as const,
  ),
)

/** A color as the stylesheet writes one, in a theme's: a hex, a `var()` or a mix of two. */
function colorIn(theme: Readonly<Record<string, string>>, css: string): Rgb | null {
  const mix = /^color-mix\(in srgb, (.+) (\d+)%, (.+)\)$/.exec(css)
  if (mix) {
    const [, base = '', share = '', toward = ''] = mix
    const [a, b] = [colorIn(theme, base), colorIn(theme, toward)]
    return a && b && mixRgb(a, b, 1 - Number(share) / 100)
  }
  const name = /^var\(--([\w-]+)\)$/.exec(css)?.[1]
  if (name?.startsWith('kit-')) {
    return colorIn(theme, KIT_GIVEN.get(name.slice('kit-'.length)) ?? '')
  }
  return parseCssColor(name ? (theme[name] ?? '') : css)
}

/** The kit's token a token is the same color as, or itself. */
function sameAs(token: string): string {
  return /^var\(--kit-([\w-]+)\)$/.exec(KIT_GIVEN.get(token) ?? '')?.[1] ?? token
}

/** The kit's color tokens in one theme, each by its name without `--kit-`. */
export type KitPalette = ReadonlyMap<string, Rgb>

/**
 * Every color the kit draws with, in a theme given whole (each token set). Null where one
 * can't be read, as while a color is being typed.
 */
export function kitPalette(theme: Readonly<Record<string, string>>): KitPalette | null {
  const from = new Map(WORKED_OUT.map((token) => [token, colorIn(theme, `var(--${token})`)]))
  const lent = new Map(
    COLOR_TOKENS.map((token) => [token, colorIn(theme, KIT_GIVEN.get(token) ?? '')]),
  )
  if ([...from.values(), ...lent.values()].includes(null)) {
    return null
  }
  const given = lent as Map<string, Rgb>
  const colors = new Map<string, Rgb>(
    Object.entries(
      workOutKitColors(
        (token) => given.get(token) ?? [0, 0, 0],
        Object.fromEntries(from) as WorkedOutColors,
      ),
    ),
  )
  return new Map(
    COLOR_TOKENS.map((token) => [
      token,
      colors.get(sameAs(token)) ?? given.get(token) ?? [0, 0, 0],
    ]),
  )
}

/** The palette as custom properties, for a part of the page that shows another theme. */
export function kitPaletteStyle(palette: KitPalette): Record<string, string> {
  return Object.fromEntries(
    [...palette].map(([token, rgb]) => [`--kit-${token}`, `rgb(${rgb.join(', ')})`]),
  )
}

/** The theme's tokens a kit token takes its color from, the one a person would change first. */
export function themeTokensOf(token: string): string[] {
  const css = KIT_GIVEN.get(sameAs(token)) ?? ''
  const named = [...css.matchAll(/var\(--([\w-]+)\)/g)].map((match) => match[1] ?? '')
  return named.length || !(WORKED_OUT as readonly string[]).includes(sameAs(token))
    ? named
    : [sameAs(token)]
}

/** The token at the bottom of a pair's background, and what each wash over it is made of. */
export function layersOf(bg: TokenPair['bg']): { base: string; washes: string[] } {
  if (typeof bg === 'string') {
    return { base: bg, washes: [] }
  }
  const under = layersOf(bg.base)
  return { base: under.base, washes: [...under.washes, bg.toward] }
}
