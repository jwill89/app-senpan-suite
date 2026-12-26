import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DOMWrapper,
  enableAutoUnmount,
  flushPromises,
  mount,
  type VueWrapper,
} from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { Game } from '@/api/client'

const ok = (data: unknown) => ({ data, response: new Response(null) })
const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), PUT: vi.fn(), PATCH: vi.fn() }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))

import GameTab from '@/components/admin/GameTab.vue'
import { useGameStore } from '@/stores/game'
import { axeFindings } from '@/__tests__/axe'
import { memoryRouter } from '@/__tests__/memoryRouter'
import { allByRole, byRole, nameOf } from '@/__tests__/queries'

enableAutoUnmount(afterEach)

const page = () => new DOMWrapper(document.body)
const press = (key: string, on: Element = document.body) =>
  on.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
const draws = () => api.POST.mock.calls.filter(([path]) => path === '/game/draw')

const runningGame = (): Game => ({
  id: 4,
  createdAt: '2026-12-09T20:00:00Z',
  calledNumbers: [3],
  patterns: [],
  totalCalled: 1,
  yoeverEnabled: true,
  yoeverCount: 0,
  autoEnabled: false,
  autoInterval: 30,
  halftime: null,
  minigameAlerted: false,
  lastDraw: null,
})

async function mountTab(): Promise<VueWrapper> {
  const wrapper = mount(GameTab, {
    global: { plugins: [memoryRouter('admin-bingo-patterns')] },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

describe('GameTab, with a game running', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    Object.values(api).forEach((fn) => fn.mockReset())
    api.GET.mockResolvedValue(ok({ presets: [] }))
    api.POST.mockResolvedValue(ok({ drawn: 7, game: runningGame(), winners: [] }))
    useGameStore().currentGame = runningGame()
  })

  it('draws the next number on Space', async () => {
    await mountTab()
    press(' ')
    await flushPromises()
    expect(draws()).toHaveLength(1)
  })

  it('leaves Space and Enter to an open list, whose option they choose', async () => {
    await mountTab()
    const list = document.createElement('div')
    list.innerHTML = '<div role="listbox"><div role="option" tabindex="0">15s Delay</div></div>'
    document.body.append(list)
    const option = byRole(page(), 'option', { name: '15s Delay' }).element as HTMLElement
    option.focus()
    press(' ', option)
    press('Enter', option)
    await flushPromises()
    expect(draws()).toHaveLength(0)
    list.remove()
  })

  it('names every switch in its settings', async () => {
    const wrapper = await mountTab()
    await byRole(wrapper, 'button', { name: 'Game Settings' }).trigger('click')
    await flushPromises()
    expect(allByRole(wrapper, 'switch').map(nameOf)).toEqual([
      'Draw numbers automatically',
      'On for all players',
      'Show it to me',
      'Play its sound for me',
      'Winner sound',
    ])
    expect(await axeFindings(wrapper.element)).toEqual([])
  })
})
