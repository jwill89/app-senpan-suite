import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { PublicGposeBooth } from '@/api/client'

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
import { memoryRouter } from '@/__tests__/memoryRouter'
import { byRole, closestRole, hasRole } from '@/__tests__/queries'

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

/** A card as a whole, by its title: the title is its link, and the picture and lines sit beside it. */
function card(wrapper: VueWrapper, title: string) {
  return closestRole(wrapper, byRole(wrapper, 'link', { name: title }), 'listitem')
}

describe('GposeBoothsView', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it("shows a booth's first example on its card, and opens the booth", async () => {
    listed.booths = [
      booth({ examples: ['images/gpose_examples/a.webp', 'images/gpose_examples/b.webp'] }),
      booth({ id: 4, title: 'Plain Gpose' }),
    ]
    const wrapper = mount(GposeBoothsView, {
      global: { plugins: [memoryRouter('home', 'gpose-booth')] },
    })
    await flushPromises()
    const first = card(wrapper, 'Lantern Gpose')
    const plain = card(wrapper, 'Plain Gpose')
    expect(first.get('img').attributes('src')).toBe('/images/gpose_examples/a.webp')
    expect(plain.text()).toContain('Plain Gpose')
    expect(hasRole(plain, 'img', { hidden: true })).toBe(false)
    expect(await axeFindings(wrapper.element)).toEqual([])

    expect(byRole(first, 'link', { name: 'Lantern Gpose' }).attributes('href')).toBe(
      '/gpose-booth/3',
    )
  })
})
