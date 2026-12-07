import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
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
    const [first, plain] = wrapper.findAll('.media-card')
    expect(first!.get('img.media-card-image').attributes('src')).toBe(
      '/images/gpose_examples/a.webp',
    )
    expect(plain!.text()).toContain('Plain Gpose')
    expect(plain!.find('img').exists()).toBe(false)
    expect(await axeFindings(wrapper.element)).toEqual([])

    await first!.trigger('click')
    expect(push).toHaveBeenCalledWith({ name: 'gpose-booth', params: { id: '3' } })
  })
})
