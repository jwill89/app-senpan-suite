import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { Garapon } from '@/api/client'

// The tab reads through the API client; only its calls are faked (unwrap is the real one).
const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) })
const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))

import GaraponTab from '@/components/admin/GaraponTab.vue'
import { useGaraponsStore } from '@/stores/garapons'
import { useUiStore } from '@/stores/ui'
import { axeFindings } from '@/__tests__/axe'
import { choose, typeNumber } from '@/__tests__/kitControls'
import { garapon, garaponDraw, garaponPlayer } from '@/__tests__/garaponFixtures'
import { memoryRouter } from '@/__tests__/memoryRouter'
import { allByRole, byRole, hasRole, nameOf } from '@/__tests__/queries'

let garapons: Garapon[] = []

enableAutoUnmount(afterEach)

async function mountTab(): Promise<VueWrapper> {
  // The admin shell loads the list when the tab opens; the tab only shows it.
  await useGaraponsStore().loadGarapons()
  const wrapper = mount(GaraponTab, {
    global: {
      plugins: [memoryRouter('garapon')],
      stubs: {
        MarkdownEditor: { props: ['modelValue'], template: '<textarea :value="modelValue" />' },
        ImagePicker: { template: '<div />' },
      },
    },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

async function press(wrapper: VueWrapper, name: string): Promise<void> {
  await byRole(wrapper, 'button', { name }).trigger('click')
  await flushPromises()
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  Object.assign(navigator, { clipboard: { writeText: vi.fn(async () => undefined) } })
  garapons = [garapon(), garapon({ id: 2, title: 'Spring Garapon', status: 'closed' })]
  api.GET.mockImplementation((path: string) => {
    switch (path) {
      case '/garapons':
        // As the server lists them: without their prizes.
        return Promise.resolve(ok({ garapons: garapons.map((g) => ({ ...g, prizes: [] })) }))
      case '/garapons/{id}':
        return Promise.resolve(
          ok({
            garapon: garapons[0],
            players: [
              garaponPlayer(),
              garaponPlayer({ id: 32, playerName: 'Ser Aymeric', drawsUsed: 0 }),
            ],
            draws: [garaponDraw(), garaponDraw({ id: 52, prizeName: 'Golden Teapot' })],
          }),
        )
      case '/stamp-rallies':
        return Promise.resolve(ok({ stampRallies: [] }))
      default:
        return Promise.reject(new Error(`unexpected GET ${path}`))
    }
  })
})

describe('GaraponTab', () => {
  it('lists the current garapons and the closed ones, every action on the row', async () => {
    const wrapper = await mountTab()
    const current = byRole(wrapper, 'table', { name: 'Current garapons' })
    expect(current.text()).toContain('3 draws per link')
    expect(allByRole(current, 'button').map(nameOf).slice(-7)).toEqual([
      'Obon Garapon',
      'Drawing Links Obon Garapon',
      'Draw Log Obon Garapon',
      'Edit Obon Garapon',
      'Duplicate Obon Garapon',
      'Close Obon Garapon',
      'Delete Obon Garapon',
    ])
    const closed = byRole(wrapper, 'table', { name: 'Closed garapons' })
    expect(hasRole(closed, 'button', { name: 'Reopen Spring Garapon' })).toBe(true)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('shows a garapon’s prizes and what each stands a chance of', async () => {
    const wrapper = await mountTab()
    await press(wrapper, 'Obon Garapon')
    const prizes = byRole(wrapper, 'table', { name: 'Prizes' })
    expect(prizes.text()).toContain('Grand prize')
    expect(prizes.text()).toContain('25.0%')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('adds a drawing link from a row, and goes back to the list', async () => {
    const wrapper = await mountTab()
    await press(wrapper, 'Drawing Links Obon Garapon')
    expect(byRole(wrapper, 'table', { name: 'Drawing links' }).text()).toContain('1 of 3')
    // A link that has drawn is kept while the garapon runs, and the page says why.
    const kept = byRole(wrapper, 'button', { name: "Delete Tara Moon's drawing link" })
    expect(kept.attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('once the garapon is closed')
    expect(await axeFindings(wrapper.element)).toEqual([])

    api.POST.mockResolvedValueOnce(ok(garaponPlayer({ id: 33 }), 201))
    await byRole(wrapper, 'textbox', { name: 'Character Name' }).setValue('Mochi Teacup')
    await choose(byRole(wrapper, 'combobox', { name: 'World' }), 'Balmung')
    await typeNumber(byRole(wrapper, 'spinbutton', { name: 'Draws' }), '5')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    const [path, init] = api.POST.mock.calls[0] as [string, { body: Record<string, unknown> }]
    expect(path).toBe('/garapons/{id}/players')
    expect(init.body).toEqual({ playerName: 'Mochi Teacup', world: 'Balmung', maxDraws: 5 })

    await press(wrapper, 'Back')
    expect(hasRole(wrapper, 'heading', { name: 'Current garapons' })).toBe(true)
  })

  it('reads the log from the garapon’s page, and goes back to it', async () => {
    const wrapper = await mountTab()
    await press(wrapper, 'Obon Garapon')
    await press(wrapper, 'Draw Log (2)')
    expect(byRole(wrapper, 'table').text()).toContain('Golden Teapot')
    expect(await axeFindings(wrapper.element)).toEqual([])
    await press(wrapper, 'Back')
    expect(hasRole(wrapper, 'table', { name: 'Prizes' })).toBe(true)
  })

  it('edits a garapon from its row with its prizes, which the list leaves out', async () => {
    const wrapper = await mountTab()
    await press(wrapper, 'Edit Obon Garapon')
    expect(hasRole(wrapper, 'heading', { name: 'Edit Garapon' })).toBe(true)
    expect(useGaraponsStore().garaponForm?.prizes.map((p) => p.name)).toEqual([
      'Golden Teapot',
      'Tea Tin',
    ])
    await press(wrapper, 'Cancel')
    expect(hasRole(wrapper, 'heading', { name: 'Current garapons' })).toBe(true)
  })

  it('goes back to the list once the garapon on its page is deleted', async () => {
    const wrapper = await mountTab()
    vi.spyOn(useUiStore(), 'confirm').mockResolvedValue(true)
    api.DELETE.mockResolvedValueOnce(ok(undefined, 204))
    await press(wrapper, 'Obon Garapon')
    await press(wrapper, 'Delete')
    expect(hasRole(wrapper, 'heading', { name: 'Current garapons' })).toBe(true)
  })
})
