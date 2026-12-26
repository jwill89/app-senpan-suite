import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { publicGilLottery } from '@/__tests__/gilLotteryFixtures'

// The page reads the public list; only the client's call is faked.
const listed = vi.hoisted(() => ({ lotteries: [] as unknown[] }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api: {
    GET: async () => ({ data: { lotteries: listed.lotteries }, response: new Response(null) }),
  },
}))

import GilLotteriesView from '@/views/GilLotteriesView.vue'
import { axeFindings } from '@/__tests__/axe'
import { memoryRouter } from '@/__tests__/memoryRouter'
import { byRole, closestRole, hasRole } from '@/__tests__/queries'

/** A card as a whole, by its title: the title is its link, and the picture and lines sit beside it. */
function card(wrapper: VueWrapper, title: string) {
  return closestRole(wrapper, byRole(wrapper, 'link', { name: title }), 'listitem')
}

describe('GilLotteriesView', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('shows a lottery’s image on its card, and opens the lottery', async () => {
    listed.lotteries = [
      publicGilLottery({ image: 'images/raffles/pot.png' }),
      publicGilLottery({ id: 6, title: 'Plain Pot' }),
    ]
    const wrapper = mount(GilLotteriesView, {
      global: { plugins: [memoryRouter('home', 'gil-lottery')] },
    })
    await flushPromises()
    const withImage = card(wrapper, 'Lantern Lottery')
    const plain = card(wrapper, 'Plain Pot')
    expect(withImage.get('img').attributes('src')).toBe('/images/raffles/pot.png')
    expect(plain.text()).toContain('Plain Pot')
    expect(hasRole(plain, 'img', { hidden: true })).toBe(false)
    expect(await axeFindings(wrapper.element)).toEqual([])

    expect(byRole(withImage, 'link', { name: 'Lantern Lottery' }).attributes('href')).toBe(
      '/gil-lottery/4',
    )
  })
})
