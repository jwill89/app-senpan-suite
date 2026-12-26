import { describe, it, expect } from 'vitest'
import { TOKEN_PAIRS } from '@jwill89/shared-components-vue/contrast'
import { contrastRatio, auditTheme } from '@/lib/wcag'
import { defaultTokens, withDefaults } from '@/lib/theme-tokens'
import THEMES from '../../../../scripts/themes/themes.json'

describe('contrastRatio', () => {
  it('returns 21:1 for black on white', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 0)
  })

  it('returns 1:1 for identical colors', () => {
    expect(contrastRatio('#777777', '#777777')).toBeCloseTo(1, 5)
  })

  it('parses rgb()/modern slash syntax', () => {
    const a = contrastRatio('rgb(0 0 0)', '#ffffff')
    expect(a).toBeCloseTo(21, 0)
  })

  it('returns null for an unparseable color', () => {
    expect(contrastRatio('not-a-color', '#fff')).toBeNull()
  })
})

describe('auditTheme', () => {
  it('rates the built-in default theme as AAA with no errors', () => {
    const report = auditTheme(defaultTokens())
    expect(report.level).toBe('AAA')
    expect(report.errors).toHaveLength(0)
    expect(report.warnings).toHaveLength(0)
    expect(report.passes.length).toBe(report.results.length)
  })

  it('flags failures when text matches its background', () => {
    const broken = { ...defaultTokens(), text: '#1a1c17', 'page-bg': '#1a1c17' }
    const report = auditTheme(broken)
    expect(report.level).toBe('fail')
    expect(report.errors.some((r) => r.label.includes('Body text on the page'))).toBe(true)
  })

  it('classifies an AA-but-not-AAA pairing as a warning, not an error', () => {
    // Muted text between the two floors on the raised surface.
    const tokens = { ...defaultTokens(), 'text-muted': '#a9aa9c' }
    const report = auditTheme(tokens)
    expect(report.level).toBe('AA')
    expect(report.errors).toHaveLength(0)
    expect(report.warnings.some((r) => r.label.includes('Muted text'))).toBe(true)
  })

  it('measures a warning button’s fixed dark words on the theme’s amber', () => {
    // On a dark amber they fail: no theme token sets them.
    const report = auditTheme({ ...defaultTokens(), warning: '#201a08' })
    expect(report.errors.some((r) => r.preview === 'kit-button-warning')).toBe(true)
  })

  it('covers the B-I-N-G-O header letters and each button’s hover', () => {
    const { results } = auditTheme(defaultTokens())
    const ids = results.map((r) => r.id)
    // Pairings that are easy to miss - guard against regressions.
    expect(ids).toContain('bingo-top')
    expect(ids).toContain('bingo-bottom')
    const hovers = results.filter(
      (r) => r.preview.startsWith('kit-button-') && /hover/i.test(r.where),
    )
    expect(new Set(hovers.map((r) => r.preview)).size).toBeGreaterThan(3)
  })

  it('flags the BINGO header when --highlight matches a dark board gradient', () => {
    // A Summer-style theme: a dark highlight on a dark board frame.
    const report = auditTheme({
      ...defaultTokens(),
      highlight: '#063644',
      'board-gradient-start': '#0e4055',
      'board-gradient-end': '#0a3142',
    })
    expect(report.errors.some((r) => r.id === 'bingo-top')).toBe(true)
  })

  it('returns resolved colors, token names, and dual AA/AAA flags per pairing', () => {
    const report = auditTheme(defaultTokens())
    const board = report.results.find((r) => r.id === 'board-num')!
    expect(board.fg).toBe('text-on-accent')
    expect(board.bg).toBe('board-cell-bg')
    // Resolved colors are the actual token values, ready for a live swatch.
    expect(board.fgColor).toBe(defaultTokens()['text-on-accent'])
    expect(board.bgColor).toBe(defaultTokens()['board-cell-bg'])
    // status === 'aaa' implies both flags true; every result exposes both.
    for (const r of report.results) {
      expect(typeof r.aaPass).toBe('boolean')
      expect(typeof r.aaaPass).toBe('boolean')
      if (r.status === 'aaa') {
        expect(r.aaPass && r.aaaPass).toBe(true)
      }
      if (r.status === 'fail') {
        expect(r.aaPass).toBe(false)
      }
    }
  })

  it('measures every pair the kit draws, or Senpan’s own list does', () => {
    const { results } = auditTheme(defaultTokens())
    // Eight are two of the theme's own colors, which the own list has: text and muted text on
    // each surface and in a field.
    const own = results.filter((r) => !r.preview.startsWith('kit-'))
    expect(results).toHaveLength(own.length + TOKEN_PAIRS.length - 8)
    expect(new Set(results.map((r) => r.id)).size).toBe(results.length)
  })

  it('names a kit pair, the theme’s fields it comes from, and what is washed over it', () => {
    const { results } = auditTheme(defaultTokens())
    expect(
      results.find((r) => r.where === 'A quiet button’s hover in an error alert'),
    ).toMatchObject({
      label: 'A link or a quiet button on a panel',
      fg: 'accent',
      bg: 'panel-bg',
      washes: ['danger', 'accent'],
      preview: 'kit-error',
    })
  })

  it('holds an edge and an icon to 3:1, which has no stricter level', () => {
    const { results } = auditTheme(defaultTokens())
    const edges = results.filter((r) => r.mark)
    expect(edges.length).toBeGreaterThan(0)
    expect(edges.every((r) => r.aaTarget === 3 && r.aaaTarget === 3)).toBe(true)
  })

  it('reports a kit pair no shade of the theme’s colors can clear', () => {
    // Words on a danger button are the theme's own two colors, so nothing works them out.
    const { errors } = auditTheme({ ...defaultTokens(), 'text-on-fill': '#9a2018' })
    expect(errors.map((r) => r.where)).toContain('A danger button’s hover')
  })

  it('leaves the kit’s pairs out while a color is half typed, and still fails', () => {
    const report = auditTheme({ ...defaultTokens(), 'panel-bg': '#1a1c1' })
    expect(report.level).toBe('fail')
    expect(report.results.some((r) => r.preview.startsWith('kit-'))).toBe(false)
  })

  // The themes the repo keeps (scripts/themes), which every install is offered. The ones an
  // admin made are measured by the Themes page.
  it.each(THEMES.map(({ name, tokens }) => [name, tokens] as const))(
    'rates %s as AAA, the kit’s pairs with its own',
    (_name, tokens) => {
      expect(
        auditTheme(withDefaults(tokens))
          .results.filter((r) => r.status !== 'aaa')
          .map((r) => `${r.label} (${r.where}): ${r.ratio.toFixed(2)}`),
      ).toEqual([])
    },
  )
})
