import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import {
  DOMWrapper,
  enableAutoUnmount,
  flushPromises,
  mount,
  type VueWrapper,
} from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { StampRally } from '@/api/client'

// The tab reads through the API client; only its calls are faked (unwrap is the real one).
const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) })
const api = vi.hoisted(() => ({
  GET: vi.fn(),
  POST: vi.fn(),
  PUT: vi.fn(),
  PATCH: vi.fn(),
  DELETE: vi.fn(),
}))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))

import StampRalliesTab from '@/components/admin/StampRalliesTab.vue'
import { useStampRalliesStore } from '@/stores/stampRallies'
import { useUiStore } from '@/stores/ui'
import { axeFindings } from '@/__tests__/axe'
import { choose } from '@/__tests__/kitControls'
import { memoryRouter } from '@/__tests__/memoryRouter'
import { allByRole, byRole, hasRole, nameOf } from '@/__tests__/queries'
import { rallyCard, rallyStamp, stampRally } from '@/__tests__/stampRallyFixtures'

let rallies: StampRally[] = []

enableAutoUnmount(afterEach)

async function mountTab(): Promise<VueWrapper> {
  // The admin shell loads the list when the tab opens; the tab only shows it.
  await useStampRalliesStore().loadRallies()
  const wrapper = mount(StampRalliesTab, {
    global: {
      plugins: [memoryRouter('stamp-rallies', 'stamp-rally-signup')],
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

async function press(wrapper: VueWrapper, name: string | RegExp): Promise<void> {
  await byRole(wrapper, 'button', { name }).trigger('click')
  await flushPromises()
}

beforeEach(() => {
  setActivePinia(createPinia())
  Object.values(api).forEach((fn) => fn.mockReset())
  Object.assign(navigator, { clipboard: { writeText: vi.fn(async () => undefined) } })
  rallies = [
    stampRally(),
    stampRally({ id: 2, title: 'Spring Rally', status: 'closed', completionMode: 'all' }),
  ]
  api.GET.mockImplementation((path: string) => {
    switch (path) {
      case '/stamp-rallies':
        // As the server lists them: without their stamps and prizes.
        return Promise.resolve(
          ok({ stampRallies: rallies.map((r) => ({ ...r, stamps: [], prizes: [] })) }),
        )
      case '/stamp-rallies/{id}':
        return Promise.resolve(
          ok({
            stampRally: rallies[0],
            cards: [
              rallyCard(),
              rallyCard({
                id: 13,
                participantName: 'Mochi Teacup',
                collectedCount: 0,
                completed: false,
              }),
            ],
          }),
        )
      case '/stamp-rallies/{id}/logs':
        return Promise.resolve(
          ok({
            logs: [
              // A card and a stamp both deleted since leave their entries with no id at all.
              ...['Lunaria', 'Senpan Tea House'].map((stallName) => ({
                cardId: null,
                stampId: null,
                participantName: 'Tara Moon',
                stallName,
                stampType: 'food',
                stampedAt: '2026-07-02T00:00:00Z',
              })),
            ],
          }),
        )
      case '/festival-maps':
        return Promise.resolve(ok({ maps: [] }))
      case '/affiliates':
        return Promise.resolve(ok({ affiliates: [] }))
      default:
        return Promise.reject(new Error(`unexpected GET ${path}`))
    }
  })
})

/** The whole page: the kit draws its dialogs at its end. */
const page = () => new DOMWrapper(document.body)

describe('StampRalliesTab', () => {
  it('lists the current rallies and the closed ones, every action on the row', async () => {
    const wrapper = await mountTab()
    const current = byRole(wrapper, 'table', { name: 'Current stamp rallies' })
    expect(current.text()).toContain('Complete at 1 food stamp and 1 game stamp')
    expect(allByRole(current, 'button').map(nameOf).slice(-9)).toEqual([
      'Lantern Rally',
      "2 of 2 open: pause or open Lantern Rally's stalls",
      'Cards Lantern Rally',
      'Stamp Log Lantern Rally',
      'Edit Lantern Rally',
      'Duplicate Lantern Rally',
      'Copy Link Lantern Rally',
      'Close Lantern Rally',
      'Delete Lantern Rally',
    ])
    const closed = byRole(wrapper, 'table', { name: 'Closed stamp rallies' })
    expect(closed.text()).toContain('Complete at every stamp')
    expect(hasRole(closed, 'button', { name: 'Reopen Spring Rally' })).toBe(true)
    expect(hasRole(closed, 'button', { name: /stalls/ })).toBe(false)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('pauses a stall from the list, without opening the rally', async () => {
    const wrapper = await mountTab()
    await press(wrapper, /open Lantern Rally's stalls/)
    const dialog = byRole(page(), 'dialog', { name: 'Stalls: Lantern Rally' })
    expect(await axeFindings(dialog.element)).toEqual([])

    const paused = rallyStamp({ id: 42, affiliateName: 'Lunaria', paused: true })
    api.PATCH.mockResolvedValueOnce(ok(paused))
    const stall = byRole(dialog, 'switch', { name: 'Lunaria is open' })
    expect(stall.attributes('aria-checked')).toBe('true')
    await stall.trigger('click')
    await flushPromises()
    expect(api.PATCH.mock.calls[0]?.[1]).toMatchObject({ body: { paused: true } })
    expect(stall.attributes('aria-checked')).toBe('false')

    await byRole(dialog, 'button', { name: 'Close' }).trigger('click')
    await flushPromises()
    expect(hasRole(page(), 'dialog')).toBe(false)
    expect(byRole(wrapper, 'table', { name: 'Current stamp rallies' }).text()).toContain(
      '1 of 2 open',
    )
  })

  it('closes the stalls again when they cannot be read, and says why', async () => {
    const wrapper = await mountTab()
    const notify = vi.spyOn(useUiStore(), 'notify')
    api.GET.mockResolvedValueOnce({
      error: { title: 'Not Found', detail: 'No such stamp rally.' },
      response: new Response(null, { status: 404 }),
    })
    await press(wrapper, /open Lantern Rally's stalls/)
    expect(hasRole(page(), 'dialog')).toBe(false)
    expect(notify).toHaveBeenCalledWith('No such stamp rally.', 'error')
  })

  it('shows a rally’s card, stalls and prizes', async () => {
    const wrapper = await mountTab()
    await press(wrapper, 'Lantern Rally')
    expect(byRole(wrapper, 'table', { name: 'Stalls' }).text()).toContain('Lunaria')
    expect(byRole(wrapper, 'table', { name: 'Prizes' }).text()).toContain('Paper Lantern')
    expect(hasRole(wrapper, 'switch', { name: 'Senpan Tea House is open' })).toBe(true)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('adds a card from a row, and goes back to the list', async () => {
    const wrapper = await mountTab()
    await press(wrapper, 'Cards Lantern Rally')
    // A card with stamps is kept while the rally runs, and the page says why.
    const kept = byRole(wrapper, 'button', { name: "Delete Tara Moon's card" })
    expect(kept.attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('A card with stamps can be deleted once the rally is closed.')
    const empty = byRole(wrapper, 'button', { name: "Delete Mochi Teacup's card" })
    expect(empty.attributes('disabled')).toBeUndefined()
    expect(await axeFindings(wrapper.element)).toEqual([])

    api.POST.mockResolvedValueOnce(ok(rallyCard({ id: 14 }), 201))
    await byRole(wrapper, 'textbox', { name: 'Character Name' }).setValue('Ser Aymeric')
    await choose(byRole(wrapper, 'combobox', { name: 'World' }), 'Balmung')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(api.POST.mock.calls[0]).toMatchObject([
      '/stamp-rallies/{id}/cards',
      { body: { participantName: 'Ser Aymeric', world: 'Balmung' } },
    ])

    await press(wrapper, 'Back')
    expect(hasRole(wrapper, 'heading', { name: 'Current stamp rallies' })).toBe(true)
  })

  it('reads the log from the rally’s page, each participant’s stamps together', async () => {
    const wrapper = await mountTab()
    await press(wrapper, 'Lantern Rally')
    await press(wrapper, 'Stamp Log')
    const log = byRole(wrapper, 'table')
    expect(log.text()).toContain('Lunaria')
    expect(log.text()).toContain('Senpan Tea House')
    expect(await axeFindings(wrapper.element)).toEqual([])
    await press(wrapper, 'Back')
    expect(hasRole(wrapper, 'table', { name: 'Prizes' })).toBe(true)
  })

  it('edits a rally from its row with its stamps, which the list leaves out', async () => {
    const wrapper = await mountTab()
    await press(wrapper, 'Edit Lantern Rally')
    expect(hasRole(wrapper, 'heading', { name: 'Edit Stamp Rally' })).toBe(true)
    expect(useStampRalliesStore().rallyForm?.stamps.map((s) => s.password)).toEqual(['moon', 'fox'])
    await press(wrapper, 'Cancel')
    expect(hasRole(wrapper, 'heading', { name: 'Current stamp rallies' })).toBe(true)
  })
})
