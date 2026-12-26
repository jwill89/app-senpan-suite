import { describe, it, expect, beforeEach } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import BingoBoard from '@/components/common/BingoBoard.vue'
import { axeFindings } from '@/__tests__/axe'
import { allByRole, allByText, byRole, nameOf } from '@/__tests__/queries'

// BingoBoard renders CornerFlourish (player mode), which reads the app store, so
// a Pinia instance must be active for those mounts.
beforeEach(() => setActivePinia(createPinia()))

/** A standard 5x5 board with the conventional FREE (0) center square. */
function sampleBoard(): number[][] {
  return [
    [1, 16, 31, 46, 61],
    [2, 17, 32, 47, 62],
    [3, 18, 0, 48, 63],
    [4, 19, 33, 49, 64],
    [5, 20, 34, 50, 65],
  ]
}

/** The column letters over the board, in order: each a lone letter. */
function columnLetters(wrapper: VueWrapper) {
  return allByText(wrapper, /^\s*[A-Z]\s*$/)
}

/** A preview board's squares, in order, by what each reads (a number or FREE). */
function previewSquares(wrapper: VueWrapper) {
  return allByText(wrapper, /^\s*(\d+|FREE)\s*$/)
}

/** A player board's square at row `ri`, column `ci`: the squares are its buttons, in order. */
function square(wrapper: VueWrapper, ri: number, ci: number) {
  const squares = allByRole(wrapper, 'button')
  expect(squares).toHaveLength(25)
  return squares[ri * 5 + ci]!
}

/**
 * The stamp drawn on a player square: a piece of the board with no role or name of its own,
 * and its color only a style, so it is found by its class inside the square.
 */
function stampMark(wrapper: VueWrapper, ri: number, ci: number) {
  return square(wrapper, ri, ci).get('.bingo-board__stamp-mark')
}

describe('BingoBoard', () => {
  it('renders the B-I-N-G-O header', () => {
    const wrapper = mount(BingoBoard, { props: { board: sampleBoard(), mode: 'preview' } })
    const letters = columnLetters(wrapper).map((s) => s.text())
    expect(letters).toEqual(['B', 'I', 'N', 'G', 'O'])
  })

  it('renders all 25 cells with FREE in the center', () => {
    const wrapper = mount(BingoBoard, { props: { board: sampleBoard(), mode: 'preview' } })
    const cells = previewSquares(wrapper)
    expect(cells).toHaveLength(25)
    expect(cells[12]!.text()).toBe('FREE')
    // The free square's look is a state class alone (a preview square has no role to carry one).
    expect(wrapper.get('.is-free').text()).toBe('FREE')
  })

  // A purely visual modifier on the board itself: no ARIA state stands for it.
  it('applies the bingo-board--preview modifier when preview is set', () => {
    const wrapper = mount(BingoBoard, { props: { board: sampleBoard(), preview: true } })
    expect(wrapper.classes()).toContain('bingo-board--preview')
  })

  it('emits cellClick with coordinates in player mode', async () => {
    const wrapper = mount(BingoBoard, {
      props: { board: sampleBoard(), mode: 'player', cellClass: () => ['bingo-board__cell'] },
    })
    const first = square(wrapper, 0, 0)
    expect(nameOf(first)).toBe('1')
    await first.trigger('click')
    expect(wrapper.emitted('cellClick')?.[0]).toEqual([0, 0, 1])
  })

  it('shows the stamp emoji on stamped cells', () => {
    const wrapper = mount(BingoBoard, {
      props: {
        board: sampleBoard(),
        mode: 'player',
        isStamped: (ri: number, ci: number) => ri === 0 && ci === 0,
        cellClass: (ri: number, ci: number) =>
          ri === 0 && ci === 0 ? ['bingo-board__cell', 'is-stamped'] : ['bingo-board__cell'],
        stampEmoji: '⭐',
        stampShape: 'star',
      },
    })
    const first = square(wrapper, 0, 0)
    expect(first.attributes('aria-pressed')).toBe('true')
    expect(square(wrapper, 0, 1).attributes('aria-pressed')).toBe('false')
    expect(nameOf(first)).toBe('1 ⭐')
  })

  it('renders a custom stamp image when the shape is custom', () => {
    const dataUrl = 'data:image/png;base64,AAAA'
    const wrapper = mount(BingoBoard, {
      props: {
        board: sampleBoard(),
        mode: 'player',
        isStamped: () => true,
        cellClass: () => ['bingo-board__cell', 'is-stamped'],
        stampShape: 'custom',
        customStampImage: dataUrl,
      },
    })
    const img = byRole(square(wrapper, 0, 0), 'img', { name: 'stamp' })
    expect(img.exists()).toBe(true)
    expect(img.attributes('src')).toBe(dataUrl)
  })

  it('routes the secondary stamp to non-pattern cells and keeps the primary on pattern cells', () => {
    const wrapper = mount(BingoBoard, {
      props: {
        board: sampleBoard(),
        mode: 'player',
        isStamped: () => true, // every cell stamped
        cellClass: () => ['bingo-board__cell', 'is-stamped'],
        stampEmoji: '⭐',
        stampShape: 'star',
        stampMarkStyle: { background: 'pink' },
        secondaryStampStyle: { background: 'blue' },
        // Only the top-left cell is part of a winning pattern.
        isWinningPatternCell: (ri: number, ci: number) => ri === 0 && ci === 0,
      },
    })
    // Pattern cell (0,0): primary stamp -> shows the emoji.
    expect(nameOf(square(wrapper, 0, 0))).toBe('1 ⭐')
    expect(stampMark(wrapper, 0, 0).attributes('style')).toContain('background: pink')
    // Non-pattern cell (0,1): secondary stamp -> plain circle, no emoji.
    expect(nameOf(square(wrapper, 0, 1))).toBe('16')
    expect(stampMark(wrapper, 0, 1).text()).toBe('')
    expect(stampMark(wrapper, 0, 1).attributes('style')).toContain('background: blue')
  })

  it('uses the primary stamp everywhere when no secondary style is provided', () => {
    const wrapper = mount(BingoBoard, {
      props: {
        board: sampleBoard(),
        mode: 'player',
        isStamped: () => true,
        cellClass: () => ['bingo-board__cell', 'is-stamped'],
        stampEmoji: '⭐',
        isWinningPatternCell: () => false, // would be "non-pattern" everywhere
      },
    })
    // Without secondaryStampStyle, every stamped cell keeps the primary emoji.
    expect(nameOf(square(wrapper, 0, 1))).toBe('16 ⭐')
  })

  it('has nothing axe flags as a preview', async () => {
    const wrapper = mount(BingoBoard, { props: { board: sampleBoard(), mode: 'preview' } })
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('has nothing axe flags as a player board with stamps', async () => {
    const wrapper = mount(BingoBoard, {
      props: {
        board: sampleBoard(),
        mode: 'player',
        isStamped: (ri: number) => ri === 0,
        cellClass: (ri: number) =>
          ri === 0 ? ['bingo-board__cell', 'is-stamped'] : ['bingo-board__cell'],
        stampEmoji: '⭐',
        stampShape: 'star',
      },
    })
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('has nothing axe flags with a custom stamp image', async () => {
    const wrapper = mount(BingoBoard, {
      props: {
        board: sampleBoard(),
        mode: 'player',
        isStamped: () => true,
        cellClass: () => ['bingo-board__cell', 'is-stamped'],
        stampShape: 'custom',
        customStampImage: 'data:image/png;base64,AAAA',
      },
    })
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it("says when a hinted square's pulse has ended, and nothing of its other animations", async () => {
    const wrapper = mount(BingoBoard, { props: { board: sampleBoard(), mode: 'player' } })
    await square(wrapper, 0, 0).trigger('animationend', { animationName: 'fade-in' })
    expect(wrapper.emitted('hintEnd')).toBeUndefined()
    await square(wrapper, 0, 0).trigger('animationend', { animationName: 'called-hint' })
    await square(wrapper, 0, 0).trigger('animationend', { animationName: 'called-hint-still' })
    expect(wrapper.emitted('hintEnd')).toHaveLength(2)
  })
})
