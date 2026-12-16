import { describe, it, expect, vi, afterEach } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import FestivalMapWidget from '@/components/common/ui/FestivalMapWidget.vue'
import { axeFindings } from '@/__tests__/axe'
import { allByRole, allByText, byRole, byText, hasRole, nameOf } from '@/__tests__/queries'
import type { PublicFestivalMap } from '@/api/client'

/**
 * The map widget is the one piece of this app that runs somewhere we do not
 * control: the same component renders on our own page and, with `embedded`, inside
 * an <iframe> on a Carrd. Both facts below are things a person would only notice
 * once it was already pasted onto somebody's live site.
 */

/** A minimal router, so <RouterLink> resolves real hrefs rather than being stubbed. */
function router() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'home', component: { template: '<div />' } },
      { path: '/raffles/:id', name: 'raffle-detail', component: { template: '<div />' } },
      {
        path: '/stamp-rallies/:id',
        name: 'stamp-rally-signup',
        component: { template: '<div />' },
      },
      { path: '/festival/:id', name: 'festival-dashboard', component: { template: '<div />' } },
    ],
  })
}

function festivalMap(): PublicFestivalMap {
  return {
    id: 1,
    title: 'Summer Night Festival',
    slug: 'summer',
    publicPath: 'summer',
    description: '',
    times: [],
    mapImage: '/images/plan.png',
    isActive: true,
    stampRallyId: 9,
    stampRallyTitle: 'Lantern Rally',
    stampRallySignup: true,
    stalls: [
      {
        id: 1,
        shape: 'rect',
        color: '#e0a480',
        textColor: '',
        selectionColor: '',
        placement: { x: 10, y: 10, width: 20, height: 15, rotation: 0 },
        occupants: [
          {
            id: 11,
            title: '',
            description: '',
            stallType: 'food',
            typeLabel: '',
            times: [],
            eventCarrd: '',
            isOpen: true,
            inStampRally: true,
            rallyId: 3,
            rallyTitle: 'Lantern Rally',
            stampImage: '/images/onigiri.png',
            gposeBooth: null,
            gilLottery: null,
            emaBoard: null,
            affiliate: {
              name: 'Lunaria',
              subtitle: '',
              owners: [],
              logo: '',
              discordLink: '',
              carrdLink: '',
            },
            raffle: { id: 7, title: 'Prize Draw', prizeImage: '' },
          },
        ],
      },
    ],
  }
}

/** The one pitch on the plan, by the end of the name every pitch reads. */
function pitch(wrapper: VueWrapper) {
  return byRole(wrapper, 'button', { name: /open details$/ })
}

/** The panel a tapped pitch opens. */
function stallPanel(wrapper: VueWrapper) {
  return byRole(wrapper, 'dialog', { name: 'Details for the selected stall' })
}

/**
 * One block of the stall panel (a raffle, a booth, a lottery, the ema board, the rally), by
 * what it says. A block has no role, name or heading of its own (its title is a <strong>), so
 * it is found by the panel's class and picked by its text rather than by its position.
 */
function panelBlock(wrapper: VueWrapper, text: string) {
  return wrapper.findAll('.festival-map-widget__stall-rally').find((b) => b.text().includes(text))
}

/**
 * The usage hint over the plan, found by what it says: the element around that line that is
 * hidden from assistive technology, since the hint is told about and never touched.
 */
function hint(wrapper: VueWrapper): Element | null {
  return byText(wrapper, /Drag to move around the map/).element.closest('[aria-hidden="true"]')
}

/**
 * Whether the hint has cleared. It fades by a class alone: it is hidden from assistive
 * technology throughout, so there is no ARIA state for a person's tools to read.
 */
function hintDismissed(wrapper: VueWrapper): boolean {
  return hint(wrapper)?.classList.contains('is-dismissed') ?? false
}

async function widget(embedded: boolean, map = festivalMap(), slots: Record<string, string> = {}) {
  const r = router()
  await r.push('/')
  await r.isReady()
  const wrapper = mount(FestivalMapWidget, {
    props: { map, embedded },
    slots,
    global: { plugins: [r] },
  })
  // Open the pitch, which is where the two in-app links live.
  await pitch(wrapper).trigger('pointerup')
  return wrapper
}

afterEach(() => vi.useRealTimers())

describe('festival map widget: embedded links', () => {
  /**
   * Embedded, our pages are reached from inside somebody else's frame. Following a
   * raffle link in place would load our site INTO their layout - the visitor loses
   * the page they were reading and lands on a version of ours squeezed into a box
   * the host sized for a map.
   */
  it('opens its in-app links in a new tab when embedded', async () => {
    const wrapper = await widget(true)
    const links = allByRole(stallPanel(wrapper), 'link')
    // The raffle, and the stamp card sign-up.
    expect(links.map(nameOf)).toEqual(['View the raffle', 'Get a stamp card'])

    for (const link of links) {
      expect(link.attributes('target')).toBe('_blank')
      // A real href, not a click handler: vue-router deliberately leaves a _blank
      // link to the browser, so the href is what actually navigates.
      expect(link.attributes('href')).toMatch(/^\/(raffles|stamp-rallies)\/\d+$/)
    }
  })

  /**
   * ...and on our own page it must NOT, or every stall panel would scatter tabs
   * behind someone browsing a festival.
   */
  it('navigates in place on our own page', async () => {
    const wrapper = await widget(false)
    const links = allByRole(stallPanel(wrapper), 'link')
    expect(links.map(nameOf)).toEqual(['View the raffle', 'Get a stamp card'])
    for (const link of links) {
      expect(link.attributes('target')).toBeUndefined()
    }
  })

  // Filling the frame is layout alone, a modifier on the widget itself with no ARIA state.
  it('fills its frame only when embedded', async () => {
    expect((await widget(true)).classes()).toContain('is-framed')
    expect((await widget(false)).classes()).not.toContain('is-framed')
  })
})

/**
 * The hint covers the whole plan, so unlike a corner note it CANNOT be left up: it
 * would be dimming the map a visitor is trying to read. Both ways out of it are
 * asserted here.
 */
describe('festival map widget: the usage hint', () => {
  it('clears itself after seven seconds when nobody touches the map', async () => {
    vi.useFakeTimers()
    const wrapper = mount(FestivalMapWidget, {
      props: { map: festivalMap() },
      global: { plugins: [router()] },
    })
    expect(hint(wrapper)).not.toBeNull()
    expect(hintDismissed(wrapper)).toBe(false)

    vi.advanceTimersByTime(6999)
    await wrapper.vm.$nextTick()
    expect(hintDismissed(wrapper)).toBe(false)

    vi.advanceTimersByTime(1)
    await wrapper.vm.$nextTick()
    expect(hintDismissed(wrapper)).toBe(true)
  })

  it.each(['pointerdown', 'wheel', 'keydown'])(
    'clears on the first %s, which is the visitor showing they have got it',
    async (event) => {
      const wrapper = mount(FestivalMapWidget, {
        props: { map: festivalMap() },
        global: { plugins: [router()] },
      })
      // On the map: the pitch drawn on the plan, which takes all three.
      expect(hintDismissed(wrapper)).toBe(false)
      await pitch(wrapper).trigger(event)
      expect(hintDismissed(wrapper)).toBe(true)
    },
  )

  /**
   * Driving the map from the toolbar is using the map. Zooming from the bar and
   * having the overlay stay put would read as the hint being stuck.
   */
  it('clears on a toolbar control too', async () => {
    const wrapper = mount(FestivalMapWidget, {
      props: { map: festivalMap() },
      global: { plugins: [router()] },
    })
    expect(hintDismissed(wrapper)).toBe(false)
    await byRole(wrapper, 'button', { name: 'Zoom in' }).trigger('pointerdown')
    expect(hintDismissed(wrapper)).toBe(true)
  })

  /** It is told about, never touched - so it must not be read out as a control. */
  it('is hidden from assistive technology', async () => {
    const wrapper = mount(FestivalMapWidget, {
      props: { map: festivalMap() },
      global: { plugins: [router()] },
    })
    // The line it shows sits inside something hidden from assistive technology.
    expect(hint(wrapper)).not.toBeNull()
  })
})

/**
 * The rally's artwork is explained in the stall panel, not on the plan: beside the
 * rally's name, under a line saying what it is for. On the stall itself it would be
 * a picture of food with nothing to say it was a stamp.
 */
describe('festival map widget: the stamp artwork', () => {
  it('shows the stamp artwork in the panel, where it is explained', async () => {
    const wrapper = await widget(false)
    // Two blocks sit in the panel - the raffle running here, and the rally. Pick
    // the rally's by what it says rather than by its position.
    const rally = panelBlock(wrapper, 'Lantern Rally')
    expect(rally).toBeDefined()
    expect(rally?.find('img').attributes('src')).toContain('onigiri')
  })
})

/**
 * An ema board has no page of its own: it hangs on the festival's dashboard, so the
 * stall it is pinned to links there, to the plaques, unless the page offers its own way.
 */
describe("festival map widget: the stall's ema board", () => {
  function withBoard(): PublicFestivalMap {
    const map = festivalMap()
    map.stalls[0]!.occupants[0]!.emaBoard = { id: 4, title: 'Wishing Wall' }
    return map
  }
  const emaBlock = (wrapper: VueWrapper) => panelBlock(wrapper, 'Wishing Wall')

  it("links to the festival's plaques, out of the frame when embedded", async () => {
    const wrapper = await widget(true, withBoard())
    const link = byRole(wrapper, 'link', { name: 'Hang a plaque' })
    expect(emaBlock(wrapper)?.element.contains(link.element)).toBe(true)
    expect(link.attributes('href')).toBe('/festival/summer#festival-ema')
    expect(link.attributes('target')).toBe('_blank')
  })

  it("gives way to the page's own action, and shows nothing without a board", async () => {
    const own = await widget(false, withBoard(), {
      'ema-action': '<button>Go to the plaques</button>',
    })
    const block = emaBlock(own)
    expect(block).toBeDefined()
    expect(hasRole(block!, 'link')).toBe(false)
    const action = byRole(own, 'button', { name: 'Go to the plaques' })
    expect(block!.element.contains(action.element)).toBe(true)
    expect(await axeFindings(own.element)).toEqual([])
    expect(allByText(await widget(false), /Wishing Wall/)).toHaveLength(0)
  })
})

describe('festival map widget: accessibility', () => {
  it('has nothing axe flags with the usage hint up', async () => {
    const wrapper = mount(FestivalMapWidget, {
      props: { map: festivalMap() },
      global: { plugins: [router()] },
    })
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('has nothing axe flags with a stall open, on our page or embedded', async () => {
    expect(await axeFindings((await widget(false)).element)).toEqual([])
    expect(await axeFindings((await widget(true)).element)).toEqual([])
  })
})
