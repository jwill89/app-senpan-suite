/**
 * The component kit's colors that a theme can't lend as they are.
 *
 * `kit-theme.css` points most of the kit's color tokens straight at the theme's. Six need
 * more: the kit draws the accent, the highlight and the danger, success and warning tones
 * as words on every surface, at 7:1, and `control-border` as a control's edge, at 3:1,
 * where a theme's own are fills and dividers. Each is moved toward the theme's text color
 * by the least that clears every pair the kit draws it in, so a theme keeps its hue
 * wherever its colors allow it. The pairs, their floors and the arithmetic are the kit's
 * own (its `contrast` entry), so a weight the kit changes is followed here.
 *
 * The result is written after the theme, in a `<style>` element of its own that carries the
 * page's nonce. `useKitTheme` keeps it in step with the theme on the page.
 */
import {
  COLOR_TOKENS,
  TOKEN_PAIRS,
  backgroundTokens,
  mixRgb,
  pairRatio,
  parseComputedColor,
  type Rgb,
  type TokenPair,
} from '@jwill89/shared-components-vue/contrast'
import { cspNonce } from '@/lib/csp'

/**
 * The colors worked out, in the order they are: the accent first, since a tone's alert has
 * links and a wash made from it. Each starts from the theme's token of the same name.
 */
export const WORKED_OUT = [
  'accent',
  'danger',
  'success',
  'warning',
  'control-border',
  'highlight',
] as const

export type WorkedOutToken = (typeof WORKED_OUT)[number]

export type WorkedOutColors = Record<WorkedOutToken, Rgb>

/** The kit's tokens that are another's color (`kit-theme.css` points each at it). */
const SAME_AS: Readonly<Record<string, WorkedOutToken>> = {
  'focus-ring': 'accent',
  info: 'accent',
}

function isWorkedOut(token: string): token is WorkedOutToken {
  return (WORKED_OUT as readonly string[]).includes(token)
}

/** The kit's tokens a theme lends as they are, which `workOutKitColors` is given. */
export const LENT = COLOR_TOKENS.filter((token) => !isWorkedOut(SAME_AS[token] ?? token))

/** The pairs a color is part of, in front or behind. */
function pairsOf(token: WorkedOutToken): TokenPair[] {
  return TOKEN_PAIRS.filter((pair) =>
    [pair.fg, ...backgroundTokens(pair.bg)].some((name) => (SAME_AS[name] ?? name) === token),
  )
}

/** How many times the colors are gone over: a tone moved late shifts the accent's pairs. */
const PASSES = 4

/**
 * The colors worked out for one theme. `lent` gives the kit's color for each token the
 * theme lends as it is, by its name without `--kit-`; `from` is the theme's own color for
 * each that is worked out. Where no mix clears every pair, the one that comes nearest is
 * taken, and the theme editor's report names what still falls short.
 */
export function workOutKitColors(
  lent: (token: string) => Rgb,
  from: Readonly<WorkedOutColors>,
): WorkedOutColors {
  const text = lent('text')
  const colors: WorkedOutColors = { ...from }
  const colorOf = (token: string): Rgb => {
    const name = SAME_AS[token] ?? token
    return isWorkedOut(name) ? colors[name] : lent(name)
  }

  /** How far the worst of `pairs` stands from its floor: 1 or more clears them all. */
  const margin = (pairs: readonly TokenPair[]): number =>
    Math.min(...pairs.map((pair) => pairRatio(pair, colorOf) / pair.floor))

  for (let pass = 0; pass < PASSES; pass++) {
    let moved = false
    for (const token of WORKED_OUT) {
      const pairs = pairsOf(token)
      if (margin(pairs) >= 1) {
        continue
      }
      let best = { color: colors[token], margin: -Infinity }
      for (let percent = 0; percent <= 100; percent++) {
        colors[token] = mixRgb(from[token], text, percent / 100)
        const reached = margin(pairs)
        if (reached > best.margin) {
          best = { color: colors[token], margin: reached }
        }
        if (reached >= 1) {
          break
        }
      }
      colors[token] = best.color
      moved = true
    }
    if (!moved) {
      break
    }
  }
  return colors
}

/** The colors as a stylesheet: `:root{--kit-accent:rgb(...);...}`. */
export function kitThemeCss(colors: Readonly<WorkedOutColors>): string {
  const lines = WORKED_OUT.map((token) => `--kit-${token}:rgb(${colors[token].join(', ')});`)
  return `:root{${lines.join('')}}`
}

/** A color property as the page computes it, whatever it is written in terms of. */
function computed(probe: HTMLElement, property: string): Rgb | undefined {
  probe.style.color = `var(${property})`
  return parseComputedColor(getComputedStyle(probe).color)?.rgb
}

/** Whether every color was read. */
function isWhole<K>(colors: Map<K, Rgb | undefined>): colors is Map<K, Rgb> {
  return ![...colors.values()].includes(undefined)
}

/** What a token that is none of the kit's has: no pair names one. */
const NONE: Rgb = [0, 0, 0]

const STYLE_ID = 'kit-theme'

/**
 * Works the colors out from the theme on the page and writes them. A theme with a color the
 * browser doesn't give back as sRGB leaves the last ones standing.
 */
export function applyKitTheme(): void {
  const probe = document.createElement('span')
  probe.hidden = true
  document.body.append(probe)
  const lent = new Map(LENT.map((token) => [token, computed(probe, `--kit-${token}`)]))
  const from = new Map(WORKED_OUT.map((token) => [token, computed(probe, `--${token}`)]))
  probe.remove()
  if (!isWhole(lent) || !isWhole(from)) {
    return
  }

  let element = document.getElementById(STYLE_ID)
  if (!element) {
    element = document.createElement('style')
    element.id = STYLE_ID
    element.nonce = cspNonce
    document.head.append(element)
  }
  element.textContent = kitThemeCss(
    workOutKitColors(
      (token) => lent.get(token) ?? NONE,
      Object.fromEntries(from) as WorkedOutColors,
    ),
  )
}
