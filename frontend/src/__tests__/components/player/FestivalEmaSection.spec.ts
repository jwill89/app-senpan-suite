import { describe, it, expect, beforeEach } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { FestivalEma, PublicEmaPlaque } from '@/api/client'
import FestivalEmaSection from '@/components/player/FestivalEmaSection.vue'
import { axeFindings } from '@/__tests__/axe'
import { allByRole, allByText, byRole, hasRole } from '@/__tests__/queries'

function plaque(over: Partial<PublicEmaPlaque> = {}): PublicEmaPlaque {
  return {
    id: 1,
    windowId: 2,
    windowLabel: 'Day 2',
    kind: 'site',
    status: 'pending',
    description: '',
    image: '',
    createdAt: '2026-11-29T18:00:00Z',
    ...over,
  }
}

/** A board whose second day is taking plaques now. */
function ema(over: Partial<FestivalEma> = {}): FestivalEma {
  return {
    id: 1,
    festivalMapId: 7,
    festivalName: 'Obon',
    festivalPath: 'obon',
    title: 'Wishing Wall',
    templateImage: 'images/ema/template.png',
    instructions: '',
    discordLink: '',
    allowSelf: false,
    allowSite: true,
    allowArtist: false,
    artistAway: false,
    artistName: 'Tara',
    windows: [
      {
        id: 1,
        label: 'Day 1',
        startAt: '2026-11-28T00:00:00Z',
        endAt: '2026-11-28T23:00:00Z',
        isOpen: false,
        artistLimit: 0,
        artistLeft: 0,
      },
      {
        id: 2,
        label: 'Day 2',
        startAt: '2026-11-29T00:00:00Z',
        endAt: '2026-11-29T23:00:00Z',
        isOpen: true,
        artistLimit: 0,
        artistLeft: 0,
      },
    ],
    currentWindowId: 2,
    hasPlaqueThisWindow: false,
    plaques: [],
    ...over,
  }
}

/** The section as Aria @ Gilgamesh sees it. */
function mountSection(board: FestivalEma) {
  return mount(FestivalEmaSection, {
    props: { ema: board, turnstileSiteKey: '', visitorName: 'Aria', visitorWorld: 'Gilgamesh' },
    attachTo: document.body,
  })
}

const warning = 'Your plaque was not approved by staff. Please design another one.'

/**
 * The bars that tell the visitor something, as their tools hear them: a status today, an
 * alert in the component kit, so either counts.
 */
const NOTICE = ['status', 'alert']

/** What each notice bar in the scope says. */
function notices(scope: Parameters<typeof allByRole>[0]): string[] {
  return allByRole(scope, NOTICE).map((b) => b.text())
}

/** The visitor's own plaques, listed. */
function myPlaques(wrapper: VueWrapper) {
  return allByRole(wrapper, 'listitem')
}

function designButton(wrapper: VueWrapper) {
  return byRole(wrapper, 'button', { name: 'Open the Designer' })
}

describe('FestivalEmaSection', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it("says in a warning bar that today's plaque was turned down, rather than listing it", async () => {
    const wrapper = mountSection(ema({ plaques: [plaque({ status: 'rejected' })] }))
    expect(notices(wrapper)).toEqual([warning])
    expect(myPlaques(wrapper)).toHaveLength(0)
    expect(wrapper.text()).not.toContain('Not approved')
    expect(designButton(wrapper).attributes('disabled')).toBeUndefined()
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('drops the bar once another plaque is hung today', async () => {
    const wrapper = mountSection(
      ema({
        hasPlaqueThisWindow: true,
        plaques: [plaque({ id: 2, status: 'posted' }), plaque({ status: 'rejected' })],
      }),
    )
    expect(notices(wrapper)).not.toContain(warning)
    expect(allByText(wrapper, warning)).toHaveLength(0)
    expect(allByText(wrapper, /You've hung your plaque for Day 2/)).toHaveLength(1)
    const listed = myPlaques(wrapper)
    expect(listed).toHaveLength(1)
    expect(listed[0]!.text()).toContain('Posted to Discord')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('says nothing of a plaque turned down on a day that is over', () => {
    const wrapper = mountSection(
      ema({ plaques: [plaque({ windowId: 1, windowLabel: 'Day 1', status: 'rejected' })] }),
    )
    expect(notices(wrapper)).not.toContain(warning)
    expect(allByText(wrapper, warning)).toHaveLength(0)
    expect(myPlaques(wrapper)).toHaveLength(0)
  })

  describe('with the artist away', () => {
    /**
     * The request option's own card: the section its heading names. The section carries no
     * name of its own, so it is not a region a role query could reach.
     */
    const askCard = (wrapper: ReturnType<typeof mountSection>) =>
      wrapper.findAll('section').find((s) => hasRole(s, 'heading', { name: 'Ask Tara' }))!

    const away =
      'Tara has stepped away for now and will be back to take requests later. Please check back in a little while!'

    it('says the artist will be back later, and takes no request meanwhile', async () => {
      const wrapper = mountSection(ema({ allowArtist: true, artistAway: true }))
      const card = askCard(wrapper)
      expect(notices(card)).toEqual([away])
      expect(
        byRole(card, 'textbox', { name: 'Your request for Tara' }).attributes('disabled'),
      ).toBeDefined()
      const send = byRole(card, 'button', { name: 'Send to Tara' })
      expect(send.attributes('disabled')).toBeDefined()
      // Designing on the site is the artist's business only when asked of them.
      expect(designButton(wrapper).attributes('disabled')).toBeUndefined()
      expect(await axeFindings(wrapper.element)).toEqual([])
    })

    it('says away rather than full when both hold', () => {
      const board = ema({ allowArtist: true, artistAway: true })
      board.windows[1]!.artistLimit = 3
      board.windows[1]!.artistLeft = 0
      const card = askCard(mountSection(board))
      // The away line alone: no bar saying the day's requests are full.
      expect(notices(card)).toEqual([away])
      expect(allByText(card, /are full/)).toHaveLength(0)
      expect(card.text()).toContain('stepped away')
    })

    it('takes requests again once the artist is back', () => {
      const card = askCard(mountSection(ema({ allowArtist: true, artistAway: false })))
      expect(hasRole(card, NOTICE)).toBe(false)
      expect(
        byRole(card, 'textbox', { name: 'Your request for Tara' }).attributes('disabled'),
      ).toBeUndefined()
    })
  })
})
