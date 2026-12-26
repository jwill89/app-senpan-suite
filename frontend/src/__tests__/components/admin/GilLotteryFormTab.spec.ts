import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) })
const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), PUT: vi.fn() }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))

import GilLotteryFormTab from '@/components/admin/GilLotteryFormTab.vue'
import { useGilLotteriesStore } from '@/stores/gilLotteries'
import { axeFindings } from '@/__tests__/axe'
import { byRole, hasRole } from '@/__tests__/queries'
import { typeNumber } from '@/__tests__/kitControls'

// Each test's form leaves the page, so the next one's names are its own.
enableAutoUnmount(afterEach)

async function mountForm() {
  const store = useGilLotteriesStore()
  store.newLotteryForm()
  const wrapper = mount(GilLotteryFormTab, {
    global: {
      stubs: {
        MarkdownEditor: { props: ['modelValue'], template: '<textarea :value="modelValue" />' },
        ImagePicker: { template: '<div />' },
      },
    },
    attachTo: document.body,
  })
  await flushPromises()
  return { wrapper, store }
}

describe('GilLotteryFormTab', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    api.GET.mockResolvedValue(ok({ maps: [] }))
  })

  it('keeps the two shares at 100 as either is typed', async () => {
    const { wrapper, store } = await mountForm()
    await typeNumber(byRole(wrapper, 'spinbutton', { name: "Winner's Share (%)" }), '70')
    expect(store.lotteryForm).toMatchObject({ winnerPercent: 70, housePercent: 30 })
    await typeNumber(byRole(wrapper, 'spinbutton', { name: "House's Share (%)" }), '45')
    expect(store.lotteryForm).toMatchObject({ winnerPercent: 55, housePercent: 45 })
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('swaps the amounts the entry type uses', async () => {
    const { wrapper } = await mountForm()
    expect(hasRole(wrapper, 'spinbutton', { name: 'Ticket Price' })).toBe(true)
    expect(hasRole(wrapper, 'spinbutton', { name: 'Minimum Entry', hidden: true })).toBe(false)
    await byRole(wrapper, ['button', 'radio'], { name: 'Single Entry' }).trigger('click')
    expect(hasRole(wrapper, 'spinbutton', { name: 'Ticket Price', hidden: true })).toBe(false)
    expect(hasRole(wrapper, 'spinbutton', { name: 'Minimum Entry' })).toBe(true)
    expect(hasRole(wrapper, 'spinbutton', { name: 'Maximum Entry' })).toBe(true)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('saves a new lottery and says so', async () => {
    const { wrapper } = await mountForm()
    await byRole(wrapper, 'textbox', { name: /^Title/ }).setValue('Pot of Gold')
    api.POST.mockResolvedValueOnce(ok({ id: 1 }, 201))
    api.GET.mockResolvedValue(ok({ lotteries: [] }))
    await byRole(wrapper, 'button', { name: 'Save Lottery' }).trigger('click')
    await flushPromises()
    expect(api.POST).toHaveBeenCalledWith('/gil-lotteries', {
      body: expect.objectContaining({
        title: 'Pot of Gold',
        entryMode: 'ticket',
        ticketPrice: 10000,
      }),
    })
    expect(wrapper.emitted('saved')).toHaveLength(1)
  })
})
