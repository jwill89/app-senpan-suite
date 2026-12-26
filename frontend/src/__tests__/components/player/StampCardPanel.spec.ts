import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api: { GET: vi.fn(), POST: vi.fn() },
}))

import StampCardPanel from '@/components/player/StampCardPanel.vue'
import StampCardCanvas, { type CanvasItem } from '@/components/common/ui/StampCardCanvas.vue'
import { useStampRalliesStore } from '@/stores/stampRallies'
import { axeFindings } from '@/__tests__/axe'
import { byRole, byText, closestRole } from '@/__tests__/queries'
import type { PublicPrize, PublicStamp, PublicStampCard } from '@/api/client'

const box = { x: 0, y: 0, width: 10, height: 10, rotation: 0 }

function stamp(id: number, over: Partial<PublicStamp> = {}): PublicStamp {
  return {
    id,
    affiliateName: `Stall ${id}`,
    occupantId: null,
    stampType: 'food',
    image: `images/stamp${id}.png`,
    placement: box,
    activeFrom: null,
    activeTo: null,
    available: true,
    expired: false,
    collected: false,
    collectedAt: null,
    ...over,
  }
}

function prize(id: number, name: string, over: Partial<PublicPrize> = {}): PublicPrize {
  return {
    id,
    name,
    image: '',
    placement: box,
    requiresAllStamps: false,
    revealed: true,
    ...over,
  }
}

/** A counts card complete on one food stamp of two, with a prize the count won and
 *  one that waits for every stamp. */
function countsCard(over: Partial<PublicStampCard> = {}): PublicStampCard {
  return {
    rally: {
      id: 1,
      title: 'Obon Rally',
      cardImage: '',
      notStampedImage: '',
      placeholderSize: 0,
      details: '',
      redeemInstructions: '',
      redeemImage: '',
      availableFrom: null,
      availableTo: null,
      isActive: true,
      completionMode: 'counts',
      requiredFood: 1,
      requiredGame: 0,
      festivalLink: '',
    },
    participantName: 'Tataru @ Balmung',
    completed: true,
    completedAt: '2026-08-01T12:00:00Z',
    stamps: [stamp(1, { collected: true }), stamp(2)],
    prizes: [prize(10, 'Fan'), prize(11, '', { requiresAllStamps: true, revealed: false })],
    prizesRevealed: true,
    ...over,
  }
}

function mountPanel(card: PublicStampCard) {
  useStampRalliesStore().publicCard = card
  return mount(StampCardPanel, {
    props: { token: 'tok' },
    global: {
      stubs: { MarkdownText: { props: ['source'], template: '<div>{{ source }}</div>' } },
    },
    attachTo: document.body,
  })
}

/**
 * The completion banner, by its opening line. It has no status role (StampCardPanel.vue
 * doesn't announce it), so it is found by what it says.
 */
function completionBanner(wrapper: VueWrapper) {
  return closestRole(wrapper, byText(wrapper, /Your card is complete!/), 'status')
}

/**
 * The prizes shown, in order. They are a run of <div>s with no list role, and a prize not
 * yet revealed has no name to find it by, so they are found by the panel's class.
 */
function shownPrizes(wrapper: VueWrapper): string[] {
  return wrapper.findAll('.stamp-prize').map((p) => p.text())
}

describe('StampCardPanel', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('lists the prizes the count won and asks for every stamp for the one that waits', async () => {
    const wrapper = mountPanel(countsCard())
    const banner = completionBanner(wrapper)
    expect(banner.text()).toContain('Your prizes are revealed below.')
    expect(banner.text()).toContain('Collect every stamp to reveal one more prize.')
    expect(shownPrizes(wrapper)).toEqual(['Fan'])
    // The stall left can still be stamped.
    expect(byRole(wrapper, 'textbox', { name: 'Stamp password' }).exists()).toBe(true)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('stops asking once a stamp the prize waits for can no longer be collected', () => {
    const wrapper = mountPanel(
      countsCard({
        stamps: [stamp(1, { collected: true }), stamp(2, { available: false, expired: true })],
      }),
    )
    expect(completionBanner(wrapper).text()).not.toContain('Collect every stamp')
  })

  it('shows every prize once the card holds every stamp', () => {
    const wrapper = mountPanel(
      countsCard({
        stamps: [stamp(1, { collected: true }), stamp(2, { collected: true })],
        prizes: [prize(10, 'Fan'), prize(11, 'Lantern', { requiresAllStamps: true })],
      }),
    )
    expect(completionBanner(wrapper).text()).not.toContain('Collect every stamp')
    expect(shownPrizes(wrapper)).toEqual(['Fan', 'Lantern'])
  })

  it("doesn't promise prizes below when every one still waits", () => {
    const wrapper = mountPanel(
      countsCard({ prizes: [prize(11, '', { requiresAllStamps: true, revealed: false })] }),
    )
    const banner = completionBanner(wrapper).text()
    expect(banner).not.toContain('revealed below')
    expect(banner).toContain('Collect every stamp to reveal one more prize.')
    expect(shownPrizes(wrapper)).toHaveLength(0)
  })

  it("draws the not-stamped overlay as one-size placeholders, at the rally's size", () => {
    const card = countsCard()
    card.rally.notStampedImage = 'images/not-stamped.png'
    card.rally.placeholderSize = 14
    const canvas = mountPanel(card).getComponent(StampCardCanvas)
    expect(canvas.props('placeholderSize')).toBe(14)
    expect(canvas.props('items').map((i: CanvasItem) => [i.key, i.image, i.placeholder])).toEqual([
      ['s1', 'images/stamp1.png', false],
      ['s2', 'images/not-stamped.png', true],
      ['p10', '', false],
      ['p11', 'images/not-stamped.png', true],
    ])
  })
})
