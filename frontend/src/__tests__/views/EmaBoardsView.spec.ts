import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { festivalEma } from '@/__tests__/emaFixtures'

const push = vi.hoisted(() => vi.fn())
vi.mock('vue-router', () => ({ useRouter: () => ({ push }) }))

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
import { byRole } from '@/__tests__/queries'

/**
 * A board's card, by its title in the card's name: a button today, a link once the list is
 * drawn with the component kit's link cards.
 */
function card(wrapper: VueWrapper, title: RegExp) {
  return byRole(wrapper, ['button', 'link'], { name: title })
}

describe('EmaBoardsView', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    push.mockReset()
  })

  it('lists the open boards with the day taking plaques, and opens one', async () => {
    listed.boards = [
      festivalEma(),
      festivalEma({ id: 2, title: 'Lantern Wall', currentWindowId: null, windows: [] }),
    ]
    const wrapper = mount(EmaBoardsView)
    await flushPromises()
    const today = card(wrapper, /Wishing Wall/)
    const over = card(wrapper, /Lantern Wall/)
    expect(today.text()).toContain('Taking plaques for Day 2')
    expect(today.text()).toContain('Obon')
    expect(byRole(today, 'img', { name: 'The plaque' }).attributes('src')).toBe(
      '/images/ema/template.png',
    )
    expect(over.text()).toContain('The plaque days are over')
    expect(await axeFindings(wrapper.element)).toEqual([])

    await today.trigger('click')
    expect(push).toHaveBeenCalledWith({ name: 'ema-board', params: { id: '1' } })
  })

  it('says so when no board is open', async () => {
    listed.boards = []
    const wrapper = mount(EmaBoardsView)
    await flushPromises()
    expect(wrapper.text()).toContain('No plaque boards are open right now.')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })
})
