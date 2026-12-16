import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { publicGilLottery } from '@/__tests__/gilLotteryFixtures'

const push = vi.hoisted(() => vi.fn())
vi.mock('vue-router', () => ({ useRouter: () => ({ push }) }))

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
import { byRole, hasRole } from '@/__tests__/queries'

/**
 * A lottery's card, by its title in the card's name: a button today, a link once the list is
 * drawn with the component kit's link cards.
 */
function card(wrapper: VueWrapper, title: RegExp) {
  return byRole(wrapper, ['button', 'link'], { name: title })
}

describe('GilLotteriesView', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    push.mockReset()
  })

  it('shows a lottery’s image on its card, and opens the lottery', async () => {
    listed.lotteries = [
      publicGilLottery({ image: 'images/raffles/pot.png' }),
      publicGilLottery({ id: 6, title: 'Plain Pot' }),
    ]
    const wrapper = mount(GilLotteriesView)
    await flushPromises()
    const withImage = card(wrapper, /Lantern Lottery/)
    const plain = card(wrapper, /Plain Pot/)
    expect(byRole(withImage, 'img', { name: 'Lottery' }).attributes('src')).toBe(
      '/images/raffles/pot.png',
    )
    expect(plain.text()).toContain('Plain Pot')
    expect(hasRole(plain, 'img', { hidden: true })).toBe(false)
    expect(await axeFindings(wrapper.element)).toEqual([])

    await withImage.trigger('click')
    expect(push).toHaveBeenCalledWith({ name: 'gil-lottery', params: { id: '4' } })
  })
})
