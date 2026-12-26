import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { choose } from '@/__tests__/kitControls'
import { emaPlaque, festivalEma } from '@/__tests__/emaFixtures'

// The page's reads; the festival's stream is not opened in jsdom.
const ep = vi.hoisted((): { board: unknown; lookup: unknown } => ({ board: null, lookup: null }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api: {
    GET: async (path: string) => {
      if (path === '/config') {
        return { data: { turnstileSiteKey: '' }, response: new Response(null) }
      }
      if (!ep.board) {
        return { error: { detail: 'Not found' }, response: new Response(null, { status: 404 }) }
      }
      return { data: ep.board, response: new Response(null) }
    },
    POST: async () => ({ data: ep.lookup, response: new Response(null) }),
  },
}))
const feedUrl = vi.hoisted(() => ({ get: null as null | (() => string | null) }))
vi.mock('@/composables/useTopicFeed', () => ({
  useTopicFeed: (url: () => string | null) => {
    feedUrl.get = url
  },
}))

import EmaBoardView from '@/views/EmaBoardView.vue'
import { saveFestivalVisit, savedFestivalVisit } from '@/lib/signups'
import { axeFindings } from '@/__tests__/axe'
import { controlLabeled } from '@/__tests__/labels'
import { byRole } from '@/__tests__/queries'

function router() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/ema-plaques', name: 'ema-plaques', component: { template: '<div />' } },
      { path: '/festival/:id', name: 'festival-dashboard', component: { template: '<div />' } },
    ],
  })
}

/** The page's place in the app: its bar is a banner only outside the main landmark. */
const main = document.createElement('main')
document.body.append(main)

async function mountPage() {
  const wrapper = mount(EmaBoardView, {
    props: { id: '1' },
    global: { plugins: [router()] },
    attachTo: main,
  })
  await flushPromises()
  return wrapper
}

describe('EmaBoardView', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
    ep.board = festivalEma()
    ep.lookup = festivalEma({
      plaques: [emaPlaque({ status: 'posted' })],
      hasPlaqueThisWindow: true,
    })
  })

  it("asks who's visiting, then shows their plaques and keeps them for the festival", async () => {
    const wrapper = await mountPage()
    expect(wrapper.get('h1').text()).toContain('Wishing Wall')
    expect(wrapper.get('a[href="/festival/obon#festival-ema"]').text()).toContain(
      'open the festival dashboard',
    )
    expect(wrapper.text()).toContain('Please enter your name at the top of the page')
    expect(feedUrl.get?.()).toBe('/api/v1/festivals/7/events')
    expect(await axeFindings(wrapper.element)).toEqual([])

    await controlLabeled(wrapper, 'Character Name').setValue('Aria')
    await choose(byRole(wrapper, 'combobox', { name: 'World' }), 'Gilgamesh')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.text()).toContain('Visiting as')
    expect(wrapper.text()).toContain('Posted to Discord')
    expect(savedFestivalVisit(7)).toMatchObject({ name: 'Aria', world: 'Gilgamesh' })
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('opens as the visitor the festival already knows', async () => {
    saveFestivalVisit({ mapId: 7, name: 'Aria', world: 'Gilgamesh' })
    const wrapper = await mountPage()
    expect(wrapper.text()).toContain('Aria @ Gilgamesh')
    expect(wrapper.text()).toContain('Posted to Discord')
  })

  it("says a board that isn't open isn't", async () => {
    ep.board = null
    const wrapper = await mountPage()
    expect(wrapper.text()).toContain("That plaque board isn't open.")
    expect(feedUrl.get?.()).toBeNull()
  })
})
