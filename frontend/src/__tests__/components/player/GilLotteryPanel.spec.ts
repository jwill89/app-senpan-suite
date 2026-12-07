import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) })
const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn() }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))

import GilLotteryPanel from '@/components/player/GilLotteryPanel.vue'
import { formatGil } from '@/stores/gilLotteries'
import { axeFindings } from '@/__tests__/axe'
import { controlLabeled } from '@/__tests__/labels'
import { publicGilLottery, standing } from '@/__tests__/gilLotteryFixtures'

function mountPanel(props: Record<string, unknown> = {}) {
  return mount(GilLotteryPanel, {
    props: { lottery: publicGilLottery(), entry: null, turnstileSiteKey: '', ...props },
    global: {
      stubs: { MarkdownText: { props: ['source'], template: '<div>{{ source }}</div>' } },
    },
    attachTo: document.body,
  })
}

describe('GilLotteryPanel', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    localStorage.clear()
  })

  it('shows the pot, what the winner takes and how to enter', async () => {
    const wrapper = mountPanel()
    const pot = wrapper.find('.gil-lottery-pot')
    expect(pot.text()).toContain(formatGil(150000))
    expect(pot.text()).toContain(formatGil(90000))
    expect(pot.text()).toContain('5 tickets in the draw')
    expect(wrapper.text()).toContain('up to 5 tickets each')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('signs a visitor up for tickets, and says what to pay and how', async () => {
    const wrapper = mountPanel()
    await wrapper.find('button.btn-action').trigger('click')
    await controlLabeled(wrapper, 'Character Name').setValue('Tara Moon')
    await wrapper.find('select').setValue('Balmung')
    await wrapper.find('input[type="number"]').setValue(2)
    expect(wrapper.text()).toContain(`To pay: ${formatGil(20000)}`)
    expect(await axeFindings(wrapper.element)).toEqual([])

    api.POST.mockResolvedValueOnce(
      ok(
        {
          message: 'Signed up successfully',
          entry: standing({ tickets: 2, paidTickets: 0, due: 20000, paymentState: 'unpaid' }),
          signupInstructions: 'Trade the gil to **Tara**.',
        },
        201,
      ),
    )
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(api.POST.mock.calls[0]![1].body).toMatchObject({ tickets: 2, gil: 0 })
    expect(wrapper.emitted('entered')?.[0]?.slice(1)).toEqual(['Tara Moon', 'Balmung'])
    const confirmation = wrapper.find('.festival-raffle-confirmation')
    expect(confirmation.text()).toContain(formatGil(20000))
    expect(confirmation.text()).toContain('Trade the gil')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it("asks a single-entry lottery's first entry for at least the minimum", async () => {
    const wrapper = mountPanel({
      lottery: publicGilLottery({ entryMode: 'single', ticketPrice: 0, minGil: 50000, maxGil: 0 }),
      visitorName: 'Tara Moon',
      visitorWorld: 'Balmung',
      fixedVisitor: true,
    })
    await wrapper.find('button.btn-action').trigger('click')
    expect(wrapper.text()).toContain('Entering as Tara Moon @ Balmung')
    const input = wrapper.find('input[type="number"]')
    expect(input.attributes('min')).toBe('50000')
    expect(input.attributes('max')).toBeUndefined()
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it("shows the visitor's own entry and what they still owe", async () => {
    const wrapper = mountPanel({ entry: standing() })
    expect(wrapper.find('.festival-raffle-mine').text()).toContain('3 tickets')
    expect(wrapper.text()).toContain('Partly paid')
    expect(wrapper.text()).toContain(`${formatGil(20000)} to pay`)
    expect(wrapper.find('button.btn-action').text()).toContain('Buy more tickets')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it("shows the lottery's image beside its title, unless the page shows it itself", async () => {
    const lottery = publicGilLottery({ image: 'images/raffles/pot.png' })
    const wrapper = mountPanel({ lottery })
    expect(wrapper.get('.festival-raffle-head img').attributes('src')).toBe(
      '/images/raffles/pot.png',
    )
    expect(await axeFindings(wrapper.element)).toEqual([])
    expect(mountPanel({ lottery, thumbnail: false }).find('img').exists()).toBe(false)
    expect(mountPanel().find('.festival-raffle-head img').exists()).toBe(false)
  })

  it('sets its title at the level the page asks for', () => {
    expect(mountPanel().find('h4').text()).toContain('Lantern Lottery')
    expect(mountPanel({ headingLevel: 3 }).find('h3').text()).toContain('Lantern Lottery')
  })

  it('offers nothing more once the entry is as large as allowed', () => {
    const wrapper = mountPanel({ entry: standing({ tickets: 5 }) })
    expect(wrapper.find('button.btn-action').exists()).toBe(false)
    expect(wrapper.text()).toContain('as large as this lottery allows')
  })

  it('names the confirmed winner, and tells the winner', async () => {
    const closed = publicGilLottery({
      status: 'closed',
      running: false,
      winner: { characterName: 'Tara Moon', world: 'Balmung' },
    })
    const other = mountPanel({ lottery: closed })
    expect(other.text()).toContain('Won by Tara Moon @ Balmung')
    expect(other.text()).toContain('Final pot')
    expect(other.find('form').exists()).toBe(false)
    expect(await axeFindings(other.element)).toEqual([])

    const winner = mountPanel({
      lottery: closed,
      entry: standing({ paymentState: 'paid', due: 0 }),
    })
    expect(winner.find('.callout').text()).toContain(`You won ${formatGil(90000)}`)
  })
})
