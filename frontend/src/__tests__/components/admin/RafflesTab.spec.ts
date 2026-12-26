import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { Raffle, RaffleEntry } from '@/api/client'

// The tab reads through the API client; only its calls are faked (unwrap is the real one).
const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) })
const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))

import RafflesTab from '@/components/admin/RafflesTab.vue'
import { useRafflesStore } from '@/stores/raffles'
import { useUiStore } from '@/stores/ui'
import { axeFindings } from '@/__tests__/axe'
import { choose, typeNumber } from '@/__tests__/kitControls'
import { memoryRouter } from '@/__tests__/memoryRouter'
import { allByRole, byRole, hasRole, nameOf } from '@/__tests__/queries'
import { raffle, raffleEntry } from '@/__tests__/raffleFixtures'

let raffles: Raffle[] = []
let entries: RaffleEntry[] = []

enableAutoUnmount(afterEach)

async function mountTab(): Promise<VueWrapper> {
  // The admin shell loads the list when the tab opens; the tab only shows it.
  await useRafflesStore().loadRaffles()
  const wrapper = mount(RafflesTab, {
    global: {
      plugins: [memoryRouter('raffles', 'raffle-detail')],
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
  raffles = [
    raffle(),
    raffle({ id: 2, title: 'Spring Raffle', status: 'closed', winnerName: 'Ser @ Mateus' }),
  ]
  entries = [raffleEntry(), raffleEntry({ id: 22, characterName: 'Ser Aymeric' })]
  api.GET.mockImplementation((path: string) => {
    switch (path) {
      case '/raffles':
        return Promise.resolve(ok({ raffles }))
      case '/raffles/{id}':
        return Promise.resolve(ok({ raffle: raffles[0] }))
      case '/raffles/{id}/entries':
        return Promise.resolve(ok({ entries }))
      case '/festival-maps':
        return Promise.resolve(ok({ maps: [] }))
      default:
        return Promise.reject(new Error(`unexpected GET ${path}`))
    }
  })
})

describe('RafflesTab', () => {
  it('lists the current raffles and the closed ones, every action on the row', async () => {
    const wrapper = await mountTab()
    const current = byRole(wrapper, 'table', { name: 'Current raffles' })
    expect(current.text()).toContain('10,000 gil per entry')
    expect(allByRole(current, 'button').map(nameOf).slice(-6)).toEqual([
      'Tea Set Raffle',
      'Edit Tea Set Raffle',
      'Duplicate Tea Set Raffle',
      'Copy Link Tea Set Raffle',
      'Close Tea Set Raffle',
      'Delete Tea Set Raffle',
    ])
    const closed = byRole(wrapper, 'table', { name: 'Closed raffles' })
    expect(closed.text()).toContain('Ser @ Mateus')
    expect(hasRole(closed, 'button', { name: 'Reopen Spring Raffle' })).toBe(true)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('reopens a raffle from its row, without asking', async () => {
    const wrapper = await mountTab()
    api.POST.mockResolvedValueOnce(ok(raffle({ id: 2 })))
    await press(wrapper, 'Reopen Spring Raffle')
    expect(api.POST).toHaveBeenCalledWith('/raffles/{id}/reopen', { params: { path: { id: 2 } } })
  })

  it('deletes a raffle by name from its row, and keeps it when the answer is no', async () => {
    const wrapper = await mountTab()
    const confirm = vi.spyOn(useUiStore(), 'confirm').mockResolvedValue(false)
    await press(wrapper, 'Delete Tea Set Raffle')
    expect(confirm.mock.calls[0]?.[0]).toBe('Delete "Tea Set Raffle" and all its entries?')
    expect(api.DELETE).not.toHaveBeenCalled()
  })

  it('shows a raffle and adds a paid entry to it', async () => {
    const wrapper = await mountTab()
    await press(wrapper, 'Tea Set Raffle')
    expect(wrapper.text()).toContain('Entries (2)')
    expect(byRole(wrapper, 'table').text()).toContain('Tara Moon @ Balmung')
    expect(await axeFindings(wrapper.element)).toEqual([])

    api.POST.mockResolvedValueOnce(ok(raffleEntry({ id: 23 }), 201))
    await byRole(wrapper, 'textbox', { name: 'Character Name' }).setValue('Mochi Teacup')
    await choose(byRole(wrapper, 'combobox', { name: 'World' }), 'Balmung')
    await typeNumber(byRole(wrapper, 'spinbutton', { name: 'Entries' }), '2')
    // What was waived is asked only of an entry that paid.
    expect(hasRole(wrapper, 'spinbutton', { name: 'Amount Waived' })).toBe(false)
    await byRole(wrapper, 'switch', { name: 'Mark as paid' }).trigger('click')
    expect(hasRole(wrapper, 'spinbutton', { name: 'Amount Waived' })).toBe(true)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    const [path, init] = api.POST.mock.calls[0] as [string, { body: Record<string, unknown> }]
    expect(path).toBe('/raffles/{id}/entries')
    expect(init.body).toMatchObject({
      characterName: 'Mochi Teacup',
      world: 'Balmung',
      numEntries: 2,
      paid: true,
    })
  })

  it('goes back to the raffle from a form opened on its page', async () => {
    const wrapper = await mountTab()
    await press(wrapper, 'Tea Set Raffle')
    await press(wrapper, 'Edit')
    expect(hasRole(wrapper, 'heading', { name: 'Edit Raffle' })).toBe(true)
    await press(wrapper, 'Cancel')
    expect(hasRole(wrapper, 'heading', { name: 'Add Entry' })).toBe(true)
    await press(wrapper, 'Back')
    expect(hasRole(wrapper, 'heading', { name: 'Current raffles' })).toBe(true)
  })
})
