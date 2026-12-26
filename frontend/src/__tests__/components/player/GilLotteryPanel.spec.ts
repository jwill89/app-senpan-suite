import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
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
import { choose, typeNumber } from '@/__tests__/kitControls'
import { controlLabeled } from '@/__tests__/labels'
import { allByText, byRole, byText, hasRole } from '@/__tests__/queries'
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

/** A pattern matching `text` literally. */
function literally(text: string): RegExp {
  return new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
}

/** The button that opens the entry form, whichever way it is worded for this visitor. */
const ENTER = /Enter this lottery|Buy more tickets|Add to my entry/

/** The amount field: tickets, or gil in a single-entry lottery, by its label. */
function amountField(wrapper: VueWrapper) {
  return byRole(wrapper, 'spinbutton', { name: /^(Tickets|Gil to (enter|add))/ })
}

describe('GilLotteryPanel', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    localStorage.clear()
  })

  it('shows the pot, what the winner takes and how to enter', async () => {
    const wrapper = mountPanel()
    const pot = byRole(wrapper, 'status')
    expect(pot.text()).toContain(formatGil(150000))
    expect(pot.text()).toContain(formatGil(90000))
    expect(pot.text()).toContain('5 tickets in the draw')
    expect(wrapper.text()).toContain('up to 5 tickets each')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('signs a visitor up for tickets, and says what to pay and how', async () => {
    const wrapper = mountPanel()
    await byRole(wrapper, 'button', { name: 'Enter this lottery' }).trigger('click')
    await controlLabeled(wrapper, 'Character Name').setValue('Tara Moon')
    await choose(byRole(wrapper, 'combobox', { name: 'World' }), 'Balmung')
    await typeNumber(amountField(wrapper), '2')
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
    // The confirmation is lines of text (it has no status role: GilLotteryPanel.vue doesn't
    // announce it), so each is found by what it says.
    expect(byText(wrapper, /Signed up successfully/).exists()).toBe(true)
    expect(byText(wrapper, literally(`Amount due: ${formatGil(20000)}`)).exists()).toBe(true)
    expect(byText(wrapper, /Trade the gil/).exists()).toBe(true)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it("asks a single-entry lottery's first entry for at least the minimum", async () => {
    const wrapper = mountPanel({
      lottery: publicGilLottery({ entryMode: 'single', ticketPrice: 0, minGil: 50000, maxGil: 0 }),
      visitorName: 'Tara Moon',
      visitorWorld: 'Balmung',
      fixedVisitor: true,
    })
    await byRole(wrapper, 'button', { name: 'Enter this lottery' }).trigger('click')
    expect(wrapper.text()).toContain('Entering as Tara Moon @ Balmung')
    const input = amountField(wrapper)
    expect(input.attributes('aria-valuemin')).toBe('50000')
    expect(input.attributes('aria-valuemax')).toBeUndefined()
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it("shows the visitor's own entry and what they still owe", async () => {
    const wrapper = mountPanel({ entry: standing() })
    expect(byText(wrapper, /You've entered\s+3 tickets/).exists()).toBe(true)
    expect(wrapper.text()).toContain('Partly paid')
    expect(wrapper.text()).toContain(`${formatGil(20000)} to pay`)
    expect(byRole(wrapper, 'button', { name: ENTER }).text()).toContain('Buy more tickets')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it("shows the lottery's image beside its title, unless the page shows it itself", async () => {
    const lottery = publicGilLottery({ image: 'images/raffles/pot.png' })
    const wrapper = mountPanel({ lottery })
    expect(byRole(wrapper, 'img', { name: 'Lottery' }).attributes('src')).toBe(
      '/images/raffles/pot.png',
    )
    expect(await axeFindings(wrapper.element)).toEqual([])
    expect(mountPanel({ lottery, thumbnail: false }).find('img').exists()).toBe(false)
    expect(mountPanel().find('img').exists()).toBe(false)
  })

  it('sets its title at the level the page asks for', () => {
    expect(byRole(mountPanel(), 'heading', { level: 3 }).text()).toContain('Lantern Lottery')
    expect(byRole(mountPanel({ headingLevel: 2 }), 'heading', { level: 2 }).text()).toContain(
      'Lantern Lottery',
    )
  })

  it('offers nothing more once the entry is as large as allowed', () => {
    const wrapper = mountPanel({ entry: standing({ tickets: 5 }) })
    expect(hasRole(wrapper, 'button', { name: ENTER })).toBe(false)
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
    expect(allByText(winner, literally(`You won ${formatGil(90000)}`))).toHaveLength(1)
  })
})
