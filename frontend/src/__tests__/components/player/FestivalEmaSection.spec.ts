import { describe, it, expect, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { FestivalDashboard, FestivalEma, PublicEmaPlaque } from '@/api/client'
import FestivalEmaSection from '@/components/player/FestivalEmaSection.vue'
import { useFestivalDashboardStore } from '@/stores/festivalDashboard'
import { axeFindings } from '@/__tests__/axe'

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
    title: 'Wishing Wall',
    templateImage: 'images/ema/template.png',
    instructions: '',
    discordLink: '',
    allowSelf: false,
    allowSite: true,
    allowArtist: false,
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
  const store = useFestivalDashboardStore()
  store.dashboard = {
    participantName: 'Aria',
    world: 'Gilgamesh',
    ema: board,
  } as unknown as FestivalDashboard
  return mount(FestivalEmaSection, {
    props: { ema: board, turnstileSiteKey: '' },
    attachTo: document.body,
  })
}

const warning = 'Your plaque was not approved by staff. Please design another one.'

describe('FestivalEmaSection', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it("says in a warning bar that today's plaque was turned down, rather than listing it", async () => {
    const wrapper = mountSection(ema({ plaques: [plaque({ status: 'rejected' })] }))
    expect(wrapper.find('.form-alert-warning').text()).toBe(warning)
    expect(wrapper.findAll('.festival-ema-mine')).toHaveLength(0)
    expect(wrapper.text()).not.toContain('Not approved')
    const design = wrapper.findAll('button').find((b) => b.text().includes('Open the Designer'))
    expect(design?.attributes('disabled')).toBeUndefined()
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('drops the bar once another plaque is hung today', async () => {
    const wrapper = mountSection(
      ema({
        hasPlaqueThisWindow: true,
        plaques: [plaque({ id: 2, status: 'posted' }), plaque({ status: 'rejected' })],
      }),
    )
    expect(wrapper.find('.form-alert-warning').exists()).toBe(false)
    expect(wrapper.find('.callout').text()).toContain("You've hung your plaque for Day 2")
    const listed = wrapper.findAll('.festival-ema-mine')
    expect(listed).toHaveLength(1)
    expect(listed[0]!.text()).toContain('Posted to Discord')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('says nothing of a plaque turned down on a day that is over', () => {
    const wrapper = mountSection(
      ema({ plaques: [plaque({ windowId: 1, windowLabel: 'Day 1', status: 'rejected' })] }),
    )
    expect(wrapper.find('.form-alert-warning').exists()).toBe(false)
    expect(wrapper.findAll('.festival-ema-mine')).toHaveLength(0)
  })
})
