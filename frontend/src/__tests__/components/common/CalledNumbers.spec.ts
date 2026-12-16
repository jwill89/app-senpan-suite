import { describe, it, expect } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import CalledNumbers from '@/components/common/CalledNumbers.vue'
import { axeFindings } from '@/__tests__/axe'
import { allByText } from '@/__tests__/queries'

const noneCalled = () => false

/** The column headings, in order: each a lone letter. */
function columnHeadings(w: VueWrapper) {
  return allByText(w, /^\s*[A-Z]\s*$/)
}

/** Every number on the grid, in order, by the number it reads. */
function numberCells(w: VueWrapper) {
  return allByText(w, /^\s*\d+\s*$/)
}

describe('CalledNumbers', () => {
  it('renders five columns headed B-I-N-G-O', () => {
    const w = mount(CalledNumbers, { props: { count: 0, isCalled: noneCalled } })
    expect(columnHeadings(w).map((h) => h.text())).toEqual(['B', 'I', 'N', 'G', 'O'])
  })

  // A dimmed column is drawn so and nothing else: no role reaches a column and no ARIA state
  // says it is out of play, so these two read the board's own classes.
  it('dims only the columns marked inactive by activeColumns', () => {
    const w = mount(CalledNumbers, {
      props: { count: 0, isCalled: noneCalled, activeColumns: [true, false, false, false, true] },
    })
    const dimmed = w
      .findAll('.called-numbers__col')
      .map((c) => c.classes().includes('called-numbers__col--unused'))
    expect(dimmed).toEqual([false, true, true, true, false])
  })

  it('dims nothing when activeColumns is omitted', () => {
    const w = mount(CalledNumbers, { props: { count: 0, isCalled: noneCalled } })
    expect(w.findAll('.called-numbers__col.called-numbers__col--unused')).toHaveLength(0)
  })

  it('highlights a called number', () => {
    const w = mount(CalledNumbers, { props: { count: 1, isCalled: (n: number) => n === 5 } })
    const cells = numberCells(w)
    expect(cells).toHaveLength(75)
    // Being called is drawn, not said (no ARIA state on the cell), so the state class is read.
    const called = cells.filter((c) => c.classes().includes('is-called'))
    expect(called).toHaveLength(1)
    expect(called[0]!.text()).toBe('5')
  })

  it('has nothing axe flags', async () => {
    const w = mount(CalledNumbers, {
      props: {
        count: 1,
        isCalled: (n: number) => n === 5,
        activeColumns: [true, false, false, false, true],
      },
    })
    expect(await axeFindings(w.element)).toEqual([])
  })
})
