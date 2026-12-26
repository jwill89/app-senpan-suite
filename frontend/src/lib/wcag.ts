/**
 * WCAG 2.2 contrast auditing for themes.
 *
 * Scores the real text/background pairings a theme produces against WCAG's contrast
 * minimums and returns the report the theme editor shows under "Check WCAG compliance".
 * Two lists make it: Senpan's own pairings below (body text, links, headings, board
 * numbers, ...), which the Go checker in `backend/cmd/themetool` mirrors (keep the two in
 * step), and every pair the component kit draws, read from its `contrast` entry and
 * measured in the colors `kitPalette.ts` works out for the theme. The kit's pairs and their
 * weights are never copied here, so a wash the kit changes is followed; themetool can't
 * read them, and checks Senpan's own alone.
 *
 * Thresholds: normal text AA 4.5:1 / AAA 7:1; large text AA 3:1 / AAA 4.5:1; a control's
 * edge or an icon 3:1, which has no stricter level.
 */
import {
  TOKEN_PAIRS,
  backgroundRgb,
  contrastRatio as rgbRatio,
  describePair,
  type Rgb,
  type TokenPair,
} from '@jwill89/shared-components-vue/contrast'
import { parseCssColor } from '@/lib/color'
import { KIT_GIVEN, kitPalette, layersOf, themeTokensOf, type KitPalette } from '@/lib/kitPalette'

/** A checked pairing. `fg` is a token name or a literal "#hex"; `bg` is a token name. */
interface Pair {
  /** Stable id; matches a `data-pair` element in the editor's live preview. */
  id: string
  fg: string
  bg: string
  /** What the user sees this pairing as. */
  label: string
  /** Where in the UI this pairing appears - shown in the report for context. */
  where: string
  /** Large/display text (board numbers, called number) - relaxed thresholds. */
  large?: boolean
  /** Short glyph shown in the report's live contrast chip. */
  sample?: string
}

const PAIRS: Pair[] = [
  {
    id: 'body-page',
    fg: 'text',
    bg: 'page-bg',
    label: 'Body text on the page',
    where: 'Page background, outside any panel',
  },
  {
    id: 'body-panel',
    fg: 'text',
    bg: 'panel-bg',
    label: 'Body text on a panel',
    where: 'Paragraphs and labels inside panels',
  },
  {
    id: 'body-raised',
    fg: 'text',
    bg: 'panel-raised-bg',
    label: 'Body text on a raised surface',
    where: 'Table rows, chips, nested panels',
  },
  {
    id: 'input-text',
    fg: 'text',
    bg: 'input-bg',
    label: 'Text typed into a field',
    where: 'What you type into inputs/textareas',
  },
  {
    id: 'muted-page',
    fg: 'text-muted',
    bg: 'page-bg',
    label: 'Muted text on the page',
    where: 'Hints/captions outside panels',
  },
  {
    id: 'muted-panel',
    fg: 'text-muted',
    bg: 'panel-bg',
    label: 'Muted text on a panel',
    where: 'Secondary/help text inside panels',
  },
  {
    id: 'muted-raised',
    fg: 'text-muted',
    bg: 'panel-raised-bg',
    label: 'Muted text on a raised surface',
    where: 'Secondary text in rows/chips',
  },
  {
    id: 'placeholder',
    fg: 'text-muted',
    bg: 'input-bg',
    label: 'Placeholder text in a field',
    where: 'The grayed prompt inside empty inputs',
  },
  {
    id: 'link-panel',
    fg: 'accent',
    bg: 'panel-bg',
    label: 'Link on a panel',
    where: 'Hyperlinks inside panels',
  },
  {
    id: 'link-page',
    fg: 'accent',
    bg: 'page-bg',
    label: 'Link on the page',
    where: 'Hyperlinks on the page background',
  },
  {
    id: 'heading-panel',
    fg: 'highlight',
    bg: 'panel-bg',
    label: 'Heading on a panel',
    where: 'Section headings inside panels',
  },
  {
    id: 'heading-page',
    fg: 'highlight',
    bg: 'page-bg',
    label: 'Heading on the page',
    where: 'Headings on the page background',
  },
  {
    id: 'heading-raised',
    fg: 'highlight',
    bg: 'panel-raised-bg',
    label: 'Heading on a raised surface',
    where: 'Headings inside rows/nested panels',
  },
  // The B-I-N-G-O column letters paint with --highlight over the board wrapper's
  // gradient (--board-gradient-start -> --board-gradient-end); check both stops.
  {
    id: 'bingo-top',
    fg: 'highlight',
    bg: 'board-gradient-start',
    label: 'B-I-N-G-O header letters (board top)',
    where: 'The B I N G O column letters',
    large: true,
    sample: 'B',
  },
  {
    id: 'bingo-bottom',
    fg: 'highlight',
    bg: 'board-gradient-end',
    label: 'B-I-N-G-O header letters (board bottom)',
    where: 'The B I N G O column letters',
    large: true,
    sample: 'O',
  },
  {
    id: 'called-num',
    fg: 'text-on-accent',
    bg: 'highlight',
    label: 'Called number on its badge',
    where: 'The big "last called" number',
    large: true,
    sample: '52',
  },
  {
    id: 'winner-chip',
    fg: 'text-on-accent',
    bg: 'text-muted',
    label: 'Winner chip label',
    where: 'The winner announcement chip',
  },
  {
    id: 'board-num',
    fg: 'text-on-accent',
    bg: 'board-cell-bg',
    label: 'Bingo board number',
    where: 'Numbers in the board cells',
    large: true,
    sample: '12',
  },
  {
    id: 'board-num-hover',
    fg: 'text-on-accent',
    bg: 'board-cell-hover-bg',
    label: 'Bingo board number (hover)',
    where: 'A board number while hovered',
    large: true,
    sample: '12',
  },
  {
    id: 'free-num',
    fg: 'text-on-accent',
    bg: 'board-free-bg',
    label: 'FREE cell number',
    where: 'The center FREE cell',
    large: true,
    sample: 'FREE',
  },
]

/** WCAG contrast ratio between two CSS colors, or null if either won't parse. */
export function contrastRatio(fg: string, bg: string): number | null {
  const a = parseCssColor(fg)
  const b = parseCssColor(bg)
  return a && b && rgbRatio(a, b)
}

/** What a kit pair's front color draws, as the report says it. */
const DRAWS: Readonly<Record<string, string>> = {
  text: 'Text',
  'text-muted': 'Muted text',
  accent: 'A link or a quiet button',
  'focus-ring': 'The focus ring',
  danger: 'An error',
  success: 'A success message',
  warning: 'A warning',
  info: 'A note',
  highlight: 'A heading',
  'control-border': 'A control’s edge',
  'on-accent': 'A primary button’s label',
  'on-danger': 'A danger button’s label',
  'on-success': 'A confirm button’s label',
  'on-warning': 'A caution button’s label',
  surface: 'A tooltip’s words',
}

/** What a kit pair sits on, by the token at the bottom of its background. */
const SITS_ON: Readonly<Record<string, string>> = {
  surface: 'on the page',
  'surface-raised': 'on a panel',
  'surface-sunken': 'on a raised surface',
  'field-fill': 'in a field',
  text: 'on its box',
}

/** The part of the live preview that shows a kit pair (`data-pair` in ThemeTokenEditor). */
function previewOf({ fg, bg, state = '' }: TokenPair): string {
  const { base } = layersOf(bg)
  const tone = /\b(success|error|warning|info) (?:alert|toast)/.exec(state)?.[1]
  if (tone) {
    return `kit-${tone}`
  }
  if (fg.startsWith('on-') || /(primary|secondary) button/.test(state)) {
    const variant = /(primary|secondary) button/.exec(state)?.[1] ?? fg.slice('on-'.length)
    return `kit-button-${variant === 'accent' ? 'primary' : variant}`
  }
  if (base === 'text') {
    return 'kit-tooltip'
  }
  if (/open (list|menu)/.test(state)) {
    return 'kit-list'
  }
  return `kit-${base}`
}

/** A kit pair's id: what it is in words, as a slug, which stays put as the kit adds more. */
function idOf(pair: TokenPair): string {
  return describePair(pair)
    .replace(/--kit-/g, '')
    .replace(/[^\w%]+/g, '-')
    .replace(/-$/, '')
}

/** The theme token a kit token is, where the theme lends it as it is. */
function lentBy(token: string): string | undefined {
  return /^var\(--(?!kit-)([\w-]+)\)$/.exec(KIT_GIVEN.get(token) ?? '')?.[1]
}

/** Whether Senpan's own list already measures the same two colors of the theme. */
function isMeasured({ fg, bg }: TokenPair): boolean {
  const [front, behind] = [lentBy(fg), typeof bg === 'string' ? lentBy(bg) : undefined]
  return (
    front !== undefined &&
    behind !== undefined &&
    PAIRS.some((pair) => pair.fg === front && pair.bg === behind)
  )
}

/** The kit's pairs the report adds to Senpan's own. */
const KIT_PAIRS = TOKEN_PAIRS.filter((pair) => !isMeasured(pair))

export type PairStatus = 'aaa' | 'aa' | 'fail'

export interface PairResult {
  id: string
  label: string
  where: string
  /** Foreground source: a token name, or a literal "#hex" (the caution ink). */
  fg: string
  /** Background token name. */
  bg: string
  /** The theme tokens washed over the background, bottom up; most pairings have none. */
  washes: string[]
  /** The `data-pair` in the live preview that shows it. */
  preview: string
  /** Resolved CSS color the foreground actually renders as. */
  fgColor: string
  /** Resolved CSS color the background actually renders as. */
  bgColor: string
  /** Glyph for the live contrast chip. */
  sample: string
  ratio: number
  large: boolean
  /** Whether it is an edge or an icon rather than words: WCAG asks 3:1 and no more. */
  mark: boolean
  aaTarget: number
  aaaTarget: number
  aaPass: boolean
  aaaPass: boolean
  status: PairStatus
}

export interface WcagReport {
  /** Best level the whole theme satisfies. */
  level: 'AAA' | 'AA' | 'fail'
  results: PairResult[]
  errors: PairResult[] // below AA
  warnings: PairResult[] // AA but not AAA
  passes: PairResult[] // AAA
}

/** A measured pairing, with each level it reaches. */
function graded(
  pair: Omit<PairResult, 'aaPass' | 'aaaPass' | 'status' | 'aaTarget' | 'aaaTarget'>,
): PairResult {
  const aaTarget = pair.large || pair.mark ? 3 : 4.5
  const aaaTarget = pair.mark ? 3 : pair.large ? 4.5 : 7
  const aaPass = pair.ratio >= aaTarget
  const aaaPass = pair.ratio >= aaaTarget
  return {
    ...pair,
    aaTarget,
    aaaTarget,
    aaPass,
    aaaPass,
    status: aaaPass ? 'aaa' : aaPass ? 'aa' : 'fail',
  }
}

/** One of Senpan's own pairings, in a theme's colors. */
function measureOwn(pair: Pair, tokens: Readonly<Record<string, string>>): PairResult {
  const fgColor = pair.fg.startsWith('#') ? pair.fg : (tokens[pair.fg] ?? '')
  const bgColor = tokens[pair.bg] ?? ''
  return graded({
    id: pair.id,
    label: pair.label,
    where: pair.where,
    fg: pair.fg,
    bg: pair.bg,
    washes: [],
    preview: pair.id,
    fgColor,
    bgColor,
    sample: pair.sample ?? 'Aa',
    ratio: contrastRatio(fgColor, bgColor) ?? 0,
    large: !!pair.large,
    mark: false,
  })
}

const css = (rgb: Rgb): string => `rgb(${rgb.join(', ')})`

/** One of the kit's pairs, in the colors worked out for a theme. */
function measureKit(pair: TokenPair, palette: KitPalette): PairResult {
  const { base, washes } = layersOf(pair.bg)
  const colorOf = (token: string): Rgb => palette.get(token) ?? [0, 0, 0]
  const [front, behind] = [colorOf(pair.fg), backgroundRgb(pair.bg, colorOf)]
  const drawn = DRAWS[pair.fg] ?? pair.fg
  const on = SITS_ON[base] ?? 'on its fill'
  return graded({
    id: idOf(pair),
    label: `${pair.kind === 'icon' ? `${drawn}’s icon` : drawn} ${on}`,
    where: pair.state
      ? pair.state.charAt(0).toUpperCase() + pair.state.slice(1)
      : 'Buttons, fields, messages and lists across the site',
    fg: themeTokensOf(pair.fg)[0] ?? KIT_GIVEN.get(pair.fg) ?? '',
    bg: themeTokensOf(base)[0] ?? '',
    washes: washes.flatMap((token) => themeTokensOf(token).slice(0, 1)),
    preview: previewOf(pair),
    fgColor: css(front),
    bgColor: css(behind),
    sample: pair.kind === 'text' ? 'Aa' : '●',
    ratio: rgbRatio(front, behind),
    large: false,
    mark: pair.floor === 3,
  })
}

/**
 * Audits a fully-populated token map (token name -> CSS value) and returns a
 * per-pairing report plus the overall level. Unparseable pairs are reported as
 * failures so they're never silently passed. While a color can't be read, as one half
 * typed can't, the kit's colors can't be worked out and its pairs are left out: Senpan's
 * own pairing of that color already fails.
 */
export function auditTheme(tokens: Record<string, string>): WcagReport {
  const palette = kitPalette(tokens)
  const results = [
    ...PAIRS.map((pair) => measureOwn(pair, tokens)),
    ...(palette ? KIT_PAIRS.map((pair) => measureKit(pair, palette)) : []),
  ]
  const errors = results.filter((r) => r.status === 'fail')
  const warnings = results.filter((r) => r.status === 'aa')
  const passes = results.filter((r) => r.status === 'aaa')
  const level: WcagReport['level'] = errors.length ? 'fail' : warnings.length ? 'AA' : 'AAA'
  return { level, results, errors, warnings, passes }
}
