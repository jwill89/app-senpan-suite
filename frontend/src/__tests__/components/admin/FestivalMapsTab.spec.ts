import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import {
  enableAutoUnmount,
  flushPromises,
  mount,
  type DOMWrapper,
  type VueWrapper,
} from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { FestivalMap } from '@/api/client'

// The store calls the API client; only its calls are faked (unwrap is the real one).
const ok = (data: unknown) => ({ data, response: new Response(null, { status: 200 }) })
const api = vi.hoisted(() => ({
  GET: vi.fn(),
  POST: vi.fn(),
  PATCH: vi.fn(),
  DELETE: vi.fn(),
}))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))

import FestivalMapsTab from '@/components/admin/FestivalMapsTab.vue'
import { useFestivalMapsStore } from '@/stores/festivalMaps'
import { useUiStore } from '@/stores/ui'
import { axeFindings } from '@/__tests__/axe'
import { festivalMap } from '@/__tests__/festivalMapFixtures'
import { soon } from '../../../../../shared/test/web/wait.js'
import { memoryRouter } from '@/__tests__/memoryRouter'
import { allByRole, byRole, hasRole, nameOf } from '@/__tests__/queries'

let maps: FestivalMap[] = []

enableAutoUnmount(afterEach)

async function mountTab(): Promise<VueWrapper> {
  // The admin shell loads the maps when the tab opens; the tab only shows them.
  await useFestivalMapsStore().loadMaps()
  const wrapper = mount(FestivalMapsTab, {
    attachTo: document.body,
    global: {
      plugins: [memoryRouter('festival-maps', 'festival-dashboard')],
      stubs: {
        FestivalMapFormTab: { template: '<div>the form</div>' },
        FestivalMapCanvas: { props: ['stalls'], template: '<div>{{ stalls.length }} drawn</div>' },
      },
    },
  })
  await flushPromises()
  return wrapper
}

async function press(wrapper: VueWrapper, name: string): Promise<void> {
  await byRole(wrapper, 'button', { name }).trigger('click')
  await flushPromises()
}

function table(wrapper: VueWrapper, name: string): DOMWrapper<Element> {
  return byRole(wrapper, 'table', { name })
}

/** A table's rows of data, its heading row left out, as text. */
function rows(wrapper: VueWrapper, name: string): string[] {
  return allByRole(table(wrapper, name), 'row')
    .filter((row) => hasRole(row, 'cell'))
    .map((row) => row.text())
}

beforeEach(() => {
  setActivePinia(createPinia())
  Object.values(api).forEach((fn) => fn.mockReset())
  vi.spyOn(useUiStore(), 'confirm').mockResolvedValue(true)
  maps = [
    festivalMap({
      times: [
        { label: 'Day 2', start: '2026-08-02T18:00:00Z', end: null },
        { label: 'Day 1', start: '2026-08-01T18:00:00Z', end: null },
      ],
    }),
    festivalMap({ id: 8, title: 'Tanabata', status: 'in_progress', times: [], publicPath: '8' }),
    festivalMap({ id: 9, title: 'Hanami', status: 'closed', publicPath: '9' }),
  ]
  api.PATCH.mockResolvedValue(ok({}))
  api.GET.mockImplementation(async (path: string, init?: { params: { path: { id: number } } }) => {
    switch (path) {
      case '/festival-maps':
        // A list row carries no stalls, only how many there are.
        return ok({ maps: maps.map((m) => ({ ...m, stalls: [] })) })
      case '/festival-maps/{id}':
        return ok(maps.find((m) => m.id === init?.params.path.id))
      default:
        return ok({ affiliates: [] })
    }
  })
})

describe('the list of festival maps', () => {
  it('shows where each stands, how many stalls it has and the days it spans', async () => {
    const wrapper = await mountTab()
    const [obon, tanabata] = rows(wrapper, 'Current maps')
    expect(obon).toContain('Published')
    expect(obon).toMatch(/Aug 1, 2026 - Aug 2, 2026/)
    expect(tanabata).toContain('In progress')
    expect(tanabata).toContain('None yet')
    expect(rows(wrapper, 'Closed maps')[0]).toContain('Hanami')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it("does everything everyday from a map's row", async () => {
    const wrapper = await mountTab()
    const actions = (name: string, map: string) =>
      allByRole(table(wrapper, name), 'button')
        .map((b) => nameOf(b))
        .filter((label) => label.endsWith(` ${map}`))
    expect(actions('Current maps', 'Tanabata')).toEqual([
      'Publish Tanabata',
      'Edit Tanabata',
      'Duplicate Tanabata',
      'Copy Link Tanabata',
      'Close Tanabata',
      'Delete Tanabata',
    ])
    expect(actions('Closed maps', 'Hanami')).toEqual([
      'Duplicate Hanami',
      'Copy Link Hanami',
      'Reopen Hanami',
      'Delete Hanami',
    ])

    await press(wrapper, 'Publish Tanabata')
    expect(api.PATCH).toHaveBeenLastCalledWith('/festival-maps/{id}', {
      params: { path: { id: 8 } },
      body: { status: 'published' },
    })
    expect(hasRole(wrapper, 'button', { name: 'Unpublish Tanabata' })).toBe(true)

    await press(wrapper, 'Close Tanabata')
    expect(rows(wrapper, 'Closed maps')).toHaveLength(2)
  })

  it('copies a closed map into a new one, its stalls read first', async () => {
    const wrapper = await mountTab()
    await press(wrapper, 'Duplicate Hanami')
    const form = useFestivalMapsStore().mapForm!
    expect(form).toMatchObject({ id: 0, title: 'Hanami (Copy)' })
    expect(form.stalls).toHaveLength(1)
    expect(wrapper.text()).toContain('the form')
  })
})

describe("a festival map's page", () => {
  it('draws the plan and lists who stands on it', async () => {
    const wrapper = await mountTab()
    await press(wrapper, 'Obon Matsuri 2026')
    expect(wrapper.text()).toContain('1 drawn')
    // The Markdown reader loads on first use.
    await soon(() => expect(wrapper.text()).toContain('Come along.'))
    expect(rows(wrapper, 'Stalls')[0]).toContain('Flora Teahouse')
    expect(rows(wrapper, 'Stalls')[0]).toContain('Food')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('shows its links while it is published, and not before', async () => {
    const wrapper = await mountTab()
    await press(wrapper, 'Obon Matsuri 2026')
    const link = byRole(wrapper, 'textbox', { name: 'Map Link' }).element as HTMLInputElement
    expect(link.value).toMatch(/\/festival-maps\/obon-2026$/)
    const code = byRole(wrapper, 'textbox', { name: 'Embed Code' }).element as HTMLInputElement
    expect(code.value).toContain('<iframe')
    expect(byRole(wrapper, 'link', { name: 'Preview' }).attributes('href')).toMatch(
      /\/embed\/festival-maps\/obon-2026$/,
    )

    await press(wrapper, 'Unpublish')
    expect(hasRole(wrapper, 'textbox', { name: 'Map Link' })).toBe(false)
  })

  it('goes back to the list once its map is deleted', async () => {
    const wrapper = await mountTab()
    await press(wrapper, 'Obon Matsuri 2026')
    api.DELETE.mockResolvedValueOnce(ok(undefined))
    await press(wrapper, 'Delete')
    expect(rows(wrapper, 'Current maps')).toHaveLength(1)
  })
})
