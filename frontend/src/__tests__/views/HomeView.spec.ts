import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { PublicFestivalMapSummary } from '@/api/client'

// The home page's cards read the public lists; only the client's calls are faked.
const maps = vi.hoisted(() => ({ list: [] as unknown[], boards: [] as unknown[] }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api: {
    GET: async (path: string) => ({
      data:
        path === '/festival-maps/public'
          ? { maps: maps.list }
          : path === '/ema-boards/public'
            ? { boards: maps.boards }
            : { rallies: [], booths: [], lotteries: [], raffles: [] },
      response: new Response(null),
    }),
  },
}))

import HomeView from '@/views/HomeView.vue'
import { useAppStore } from '@/stores/app'
import { festivalEma } from '@/__tests__/emaFixtures'
import { axeFindings } from '@/__tests__/axe'
import { memoryRouter } from '@/__tests__/memoryRouter'
import { byRole, hasRole } from '@/__tests__/queries'

/** The routes the home page's rows lead to. */
const PLACES = [
  'admin-login',
  'card-requests',
  'festival-dashboard',
  'festival-maps',
  'raffles',
  'stamp-rallies',
  'gpose-booths',
  'gil-lotteries',
  'ema-plaques',
]

function festival(id: number, slug: string): PublicFestivalMapSummary {
  return {
    id,
    title: `Festival ${id}`,
    slug,
    publicPath: slug || String(id),
    description: '',
    times: [],
    mapImage: 'images/maps/plan.png',
    isActive: true,
    stallCount: 3,
  }
}

async function mountHome() {
  const wrapper = mount(HomeView, {
    global: { plugins: [memoryRouter(...PLACES)], stubs: { MarkdownText: true } },
  })
  useAppStore().settingsLoaded = true
  await flushPromises()
  return wrapper
}

/** Where a place's row leads. */
function leadsTo(wrapper: Awaited<ReturnType<typeof mountHome>>, place: string) {
  return byRole(wrapper, 'link', { name: place }).attributes('href')
}

describe('HomeView festival card', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    maps.boards = []
  })

  it('goes straight to the dashboard when only one festival is published', async () => {
    maps.list = [festival(6, 'obon-matsuri')]
    const wrapper = await mountHome()
    expect(leadsTo(wrapper, 'Festival Map')).toBe('/festival-dashboard/obon-matsuri')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('opens the list to choose from when there are more', async () => {
    maps.list = [festival(6, 'obon-matsuri'), festival(7, '')]
    const wrapper = await mountHome()
    expect(leadsTo(wrapper, 'Festival Map')).toBe('/festival-maps')
  })
})

describe('HomeView ema card', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    maps.list = []
  })

  it('offers the plaque boards while one is open', async () => {
    maps.boards = [festivalEma()]
    const wrapper = await mountHome()
    expect(leadsTo(wrapper, 'Ema Plaques')).toBe('/ema-plaques')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('offers no card when none is', async () => {
    maps.boards = []
    const wrapper = await mountHome()
    expect(hasRole(wrapper, 'link', { name: 'Ema Plaques' })).toBe(false)
  })
})
