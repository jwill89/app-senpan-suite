import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { festivalEma } from '@/__tests__/emaFixtures'

// The page reads the public list; only the client's call is faked.
const listed = vi.hoisted(() => ({ boards: [] as unknown[] }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api: {
    GET: async () => ({ data: { boards: listed.boards }, response: new Response(null) }),
  },
}))

import EmaBoardsView from '@/views/EmaBoardsView.vue'
import { axeFindings } from '@/__tests__/axe'
import { memoryRouter } from '@/__tests__/memoryRouter'
import { byRole, closestRole } from '@/__tests__/queries'

/** A card as a whole, by its title: the title is its link, and the picture and lines sit beside it. */
function card(wrapper: VueWrapper, title: string) {
  return closestRole(wrapper, byRole(wrapper, 'link', { name: title }), 'listitem')
}

describe('EmaBoardsView', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('lists the open boards with the day taking plaques, and opens one', async () => {
    listed.boards = [
      festivalEma(),
      festivalEma({ id: 2, title: 'Lantern Wall', currentWindowId: null, windows: [] }),
    ]
    const wrapper = mount(EmaBoardsView, {
      global: { plugins: [memoryRouter('home', 'ema-board')] },
    })
    await flushPromises()
    const today = card(wrapper, 'Wishing Wall')
    const over = card(wrapper, 'Lantern Wall')
    expect(today.text()).toContain('Taking plaques for Day 2')
    expect(today.text()).toContain('Obon')
    expect(today.get('img').attributes('src')).toBe('/images/ema/template.png')
    expect(over.text()).toContain('The plaque days are over')
    expect(await axeFindings(wrapper.element)).toEqual([])

    expect(byRole(today, 'link', { name: 'Wishing Wall' }).attributes('href')).toBe('/ema-board/1')
  })

  it('says so when no board is open', async () => {
    listed.boards = []
    const wrapper = mount(EmaBoardsView, {
      global: { plugins: [memoryRouter('home', 'ema-board')] },
    })
    await flushPromises()
    expect(wrapper.text()).toContain('No plaque boards are open right now.')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })
})
