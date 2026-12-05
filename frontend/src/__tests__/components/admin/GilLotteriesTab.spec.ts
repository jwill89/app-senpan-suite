import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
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
  await wrapper.find('.media-card').trigger('click')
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
    const card = wrapper.find('.media-card')
    expect(card.text()).toContain('Lantern Lottery')
    expect(card.text()).toContain(`Pot: ${formatGil(150000)}`)
    const closed = wrapper.find('table')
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
    const [withImage, without] = wrapper.findAll('.media-card')
    expect(withImage!.get('img.media-card-image').attributes('src')).toBe('/images/raffles/pot.png')
    expect(without!.text()).toContain('Plain Pot')
    expect(without!.find('img').exists()).toBe(false)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('shows a lottery’s image on its page', async () => {
    lotteries = [gilLottery({ image: 'images/raffles/pot.png' })]
    detail = gilLottery({ image: 'images/raffles/pot.png' })
    const wrapper = await mountTab()
    await openFirst(wrapper)
    expect(wrapper.get('img.prize-img-sm').attributes('src')).toBe('/images/raffles/pot.png')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('shows a lottery’s pot, split and entries, and adds a paid entry', async () => {
    const wrapper = await mountTab()
    await openFirst(wrapper)
    const pot = wrapper.find('ul.stack')
    expect(pot.text()).toContain(formatGil(150000))
    expect(pot.text()).toContain('Winner (60%)')
    expect(pot.text()).toContain(formatGil(90000))
    expect(wrapper.text()).toContain('Entries (2)')
    expect(wrapper.find('table').text()).toContain('Tara Moon @ Balmung')
    expect(await axeFindings(wrapper.element)).toEqual([])

    api.POST.mockResolvedValueOnce(ok(gilEntry({ id: 10 }), 201))
    await wrapper.find('input[placeholder="Character name"]').setValue('Y’shtola')
    await wrapper.find('.subpanel select').setValue('Balmung')
    await wrapper.find('.subpanel input[type="number"]').setValue(2)
    expect(wrapper.find('.subpanel').text()).toContain(formatGil(20000))
    await wrapper.find('.subpanel input[type="checkbox"]').setValue(true)
    await wrapper.findAll('.subpanel button').at(-1)!.trigger('click')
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
    await wrapper.find('button.btn-lg').trigger('click')
    await flushPromises()
    const panel = wrapper.find('.raffle-winner-panel')
    expect(panel.text()).toContain('Picked: Tara Moon @ Balmung')
    expect(panel.text()).toContain('not shown publicly until you confirm them')
    expect(wrapper.find('tr.is-highlighted').text()).toContain('Tara Moon')
    expect(await axeFindings(wrapper.element)).toEqual([])

    api.POST.mockResolvedValueOnce(ok(gilLottery({ status: 'closed', winnerEntryId: 8 })))
    await panel.find('button.btn-action').trigger('click')
    await flushPromises()
    expect(api.POST).toHaveBeenLastCalledWith('/gil-lotteries/{id}/verify-winner', {
      params: { path: { id: 4 } },
      body: { winnerEntryId: 8 },
    })
  })

  it('records a part payment from the payment dialog', async () => {
    const wrapper = await mountTab()
    await openFirst(wrapper)
    await wrapper.find('table button.btn-caution').trigger('click')
    const dialog = wrapper.find('[role="dialog"]')
    expect(dialog.text()).toContain('3 tickets')
    expect(dialog.text()).toContain(`Outstanding: ${formatGil(20000)} due`)
    expect(await axeFindings(wrapper.element)).toEqual([])

    await dialog.find('input[type="number"]').setValue(2)
    expect(dialog.text()).toContain(`This payment: ${formatGil(10000)} due`)
    api.POST.mockResolvedValueOnce(ok(gilEntry({ paidTickets: 2 })))
    await dialog.find('button.btn-confirm').trigger('click')
    await flushPromises()
    expect(api.POST).toHaveBeenCalledWith('/gil-lotteries/{id}/entries/{entryId}/settle', {
      params: { path: { id: 4, entryId: 8 } },
      body: { paid: 2 },
    })
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
  })

  it('keeps a closed lottery’s entries as they are', async () => {
    lotteries = [gilLottery({ status: 'closed', winnerEntryId: 8 })]
    detail = lotteries[0]!
    const wrapper = await mountTab()
    await wrapper.find('table button.btn-view').trigger('click')
    await flushPromises()
    expect(wrapper.find('.subpanel').exists()).toBe(false)
    expect(wrapper.find('table button.btn-caution').exists()).toBe(false)
    expect(wrapper.find('.raffle-winner-panel').text()).toContain('Winner: Tara Moon @ Balmung')
    expect(wrapper.text()).toContain('Reopen')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('opens the form to copy a closed lottery', async () => {
    const wrapper = await mountTab()
    await wrapper.find('button[aria-label="Copy to new lottery"]').trigger('click')
    await flushPromises()
    expect(
      (wrapper.find('input[aria-label="Lottery title"]').element as HTMLInputElement).value,
    ).toBe('Spring Pot (Copy)')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })
})
