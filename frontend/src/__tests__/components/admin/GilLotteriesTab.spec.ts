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
import { axeFindings } from '@/__tests__/axe'
import { gilEntry, gilLottery } from '@/__tests__/gilLotteryFixtures'
import { allByRole, byRole, byText, closestRole, hasRole, type Role } from '@/__tests__/queries'

type Scope = VueWrapper | DOMWrapper<Element>

/**
 * What sits under one heading and before the next named one, with `role`: a part of the
 * page as a screen reader reads on from a heading.
 */
function between(scope: Scope, from: string, to: string, role: Role): DOMWrapper<Element>[] {
  const start = byRole(scope, 'heading', { name: from }).element
  const end = byRole(scope, 'heading', { name: to }).element
  return allByRole(scope, role).filter(
    ({ element }) =>
      (start.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 &&
      (end.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_PRECEDING) !== 0,
  )
}

/**
 * The current lotteries' cards: a button each today, a link once the list is drawn with
 * the component kit's link cards.
 */
function currentCards(wrapper: VueWrapper): DOMWrapper<Element>[] {
  return between(wrapper, 'Current Lotteries', 'Closed Lotteries', ['button', 'link'])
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
  await currentCards(wrapper)[0]!.trigger('click')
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

  it('lists the current lotteries as cards and the closed ones in a table', async () => {
    const wrapper = await mountTab()
    const card = currentCards(wrapper)[0]!
    expect(card.text()).toContain('Lantern Lottery')
    expect(card.text()).toContain(`Pot: ${formatGil(150000)}`)
    const closed = byRole(wrapper, 'table')
    expect(closed.text()).toContain('Spring Pot')
    expect(closed.text()).toContain('Ser @ Mateus')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('shows a lottery’s image on its card, and no picture without one', async () => {
    lotteries = [
      gilLottery({ image: 'images/raffles/pot.png' }),
      gilLottery({ id: 6, title: 'Plain Pot' }),
    ]
    const wrapper = await mountTab()
    const [withImage, without] = currentCards(wrapper)
    expect(byRole(withImage!, 'img', { name: 'Lottery' }).attributes('src')).toBe(
      '/images/raffles/pot.png',
    )
    expect(without!.text()).toContain('Plain Pot')
    expect(hasRole(without!, 'img', { hidden: true })).toBe(false)
    expect(await axeFindings(wrapper.element)).toEqual([])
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
    // The list the pot's line is in.
    const pot = closestRole(wrapper, byText(wrapper, 'Pot'), 'list')
    expect(pot.text()).toContain(formatGil(150000))
    expect(pot.text()).toContain('Winner (60%)')
    expect(pot.text()).toContain(formatGil(90000))
    expect(wrapper.text()).toContain('Entries (2)')
    expect(byRole(wrapper, 'table').text()).toContain('Tara Moon @ Balmung')
    expect(await axeFindings(wrapper.element)).toEqual([])

    api.POST.mockResolvedValueOnce(ok(gilEntry({ id: 10 }), 201))
    const add = section(wrapper, 'Add Entry')
    await byRole(add, 'textbox', { name: 'Character Name' }).setValue('Y’shtola')
    await byRole(add, 'combobox', { name: 'World' }).setValue('Balmung')
    await byRole(add, 'spinbutton', { name: 'Tickets' }).setValue(2)
    expect(add.text()).toContain(formatGil(20000))
    await byRole(add, 'checkbox', { name: 'Mark as paid' }).setValue(true)
    await byRole(add, 'button', { name: 'Add Entry' }).trigger('click')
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
    // The picked entry's row is tinted, a look alone: nothing tells assistive technology,
    // which hears the pick in the heading above, so the row's class is what is checked.
    const tinted = allByRole(byRole(wrapper, 'table'), 'row').find((row) =>
      row.classes('is-highlighted'),
    )
    expect(tinted?.text()).toContain('Tara Moon')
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
    const dialog = byRole(wrapper, 'dialog', { name: 'Record payment' })
    expect(dialog.text()).toContain('3 tickets')
    expect(dialog.text()).toContain(`Outstanding: ${formatGil(20000)} due`)
    expect(await axeFindings(wrapper.element)).toEqual([])

    await byRole(dialog, 'spinbutton', { name: /tickets paid for in all/i }).setValue(2)
    expect(dialog.text()).toContain(`This payment: ${formatGil(10000)} due`)
    api.POST.mockResolvedValueOnce(ok(gilEntry({ paidTickets: 2 })))
    await byRole(dialog, 'button', { name: 'Mark Paid' }).trigger('click')
    await flushPromises()
    expect(api.POST).toHaveBeenCalledWith('/gil-lotteries/{id}/entries/{entryId}/settle', {
      params: { path: { id: 4, entryId: 8 } },
      body: { paid: 2 },
    })
    expect(hasRole(wrapper, 'dialog', { hidden: true })).toBe(false)
  })

  it('keeps a closed lottery’s entries as they are', async () => {
    lotteries = [gilLottery({ status: 'closed', winnerEntryId: 8 })]
    detail = lotteries[0]!
    const wrapper = await mountTab()
    await byRole(byRole(wrapper, 'table'), 'button', { name: 'View' }).trigger('click')
    await flushPromises()
    // No adding an entry, and no recording a payment.
    expect(hasRole(wrapper, 'heading', { name: 'Add Entry', hidden: true })).toBe(false)
    expect(hasRole(wrapper, 'button', { name: 'Add Entry', hidden: true })).toBe(false)
    expect(
      hasRole(byRole(wrapper, 'table'), 'button', {
        name: /^(Paid|Partial|Unpaid)$/,
        hidden: true,
      }),
    ).toBe(false)
    expect(section(wrapper, /^Winner:/).text()).toContain('Winner: Tara Moon @ Balmung')
    expect(wrapper.text()).toContain('Reopen')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('opens the form to copy a closed lottery', async () => {
    const wrapper = await mountTab()
    await byRole(wrapper, 'button', { name: 'Copy to new lottery' }).trigger('click')
    await flushPromises()
    expect(
      (byRole(wrapper, 'textbox', { name: 'Lottery title' }).element as HTMLInputElement).value,
    ).toBe('Spring Pot (Copy)')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })
})
