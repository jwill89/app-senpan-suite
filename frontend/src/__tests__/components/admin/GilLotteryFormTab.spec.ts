import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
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
    await wrapper.find('input[aria-label="Winner\'s share in percent"]').setValue(70)
    expect(store.lotteryForm).toMatchObject({ winnerPercent: 70, housePercent: 30 })
    await wrapper.find('input[aria-label="House\'s share in percent"]').setValue(45)
    expect(store.lotteryForm).toMatchObject({ winnerPercent: 55, housePercent: 45 })
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('swaps the amounts the entry type uses', async () => {
    const { wrapper } = await mountForm()
    expect(wrapper.find('input[aria-label="Ticket price"]').exists()).toBe(true)
    expect(wrapper.find('input[aria-label="Minimum entry"]').exists()).toBe(false)
    const single = wrapper.findAll('.toggle-btn').find((b) => b.text() === 'Single Entry')!
    await single.trigger('click')
    expect(wrapper.find('input[aria-label="Ticket price"]').exists()).toBe(false)
    expect(wrapper.find('input[aria-label="Minimum entry"]').exists()).toBe(true)
    expect(wrapper.find('input[aria-label="Maximum entry"]').exists()).toBe(true)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('saves a new lottery and says so', async () => {
    const { wrapper } = await mountForm()
    await wrapper.find('input[aria-label="Lottery title"]').setValue('Pot of Gold')
    api.POST.mockResolvedValueOnce(ok({ id: 1 }, 201))
    api.GET.mockResolvedValue(ok({ lotteries: [] }))
    await wrapper.findAll('button.btn-confirm').at(-1)!.trigger('click')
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
