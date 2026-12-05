import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

// The store calls the API client; only its calls are faked (unwrap is the real one).
const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) })
const problem = (detail: string, status = 409) => ({
  error: { title: 'Conflict', detail },
  response: new Response(null, { status }),
})
const api = vi.hoisted(() => ({
  GET: vi.fn(),
  POST: vi.fn(),
  PUT: vi.fn(),
  DELETE: vi.fn(),
}))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))

import {
  formatGil,
  gilLotteryChancesLabel,
  gilLotteryCostLabel,
  gilLotteryHeld,
  gilLotteryMode,
  gilLotteryRoomLeft,
  gilLotterySplitLabel,
  useGilLotteriesStore,
} from '@/stores/gilLotteries'
import { useUiStore } from '@/stores/ui'
import { savedGilLotterySignup } from '@/lib/signups'
import { gilEntry, gilLottery, publicGilLottery } from '@/__tests__/gilLotteryFixtures'
import { soon } from '../../../../shared/test/web/wait.js'

describe('gil lottery wording', () => {
  it('reads an unknown mode as tickets, as the server does', () => {
    expect(gilLotteryMode({ entryMode: 'single' })).toBe('single')
    expect(gilLotteryMode({ entryMode: 'bogus' as 'ticket' })).toBe('ticket')
  })

  it('says what entering costs in each mode', () => {
    expect(gilLotteryCostLabel(gilLottery())).toBe(`${formatGil(10000)} a ticket`)
    const single = gilLottery({ entryMode: 'single', ticketPrice: 0, minGil: 50000 })
    expect(gilLotteryCostLabel({ ...single, maxGil: 200000 })).toBe(
      `${(50000).toLocaleString()} - ${formatGil(200000)}`,
    )
    expect(gilLotteryCostLabel(single)).toBe(`From ${formatGil(50000)}`)
    expect(gilLotteryCostLabel({ ...single, minGil: 0 })).toBe('Any amount of gil')
  })

  it('says what an entry holds and the chances in its unit', () => {
    expect(gilLotteryHeld(gilLottery(), gilEntry({ tickets: 1 }))).toBe('1 ticket')
    expect(gilLotteryHeld({ entryMode: 'single' }, gilEntry({ gil: 75000 }))).toBe(formatGil(75000))
    expect(gilLotteryChancesLabel({ entryMode: 'ticket', chances: 2 })).toBe('2 tickets')
    expect(gilLotteryChancesLabel({ entryMode: 'single', chances: 1 })).toBe('1 entry')
    expect(gilLotterySplitLabel(gilLottery())).toBe('60% to the winner, 40% to the house')
  })

  it('counts the room left under the cap, or none for no cap', () => {
    expect(gilLotteryRoomLeft(gilLottery(), 3)).toBe(2)
    expect(gilLotteryRoomLeft(gilLottery({ maxTickets: 0 }), 3)).toBe(Number.POSITIVE_INFINITY)
    const single = gilLottery({ entryMode: 'single', maxGil: 100000 })
    expect(gilLotteryRoomLeft(single, 120000)).toBe(0)
  })
})

describe('gil lotteries store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    localStorage.clear()
  })

  it('splits the list into current and closed, and finds the picked winner', async () => {
    const store = useGilLotteriesStore()
    api.GET.mockResolvedValueOnce(
      ok({ lotteries: [gilLottery(), gilLottery({ id: 5, status: 'closed' })] }),
    )
    await store.loadLotteries()
    expect(store.openLotteries.map((l) => l.id)).toEqual([4])
    expect(store.closedLotteries.map((l) => l.id)).toEqual([5])

    api.GET.mockResolvedValueOnce(ok(gilLottery({ winnerEntryId: 8 }))).mockResolvedValueOnce(
      ok({ entries: [gilEntry(), gilEntry({ id: 9, characterName: 'Ser' })] }),
    )
    store.viewLottery(gilLottery())
    await soon(() => expect(store.entries).toHaveLength(2))
    expect(store.winner?.id).toBe(8)
  })

  it('copies a lottery without its id, dates or festival, keeping its image', () => {
    const store = useGilLotteriesStore()
    store.copyLotteryForm(
      gilLottery({ availableFrom: '2026-08-01T18:00:00Z', image: 'images/raffles/pot.png' }),
    )
    expect(store.lotteryForm).toMatchObject({
      id: 0,
      image: 'images/raffles/pot.png',
      title: 'Lantern Lottery (Copy)',
      availableFrom: '',
      festivalMapId: null,
      occupantId: null,
      ticketPrice: 10000,
      winnerPercent: 60,
    })
  })

  it('saves only the amounts the mode uses, and refuses shares that miss 100', async () => {
    const store = useGilLotteriesStore()
    const notify = vi.spyOn(useUiStore(), 'notify')
    store.newLotteryForm()
    const f = store.lotteryForm!
    f.title = 'Pot of Gold'
    f.image = 'images/raffles/pot.png'
    f.entryMode = 'single'
    f.minGil = 50000
    f.ticketPrice = 10000
    f.winnerPercent = 70
    f.housePercent = 20
    expect(await store.saveLottery()).toBe(false)
    expect(api.POST).not.toHaveBeenCalled()
    expect(notify).toHaveBeenCalledWith(expect.stringContaining('100%'), 'error')

    f.housePercent = 30
    api.POST.mockResolvedValueOnce(ok(gilLottery(), 201))
    api.GET.mockResolvedValueOnce(ok({ lotteries: [] }))
    expect(await store.saveLottery()).toBe(true)
    const body = api.POST.mock.calls[0]![1].body
    expect(body).toMatchObject({
      image: 'images/raffles/pot.png',
      entryMode: 'single',
      minGil: 50000,
      ticketPrice: 0,
      maxTickets: 0,
    })
    expect(body.availableFrom).toBeNull()
  })

  it('adds an entry in the lottery unit and reads the lottery again', async () => {
    const store = useGilLotteriesStore()
    store.selectedLottery = gilLottery({ entryMode: 'single' })
    store.entryAdd = { characterName: ' Tara ', world: 'Balmung', amount: 75000, paid: true }
    api.POST.mockResolvedValueOnce(ok(gilEntry(), 201))
    api.GET.mockResolvedValueOnce(ok(gilLottery({ pot: 175000 }))).mockResolvedValueOnce(
      ok({ entries: [gilEntry()] }),
    )
    await store.addEntry()
    expect(api.POST.mock.calls[0]![1].body).toEqual({
      characterName: 'Tara',
      world: 'Balmung',
      tickets: 0,
      gil: 75000,
      paid: true,
    })
    await soon(() => expect(store.selectedLottery?.pot).toBe(175000))
    expect(store.entryAdd.characterName).toBe('')
  })

  it('records a part payment only when it is one', async () => {
    const store = useGilLotteriesStore()
    store.selectedLottery = gilLottery()
    api.POST.mockResolvedValue(ok(gilEntry()))
    api.GET.mockResolvedValue(ok({ entries: [] }))
    await store.settleEntry(gilEntry({ tickets: 3 }), 2)
    expect(api.POST.mock.calls[0]![1].body).toEqual({ paid: 2 })
    await store.settleEntry(gilEntry({ tickets: 3 }), 3)
    expect(api.POST.mock.calls[1]![1].body).toEqual({})
  })

  it('reads the lottery again when a pick is refused', async () => {
    const store = useGilLotteriesStore()
    store.selectedLottery = gilLottery()
    api.POST.mockResolvedValueOnce(problem('There are no paid entries to pick from.'))
    api.GET.mockResolvedValue(ok(gilLottery()))
    await store.pickWinner()
    expect(api.GET).toHaveBeenCalledWith('/gil-lotteries/{id}', { params: { path: { id: 4 } } })
  })

  it('confirms the pending winner by its id', async () => {
    const store = useGilLotteriesStore()
    store.selectedLottery = gilLottery({ winnerEntryId: 8 })
    store.entries = [gilEntry()]
    api.POST.mockResolvedValueOnce(ok(gilLottery({ status: 'closed', winnerEntryId: 8 })))
    api.GET.mockResolvedValueOnce(ok({ lotteries: [] }))
    await store.verifyWinner()
    expect(api.POST.mock.calls[0]![1].body).toEqual({ winnerEntryId: 8 })
    expect(store.selectedLottery.status).toBe('closed')
  })

  it('enters a visitor in the lottery unit and keeps who they entered as', async () => {
    const store = useGilLotteriesStore()
    api.POST.mockResolvedValueOnce(
      ok({ message: 'Signed up successfully', entry: {}, signupInstructions: '' }, 201),
    )
    const result = await store.enter(publicGilLottery(), {
      characterName: 'Tara Moon',
      world: 'Balmung',
      amount: 2,
      turnstileToken: '',
    })
    expect(result?.message).toBe('Signed up successfully')
    expect(api.POST.mock.calls[0]![1].body).toEqual({
      characterName: 'Tara Moon',
      world: 'Balmung',
      tickets: 2,
      gil: 0,
      turnstileToken: undefined,
    })
    expect(savedGilLotterySignup(4)).toMatchObject({ name: 'Tara Moon', world: 'Balmung' })
  })

  it('takes a live lottery in, and drops one nobody may see', () => {
    const store = useGilLotteriesStore()
    store.publicLottery = publicGilLottery()
    store.publicLotteries = [publicGilLottery()]
    store.applyLive({ id: 4, lottery: publicGilLottery({ pot: 200000 }) })
    expect(store.publicLottery.pot).toBe(200000)
    expect(store.publicLotteries[0]?.pot).toBe(200000)
    store.applyLive({ id: 4, lottery: null })
    expect(store.publicLottery).toBeNull()
    expect(store.publicNotFound).toBe(true)
    expect(store.publicLotteries).toEqual([])
  })
})
