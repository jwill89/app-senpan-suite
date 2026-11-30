import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { PublicFestivalMapSummary } from '@/api/client'

const push = vi.hoisted(() => vi.fn())
vi.mock('vue-router', () => ({ useRouter: () => ({ push }) }))

// The home page's cards read the public lists; only the client's calls are faked.
const maps = vi.hoisted(() => ({ list: [] as unknown[] }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api: {
    GET: async (path: string) => ({
      data:
        path === '/festival-maps/public'
          ? { maps: maps.list }
          : { rallies: [], booths: [], lotteries: [], raffles: [] },
      response: new Response(null),
    }),
  },
}))

import HomeView from '@/views/HomeView.vue'
import { useAppStore } from '@/stores/app'
import { axeFindings } from '@/__tests__/axe'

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
    global: { stubs: { MarkdownText: true, LoadingSpinner: true } },
  })
  useAppStore().settingsLoaded = true
  await flushPromises()
  return wrapper
}

function festivalButton(wrapper: Awaited<ReturnType<typeof mountHome>>) {
  return wrapper.findAll('button').find((b) => b.text() === 'View Festival Maps')!
}

describe('HomeView festival card', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    push.mockReset()
  })

  it('goes straight to the dashboard when only one festival is published', async () => {
    maps.list = [festival(6, 'obon-matsuri')]
    const wrapper = await mountHome()
    await festivalButton(wrapper).trigger('click')
    expect(push).toHaveBeenCalledWith({
      name: 'festival-dashboard',
      params: { id: 'obon-matsuri' },
    })
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('opens the list to choose from when there are more', async () => {
    maps.list = [festival(6, 'obon-matsuri'), festival(7, '')]
    const wrapper = await mountHome()
    await festivalButton(wrapper).trigger('click')
    expect(push).toHaveBeenCalledWith({ name: 'festival-maps' })
  })
})
