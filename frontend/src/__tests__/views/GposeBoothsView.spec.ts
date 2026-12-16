import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { PublicGposeBooth } from '@/api/client'

const push = vi.hoisted(() => vi.fn())
vi.mock('vue-router', () => ({ useRouter: () => ({ push }) }))

// The page reads the public list; only the client's call is faked.
const listed = vi.hoisted(() => ({ booths: [] as unknown[] }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api: {
    GET: async () => ({ data: { booths: listed.booths }, response: new Response(null) }),
  },
}))

import GposeBoothsView from '@/views/GposeBoothsView.vue'
import { axeFindings } from '@/__tests__/axe'
import { byRole, hasRole } from '@/__tests__/queries'

function booth(over: Partial<PublicGposeBooth> = {}): PublicGposeBooth {
  return {
    id: 3,
    availableFrom: null,
    availableTo: null,
    takingSignups: true,
    title: 'Lantern Gpose',
    description: '',
    mode: 'basic',
    gposerName: 'Yao Shi',
    gposerAway: false,
    turnDetails: '',
    perPerson: 1,
    maxSignups: 5,
    maxWaitlist: 0,
    placesLeft: 3,
    waitlistLeft: 0,
    types: [{ typeId: 1, name: 'Solo', price: 10000, minutes: 0, starts: [] }],
    windows: [],
    festivalName: '',
    festivalPath: '',
    stallName: '',
    examples: [],
    ...over,
  }
}

/**
 * A booth's card, by its title in the card's name: a button today, a link once the list is
 * drawn with the component kit's link cards.
 */
function card(wrapper: VueWrapper, title: RegExp) {
  return byRole(wrapper, ['button', 'link'], { name: title })
}

describe('GposeBoothsView', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    push.mockReset()
  })

  it("shows a booth's first example on its card, and opens the booth", async () => {
    listed.booths = [
      booth({ examples: ['images/gpose_examples/a.webp', 'images/gpose_examples/b.webp'] }),
      booth({ id: 4, title: 'Plain Gpose' }),
    ]
    const wrapper = mount(GposeBoothsView)
    await flushPromises()
    const first = card(wrapper, /Lantern Gpose/)
    const plain = card(wrapper, /Plain Gpose/)
    expect(byRole(first, 'img', { name: 'Example gpose' }).attributes('src')).toBe(
      '/images/gpose_examples/a.webp',
    )
    expect(plain.text()).toContain('Plain Gpose')
    expect(hasRole(plain, 'img', { hidden: true })).toBe(false)
    expect(await axeFindings(wrapper.element)).toEqual([])

    await first.trigger('click')
    expect(push).toHaveBeenCalledWith({ name: 'gpose-booth', params: { id: '3' } })
  })
})
