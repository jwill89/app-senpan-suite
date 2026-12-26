import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import {
  DOMWrapper,
  enableAutoUnmount,
  flushPromises,
  mount,
  type VueWrapper,
} from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { GilLottery, GilLotteryEntry } from '@/api/client'

// The tab reads through the API client; only its calls are faked (unwrap is the real one).
const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) })
const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))

import GilLotteriesTab from '@/components/admin/GilLotteriesTab.vue'
import { formatGil, useGilLotteriesStore } from '@/stores/gilLotteries'
import { useUiStore } from '@/stores/ui'
import { axeFindings } from '@/__tests__/axe'
import { gilEntry, gilLottery } from '@/__tests__/gilLotteryFixtures'
import { choose, typeNumber } from '@/__tests__/kitControls'
import { memoryRouter } from '@/__tests__/memoryRouter'
import { allByRole, byRole, hasRole, nameOf } from '@/__tests__/queries'

type Scope = VueWrapper | DOMWrapper<Element>

/** The whole page: the kit draws its dialogs at its end. */
const page = () => new DOMWrapper(document.body)

/** The table of the lotteries running now, or of the closed ones. */
function lotteryTable(wrapper: VueWrapper, which: 'Current' | 'Closed'): DOMWrapper<Element> {
  return byRole(wrapper, 'table', { name: `${which} lotteries` })
}

/** The names of the actions on one lottery's row, in the order they are drawn. */
function actionsOn(row: DOMWrapper<Element>): string[] {
  return allByRole(row, 'button').map(nameOf)
}

/** The part of the page a heading heads: the box the heading opens. */
function section(scope: Scope, heading: string | RegExp): DOMWrapper<Element> {
  return new DOMWrapper(byRole(scope, 'heading', { name: heading }).element.parentElement)
}

let lotteries: GilLottery[] = []
let detail: GilLottery = gilLottery()
let entries: GilLotteryEntry[] = []

function serve(): void {
  api.GET.mockImplementation((path: string) => {
    switch (path) {
      case '/gil-lotteries':
        return Promise.resolve(ok({ lotteries }))
      case '/gil-lotteries/{id}':
        return Promise.resolve(ok(detail))
      case '/gil-lotteries/{id}/entries':
        return Promise.resolve(ok({ entries }))
      case '/festival-maps':
        return Promise.resolve(ok({ maps: [] }))
      default:
        return Promise.reject(new Error(`unexpected GET ${path}`))
    }
  })
}

// Each test's tab leaves the page, so a label left behind can't name another's control.
enableAutoUnmount(afterEach)

async function mountTab(): Promise<VueWrapper> {
  // The admin shell loads the list when the tab opens; the tab only shows it.
  await useGilLotteriesStore().loadLotteries()
  const wrapper = mount(GilLotteriesTab, {
    global: {
      plugins: [memoryRouter('gil-lotteries', 'gil-lottery')],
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

async function openFirst(wrapper: VueWrapper): Promise<void> {
  await byRole(wrapper, 'button', { name: lotteries[0]!.title }).trigger('click')
  await flushPromises()
}

describe('GilLotteriesTab', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    lotteries = [
      gilLottery(),
      gilLottery({ id: 5, title: 'Spring Pot', status: 'closed', winnerName: 'Ser @ Mateus' }),
    ]
    detail = gilLottery()
    entries = [gilEntry(), gilEntry({ id: 9, characterName: 'Ser Aymeric', paymentState: 'paid' })]
    serve()
  })

  it('lists the current lotteries and the closed ones in tables of one shape', async () => {
    const wrapper = await mountTab()
    const current = lotteryTable(wrapper, 'Current')
    expect(current.text()).toContain('Lantern Lottery')
    expect(current.text()).toContain('Open')
    expect(current.text()).toContain(formatGil(150000))
    const closed = lotteryTable(wrapper, 'Closed')
    expect(closed.text()).toContain('Spring Pot')
    expect(closed.text()).toContain('Ser @ Mateus')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('offers every action on a row, without opening the lottery', async () => {
    const wrapper = await mountTab()
    expect(actionsOn(lotteryTable(wrapper, 'Current')).slice(-6)).toEqual([
      'Lantern Lottery',
      'Edit Lantern Lottery',
      'Duplicate Lantern Lottery',
      'Copy Link Lantern Lottery',
      'Close Lantern Lottery',
      'Delete Lantern Lottery',
    ])
    // A closed lottery is opened again before it is edited.
    expect(actionsOn(lotteryTable(wrapper, 'Closed')).slice(-5)).toEqual([
      'Spring Pot',
      'Duplicate Spring Pot',
      'Copy Link Spring Pot',
      'Reopen Spring Pot',
      'Delete Spring Pot',
    ])
  })

  it('closes a lottery from its row, once asked', async () => {
    const wrapper = await mountTab()
    const confirm = vi.spyOn(useUiStore(), 'confirm').mockResolvedValue(true)
    api.POST.mockResolvedValueOnce(ok(gilLottery({ status: 'closed' })))
    await byRole(wrapper, 'button', { name: 'Close Lantern Lottery' }).trigger('click')
    await flushPromises()
    expect(confirm.mock.calls[0]?.[0]).toContain('Close "Lantern Lottery"?')
    expect(api.POST).toHaveBeenCalledWith('/gil-lotteries/{id}/close', {
      params: { path: { id: 4 } },
    })
  })

  it('goes back to the list from a form opened there, and to the lottery from one opened on it', async () => {
    const wrapper = await mountTab()
    await byRole(wrapper, 'button', { name: 'Edit Lantern Lottery' }).trigger('click')
    await flushPromises()
    await byRole(wrapper, 'button', { name: 'Cancel' }).trigger('click')
    expect(hasRole(wrapper, 'heading', { name: 'Current lotteries' })).toBe(true)

    await openFirst(wrapper)
    await byRole(wrapper, 'button', { name: 'Edit' }).trigger('click')
    await flushPromises()
    await byRole(wrapper, 'button', { name: 'Cancel' }).trigger('click')
    expect(hasRole(wrapper, 'heading', { name: 'Add Entry' })).toBe(true)
  })

  it('shows a lottery’s image on its page', async () => {
    lotteries = [gilLottery({ image: 'images/raffles/pot.png' })]
    detail = gilLottery({ image: 'images/raffles/pot.png' })
    const wrapper = await mountTab()
    await openFirst(wrapper)
    expect(byRole(wrapper, 'img', { name: 'Lottery' }).attributes('src')).toBe(
      '/images/raffles/pot.png',
    )
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('shows a lottery’s pot, split and entries, and adds a paid entry', async () => {
    const wrapper = await mountTab()
    await openFirst(wrapper)
    expect(wrapper.text()).toContain(formatGil(150000))
    expect(wrapper.text()).toContain('Winner (60%)')
    expect(wrapper.text()).toContain(formatGil(90000))
    expect(wrapper.text()).toContain('Entries (2)')
    expect(byRole(wrapper, 'table').text()).toContain('Tara Moon @ Balmung')
    expect(await axeFindings(wrapper.element)).toEqual([])

    api.POST.mockResolvedValueOnce(ok(gilEntry({ id: 10 }), 201))
    const add = section(wrapper, 'Add Entry')
    await byRole(add, 'textbox', { name: 'Character Name' }).setValue('Y’shtola')
    await choose(byRole(add, 'combobox', { name: 'World' }), 'Balmung')
    await typeNumber(byRole(add, 'spinbutton', { name: 'Tickets' }), '2')
    expect(add.text()).toContain(formatGil(20000))
    await byRole(add, 'switch', { name: 'Mark as paid' }).trigger('click')
    await add.trigger('submit')
    await flushPromises()
    expect(api.POST).toHaveBeenCalledWith('/gil-lotteries/{id}/entries', {
      params: { path: { id: 4 } },
      body: { characterName: 'Y’shtola', world: 'Balmung', tickets: 2, gil: 0, paid: true },
    })
  })

  it('picks a winner privately, then confirms them', async () => {
    const wrapper = await mountTab()
    await openFirst(wrapper)
    api.POST.mockResolvedValueOnce(ok(gilEntry()))
    detail = gilLottery({ winnerEntryId: 8 })
    await byRole(wrapper, 'button', { name: 'Pick a Winner' }).trigger('click')
    await flushPromises()
    const panel = section(wrapper, /^Picked:/)
    expect(panel.text()).toContain('Picked: Tara Moon @ Balmung')
    expect(panel.text()).toContain('not shown publicly until you confirm them')
    // The picked entry's row says so.
    const picked = allByRole(byRole(wrapper, 'table'), 'row').filter((row) =>
      row.text().includes('Picked'),
    )
    expect(picked.map((row) => row.text())).toEqual([expect.stringContaining('Tara Moon')])
    expect(await axeFindings(wrapper.element)).toEqual([])

    api.POST.mockResolvedValueOnce(ok(gilLottery({ status: 'closed', winnerEntryId: 8 })))
    await byRole(panel, 'button', { name: 'Confirm Winner' }).trigger('click')
    await flushPromises()
    expect(api.POST).toHaveBeenLastCalledWith('/gil-lotteries/{id}/verify-winner', {
      params: { path: { id: 4 } },
      body: { winnerEntryId: 8 },
    })
  })

  it('records a part payment from the payment dialog', async () => {
    const wrapper = await mountTab()
    await openFirst(wrapper)
    // The part-paid entry's payment button says where its payment stands.
    await byRole(byRole(wrapper, 'table'), 'button', { name: 'Partial' }).trigger('click')
    const dialog = byRole(page(), 'dialog', { name: 'Tara Moon @ Balmung' })
    expect(dialog.text()).toContain('3 tickets')
    expect(dialog.text()).toContain(`Outstanding: ${formatGil(20000)} due`)
    expect(await axeFindings(dialog.element)).toEqual([])

    await typeNumber(byRole(dialog, 'spinbutton', { name: /tickets paid for in all/i }), '2')
    expect(dialog.text()).toContain(`This payment: ${formatGil(10000)} due`)
    api.POST.mockResolvedValueOnce(ok(gilEntry({ paidTickets: 2 })))
    await byRole(dialog, 'button', { name: 'Mark Paid' }).trigger('click')
    await flushPromises()
    expect(api.POST).toHaveBeenCalledWith('/gil-lotteries/{id}/entries/{entryId}/settle', {
      params: { path: { id: 4, entryId: 8 } },
      body: { paid: 2 },
    })
    expect(hasRole(page(), 'dialog', { hidden: true })).toBe(false)
  })

  it('keeps a closed lottery’s entries as they are', async () => {
    lotteries = [gilLottery({ status: 'closed', winnerEntryId: 8 })]
    detail = lotteries[0]!
    const wrapper = await mountTab()
    await openFirst(wrapper)
    // No adding an entry, and no recording a payment.
    expect(hasRole(wrapper, 'heading', { name: 'Add Entry', hidden: true })).toBe(false)
    expect(hasRole(wrapper, 'button', { name: 'Add Entry', hidden: true })).toBe(false)
    const rows = allByRole(byRole(wrapper, 'table'), 'row').slice(1)
    expect(rows).toHaveLength(2)
    expect(rows.flatMap((row) => allByRole(row, 'button', { hidden: true }))).toEqual([])
    expect(section(wrapper, /^Winner:/).text()).toContain('Winner: Tara Moon @ Balmung')
    expect(wrapper.text()).toContain('Reopen')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('opens the form to copy a closed lottery', async () => {
    const wrapper = await mountTab()
    await byRole(wrapper, 'button', { name: 'Duplicate Spring Pot' }).trigger('click')
    await flushPromises()
    expect((byRole(wrapper, 'textbox', { name: /^Title/ }).element as HTMLInputElement).value).toBe(
      'Spring Pot (Copy)',
    )
    expect(await axeFindings(wrapper.element)).toEqual([])
  })
})
