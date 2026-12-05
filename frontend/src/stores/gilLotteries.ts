/**
 * Gil lotteries store: the admin manager (lotteries, their entries and payments, the
 * winner) and the public side (the lotteries running now, one lottery's page, a
 * visitor's own entry and their sign-up).
 *
 * The pot, its split and every count come from the server, which only counts what is
 * paid; nothing here works them out. A lottery's public page and the festival
 * dashboard follow the pot live (stream-gil-lottery-events, stream-festival-events)
 * and hand each event to `applyLive`.
 */
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import {
  api,
  unwrap,
  type FestivalMap,
  type FestivalStallOccupant,
  type GilLottery,
  type GilLotteryEnterResult,
  type GilLotteryEntry,
  type GilLotteryInput,
  type GilLotteryPayload,
  type GilLotteryStanding,
  type PublicGilLottery,
} from '@/api/client'
import { datetimeLocalToUtc, utcToDatetimeLocal } from '@/lib/datetime'
import { loadFestivalMaps, loadFestivalStalls } from '@/lib/festivalSources'
import { saveGilLotterySignup } from '@/lib/signups'
import { withLoading } from '@/lib/withLoading'
import type { GilLotteryMode } from '@/types/api'
import { useUiStore } from './ui'

/** The admin form model for a lottery (id 0 = new). */
export interface GilLotteryForm extends Omit<GilLotteryInput, 'availableFrom' | 'availableTo'> {
  id: number
  /** `datetime-local` values in this admin's wall clock; '' for none. */
  availableFrom: string
  availableTo: string
}

/** What the wording helpers need of a lottery. */
type Priced = Pick<
  GilLottery,
  | 'entryMode'
  | 'ticketPrice'
  | 'maxTickets'
  | 'minGil'
  | 'maxGil'
  | 'winnerPercent'
  | 'housePercent'
>

/** A lottery's entry mode, anything unknown read as tickets, as the server reads it. */
export function gilLotteryMode(l: Pick<GilLottery, 'entryMode'>): GilLotteryMode {
  return l.entryMode === 'single' ? 'single' : 'ticket'
}

/** An amount of gil as the pages write it. */
export function formatGil(n: number): string {
  return `${n.toLocaleString()} gil`
}

/** What entering costs, in a line: "10,000 gil a ticket", "50,000 - 200,000 gil". */
export function gilLotteryCostLabel(l: Priced): string {
  if (gilLotteryMode(l) === 'ticket') {
    return `${formatGil(l.ticketPrice)} a ticket`
  }
  if (l.maxGil > 0) {
    return `${l.minGil.toLocaleString()} - ${formatGil(l.maxGil)}`
  }
  return l.minGil > 0 ? `From ${formatGil(l.minGil)}` : 'Any amount of gil'
}

/** How the pot splits: "60% to the winner, 40% to the house". */
export function gilLotterySplitLabel(l: Pick<Priced, 'winnerPercent' | 'housePercent'>): string {
  return `${l.winnerPercent}% to the winner, ${l.housePercent}% to the house`
}

/** What an entry holds, in its lottery's unit: "3 tickets", "100,000 gil". */
export function gilLotteryHeld(
  l: Pick<GilLottery, 'entryMode'>,
  e: Pick<GilLotteryEntry, 'tickets' | 'gil'>,
): string {
  if (gilLotteryMode(l) === 'single') {
    return formatGil(e.gil)
  }
  return `${e.tickets} ${e.tickets === 1 ? 'ticket' : 'tickets'}`
}

/** The chances in the draw, as the public page counts them: "12 tickets", "8 entries". */
export function gilLotteryChancesLabel(l: Pick<GilLottery, 'entryMode' | 'chances'>): string {
  const n = l.chances
  if (gilLotteryMode(l) === 'single') {
    return `${n} ${n === 1 ? 'entry' : 'entries'}`
  }
  return `${n} ${n === 1 ? 'ticket' : 'tickets'}`
}

/**
 * The most a visitor holding `held` may still add: tickets up to the cap, or gil up to
 * the maximum (0 is no limit of the lottery's own; the server still holds its own).
 */
export function gilLotteryRoomLeft(l: Priced, held: number): number {
  if (gilLotteryMode(l) === 'single') {
    return l.maxGil > 0 ? Math.max(0, l.maxGil - held) : Number.POSITIVE_INFINITY
  }
  return l.maxTickets > 0 ? Math.max(0, l.maxTickets - held) : Number.POSITIVE_INFINITY
}

export const useGilLotteriesStore = defineStore('gilLotteries', () => {
  const ui = useUiStore()

  // -- The admin manager ------------------------------------------------------------

  const lotteries = ref<GilLottery[]>([])
  const lotteriesLoading = ref(false)
  const selectedLottery = ref<GilLottery | null>(null)
  const entries = ref<GilLotteryEntry[]>([])
  const detailLoading = ref(false)
  // Guards loadLotteryDetail against an earlier, slower read landing last.
  let detailSeq = 0
  const lotteryForm = ref<GilLotteryForm | null>(null)
  const saving = ref(false)
  /** Festivals a lottery can be filed under, and the picked one's stalls. */
  const festivalMaps = ref<FestivalMap[]>([])
  const mapStalls = ref<FestivalStallOccupant[]>([])
  /** The admin "add entry" form: tickets, or gil in single mode, in `amount`. */
  const entryAdd = ref({ characterName: '', world: '', amount: 1, paid: false })
  const addingEntry = ref(false)
  const settlingEntry = ref(false)
  const pickingWinner = ref(false)

  const openLotteries = computed(() => lotteries.value.filter((l) => l.status === 'open'))
  const closedLotteries = computed(() => lotteries.value.filter((l) => l.status === 'closed'))
  /** The entry picked as the winner: pending while open, confirmed once closed. */
  const winner = computed<GilLotteryEntry | null>(() => {
    const id = selectedLottery.value?.winnerEntryId
    return id == null ? null : (entries.value.find((e) => e.id === id) ?? null)
  })

  async function loadLotteries(): Promise<void> {
    await withLoading(lotteriesLoading, async () => {
      lotteries.value = (await unwrap(api.GET('/gil-lotteries'))).lotteries
    })
  }

  /** Reads the selected lottery and its entries again. */
  async function loadLotteryDetail(id: number): Promise<void> {
    const seq = ++detailSeq
    detailLoading.value = true
    try {
      const path = { params: { path: { id } } }
      const [lottery, list] = await Promise.all([
        unwrap(api.GET('/gil-lotteries/{id}', path)),
        unwrap(api.GET('/gil-lotteries/{id}/entries', path)),
      ])
      if (seq !== detailSeq) {
        return
      }
      selectedLottery.value = lottery
      entries.value = list.entries
      lotteries.value = lotteries.value.map((l) => (l.id === id ? lottery : l))
    } catch (e) {
      if (seq === detailSeq) {
        ui.notify((e as Error).message, 'error')
      }
    } finally {
      if (seq === detailSeq) {
        detailLoading.value = false
      }
    }
  }

  /** Clears the add form; a single-entry lottery's amount starts at its minimum. */
  function resetEntryAdd(): void {
    const l = selectedLottery.value
    const amount = l && gilLotteryMode(l) === 'single' ? Math.max(l.minGil, 1) : 1
    entryAdd.value = { characterName: '', world: '', amount, paid: false }
  }

  /** Opens a lottery's detail screen. */
  function viewLottery(l: GilLottery): void {
    selectedLottery.value = l
    entries.value = []
    resetEntryAdd()
    void loadLotteryDetail(l.id)
  }

  /** Reads the lottery whose entry just changed again: its pot, its counts. */
  async function refreshSelected(): Promise<void> {
    if (selectedLottery.value) {
      await loadLotteryDetail(selectedLottery.value.id)
    }
  }

  // -- The form ----------------------------------------------------------------------

  function newLotteryForm(): void {
    lotteryForm.value = {
      id: 0,
      title: '',
      description: '',
      signupInstructions: '',
      payImage: '',
      image: '',
      entryMode: 'ticket',
      seedGil: 0,
      ticketPrice: 10000,
      maxTickets: 0,
      minGil: 0,
      maxGil: 0,
      winnerPercent: 50,
      housePercent: 50,
      availableFrom: '',
      availableTo: '',
      festivalMapId: null,
      occupantId: null,
    }
  }

  function formOf(l: GilLottery): GilLotteryForm {
    return {
      id: l.id,
      title: l.title,
      description: l.description,
      signupInstructions: l.signupInstructions,
      payImage: l.payImage,
      image: l.image,
      entryMode: gilLotteryMode(l),
      seedGil: l.seedGil,
      // A mode keeps the other's amounts at 0; the form starts them somewhere useful
      // in case the admin switches mode on a lottery with no entries yet.
      ticketPrice: l.ticketPrice || 10000,
      maxTickets: l.maxTickets,
      minGil: l.minGil,
      maxGil: l.maxGil,
      winnerPercent: l.winnerPercent,
      housePercent: l.housePercent,
      // Stored as UTC; the inputs show this admin's own wall clock.
      availableFrom: utcToDatetimeLocal(l.availableFrom),
      availableTo: utcToDatetimeLocal(l.availableTo),
      festivalMapId: l.festivalMapId,
      occupantId: l.occupantId,
    }
  }

  function editLotteryForm(l: GilLottery): void {
    lotteryForm.value = formOf(l)
  }

  /**
   * Seeds a new lottery from an existing one: its wording, its pricing and its split,
   * with a new id, "(Copy)" on the title, no dates, and no festival - a copy is almost
   * always next festival's, and keeping the link would file it under the finished one.
   */
  function copyLotteryForm(l: GilLottery): void {
    lotteryForm.value = {
      ...formOf(l),
      id: 0,
      title: `${l.title} (Copy)`,
      availableFrom: '',
      availableTo: '',
      festivalMapId: null,
      occupantId: null,
    }
  }

  function cancelLotteryForm(): void {
    lotteryForm.value = null
  }

  async function loadFormSources(): Promise<void> {
    festivalMaps.value = await loadFestivalMaps()
    mapStalls.value = await loadFestivalStalls(lotteryForm.value?.festivalMapId ?? null)
  }

  /** Files the form's lottery under a festival (or none); its stall belonged to the old one. */
  async function setFestivalMap(mapId: number | null): Promise<void> {
    const f = lotteryForm.value
    if (!f || f.festivalMapId === mapId) {
      return
    }
    f.festivalMapId = mapId
    f.occupantId = null
    mapStalls.value = await loadFestivalStalls(mapId)
  }

  /** A whole number of gil from a number input, which leaves NaN when cleared. */
  function whole(n: number): number {
    return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0
  }

  /** Saves the form. Returns true on success (the caller goes back to the list). */
  async function saveLottery(): Promise<boolean> {
    const f = lotteryForm.value
    if (!f) {
      return false
    }
    if (!f.title.trim()) {
      ui.notify('Title is required', 'error')
      return false
    }
    if (whole(f.winnerPercent) + whole(f.housePercent) !== 100) {
      ui.notify("The winner's and the house's shares must add up to 100%", 'error')
      return false
    }
    const ticket = f.entryMode === 'ticket'
    const { id, ...rest } = f
    const body: GilLotteryInput = {
      ...rest,
      title: f.title.trim(),
      seedGil: whole(f.seedGil),
      ticketPrice: ticket ? whole(f.ticketPrice) : 0,
      maxTickets: ticket ? whole(f.maxTickets) : 0,
      minGil: ticket ? 0 : whole(f.minGil),
      maxGil: ticket ? 0 : whole(f.maxGil),
      winnerPercent: whole(f.winnerPercent),
      housePercent: whole(f.housePercent),
      availableFrom: datetimeLocalToUtc(f.availableFrom) || null,
      availableTo: datetimeLocalToUtc(f.availableTo) || null,
    }
    saving.value = true
    try {
      if (id) {
        await unwrap(api.PUT('/gil-lotteries/{id}', { params: { path: { id } }, body }))
        ui.notify('Lottery updated', 'success')
      } else {
        await unwrap(api.POST('/gil-lotteries', { body }))
        ui.notify('Lottery created', 'success')
      }
      lotteryForm.value = null
      await loadLotteries()
      if (id && selectedLottery.value?.id === id) {
        await loadLotteryDetail(id)
      }
      return true
    } catch (e) {
      ui.notify((e as Error).message, 'error')
      return false
    } finally {
      saving.value = false
    }
  }

  async function deleteLottery(id: number): Promise<void> {
    if (
      !(await ui.confirm('Delete this lottery and all its entries?', {
        title: 'Delete lottery',
        confirmText: 'Delete',
      }))
    ) {
      return
    }
    try {
      await unwrap(api.DELETE('/gil-lotteries/{id}', { params: { path: { id } } }))
      lotteries.value = lotteries.value.filter((l) => l.id !== id)
      if (selectedLottery.value?.id === id) {
        selectedLottery.value = null
      }
      ui.notify('Lottery deleted', 'info')
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    }
  }

  /** Closes the selected lottery without a winner, or opens it again. */
  async function setClosed(closed: boolean): Promise<void> {
    const l = selectedLottery.value
    if (!l) {
      return
    }
    if (
      closed &&
      !(await ui.confirm(
        'Close this lottery? It stops taking entries, and its pot is fixed as it is.',
        { title: 'Close lottery', confirmText: 'Close' },
      ))
    ) {
      return
    }
    try {
      const params = { path: { id: l.id } }
      selectedLottery.value = await unwrap(
        closed
          ? api.POST('/gil-lotteries/{id}/close', { params })
          : api.POST('/gil-lotteries/{id}/reopen', { params }),
      )
      ui.notify(closed ? 'Lottery closed' : 'Lottery reopened', 'success')
      await loadLotteries()
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    }
  }

  // -- Entries -----------------------------------------------------------------------

  /** Adds tickets, or gil, for a character - marked paid at once when asked. */
  async function addEntry(): Promise<void> {
    const l = selectedLottery.value
    const f = entryAdd.value
    if (!l) {
      return
    }
    if (!f.characterName.trim() || !f.world.trim()) {
      ui.notify('Character name and world are required', 'error')
      return
    }
    const amount = Math.max(1, whole(f.amount))
    const single = gilLotteryMode(l) === 'single'
    addingEntry.value = true
    try {
      await unwrap(
        api.POST('/gil-lotteries/{id}/entries', {
          params: { path: { id: l.id } },
          body: {
            characterName: f.characterName.trim(),
            world: f.world.trim(),
            tickets: single ? 0 : amount,
            gil: single ? amount : 0,
            paid: f.paid,
          },
        }),
      )
      ui.notify('Entry added', 'success')
      resetEntryAdd()
      await refreshSelected()
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    } finally {
      addingEntry.value = false
    }
  }

  /**
   * Records a payment on an entry: all of it, or - with `paid` - up to that many
   * tickets (gil in single mode) in all, for a part payment.
   */
  async function settleEntry(entry: GilLotteryEntry, paid?: number): Promise<boolean> {
    const l = selectedLottery.value
    if (!l) {
      return false
    }
    settlingEntry.value = true
    try {
      const held = gilLotteryMode(l) === 'single' ? entry.gil : entry.tickets
      await unwrap(
        api.POST('/gil-lotteries/{id}/entries/{entryId}/settle', {
          params: { path: { id: l.id, entryId: entry.id } },
          body: paid !== undefined && paid > 0 && paid < held ? { paid } : {},
        }),
      )
      await refreshSelected()
      return true
    } catch (e) {
      ui.notify((e as Error).message, 'error')
      return false
    } finally {
      settlingEntry.value = false
    }
  }

  /** Clears an entry's payment. */
  async function unsettleEntry(entry: GilLotteryEntry): Promise<boolean> {
    const l = selectedLottery.value
    if (!l) {
      return false
    }
    settlingEntry.value = true
    try {
      await unwrap(
        api.POST('/gil-lotteries/{id}/entries/{entryId}/unsettle', {
          params: { path: { id: l.id, entryId: entry.id } },
        }),
      )
      await refreshSelected()
      return true
    } catch (e) {
      ui.notify((e as Error).message, 'error')
      return false
    } finally {
      settlingEntry.value = false
    }
  }

  async function deleteEntry(entry: GilLotteryEntry): Promise<void> {
    const l = selectedLottery.value
    if (
      !l ||
      !(await ui.confirm('Delete this entry?', { title: 'Delete entry', confirmText: 'Delete' }))
    ) {
      return
    }
    try {
      await unwrap(
        api.DELETE('/gil-lotteries/{id}/entries/{entryId}', {
          params: { path: { id: l.id, entryId: entry.id } },
        }),
      )
      ui.notify('Entry deleted', 'info')
      await refreshSelected()
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    }
  }

  // -- The winner --------------------------------------------------------------------

  async function pickWinner(): Promise<void> {
    const l = selectedLottery.value
    if (!l) {
      return
    }
    pickingWinner.value = true
    try {
      const picked = await unwrap(
        api.POST('/gil-lotteries/{id}/pick-winner', { params: { path: { id: l.id } } }),
      )
      l.winnerEntryId = picked.id
      ui.notify('Winner picked! Confirm them once they are there to claim it.', 'success')
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    } finally {
      pickingWinner.value = false
      // Another console may have picked first: read where the lottery stands.
      await refreshSelected()
    }
  }

  /** Draws again, for a winner who isn't there to claim it. */
  async function pickAnother(): Promise<void> {
    const l = selectedLottery.value
    const current = winner.value
    if (!l || !current) {
      return
    }
    pickingWinner.value = true
    try {
      const picked = await unwrap(
        api.POST('/gil-lotteries/{id}/pick-another', {
          params: { path: { id: l.id } },
          body: { replaces: current.id },
        }),
      )
      l.winnerEntryId = picked.id
      ui.notify('New winner picked!', 'success')
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    } finally {
      pickingWinner.value = false
      await refreshSelected()
    }
  }

  /** Confirms the pending winner, which shows them to everyone and closes the lottery. */
  async function verifyWinner(): Promise<void> {
    const l = selectedLottery.value
    const current = winner.value
    if (!l || !current) {
      return
    }
    try {
      selectedLottery.value = await unwrap(
        api.POST('/gil-lotteries/{id}/verify-winner', {
          params: { path: { id: l.id } },
          body: { winnerEntryId: current.id },
        }),
      )
      ui.notify('Winner confirmed! The lottery is closed.', 'success')
      await loadLotteries()
    } catch (e) {
      ui.notify((e as Error).message, 'error')
      await refreshSelected()
    }
  }

  // -- The public side ------------------------------------------------------------------

  const publicLotteries = ref<PublicGilLottery[]>([])
  const publicLottery = ref<PublicGilLottery | null>(null)
  const publicLoading = ref(false)
  const publicNotFound = ref(false)
  const entering = ref(false)

  /** The lotteries running now (the home page card and the list). */
  async function loadPublicLotteries(): Promise<void> {
    try {
      publicLotteries.value = (await unwrap(api.GET('/gil-lotteries/public'))).lotteries
    } catch {
      publicLotteries.value = []
    }
  }

  /** One lottery's public page. `quiet` re-reads without the loading state. */
  async function loadPublicLottery(id: number, quiet = false): Promise<void> {
    if (!quiet) {
      publicLoading.value = true
      publicNotFound.value = false
    }
    try {
      publicLottery.value = await unwrap(
        api.GET('/gil-lotteries/{id}/public', { params: { path: { id } } }),
      )
      publicNotFound.value = false
    } catch {
      if (!quiet) {
        publicLottery.value = null
        publicNotFound.value = true
      }
    } finally {
      publicLoading.value = false
    }
  }

  /** A lottery as the public sees it now, from its live stream. */
  function applyLive(payload: GilLotteryPayload): void {
    if (publicLottery.value?.id === payload.id) {
      publicLottery.value = payload.lottery ?? null
      publicNotFound.value = !payload.lottery
    }
    publicLotteries.value = publicLotteries.value.flatMap((l) =>
      l.id !== payload.id ? [l] : payload.lottery?.running ? [payload.lottery] : [],
    )
  }

  /** A visitor's own entry, by the whole name and world they entered under. */
  async function lookUp(
    id: number,
    name: string,
    world: string,
  ): Promise<GilLotteryStanding | null> {
    if (!name.trim() || !world.trim()) {
      return null
    }
    try {
      return (
        await unwrap(
          api.POST('/gil-lotteries/{id}/lookup', {
            params: { path: { id } },
            body: { characterName: name.trim(), world: world.trim() },
          }),
        )
      ).entry
    } catch {
      return null
    }
  }

  /**
   * Signs a visitor up, or adds to their entry: `amount` tickets, or gil in single
   * mode. The name and world are kept on the device, since entries merge on them.
   */
  async function enter(
    l: PublicGilLottery,
    body: { characterName: string; world: string; amount: number; turnstileToken: string },
  ): Promise<GilLotteryEnterResult | null> {
    const name = body.characterName.trim()
    const world = body.world.trim()
    if (!name || !world) {
      ui.notify('Enter your character name and pick your home world', 'error')
      return null
    }
    const amount = Math.max(1, whole(body.amount))
    const single = gilLotteryMode(l) === 'single'
    entering.value = true
    try {
      const result = await unwrap(
        api.POST('/gil-lotteries/{id}/enter', {
          params: { path: { id: l.id } },
          body: {
            characterName: name,
            world,
            tickets: single ? 0 : amount,
            gil: single ? amount : 0,
            turnstileToken: body.turnstileToken || undefined,
          },
        }),
      )
      saveGilLotterySignup({ lotteryId: l.id, lotteryTitle: l.title, name, world })
      ui.notify(result.message, 'success')
      return result
    } catch (e) {
      ui.notify((e as Error).message, 'error')
      return null
    } finally {
      entering.value = false
    }
  }

  return {
    lotteries,
    lotteriesLoading,
    selectedLottery,
    entries,
    detailLoading,
    lotteryForm,
    saving,
    festivalMaps,
    mapStalls,
    entryAdd,
    addingEntry,
    settlingEntry,
    pickingWinner,
    openLotteries,
    closedLotteries,
    winner,
    loadLotteries,
    loadLotteryDetail,
    viewLottery,
    newLotteryForm,
    editLotteryForm,
    copyLotteryForm,
    cancelLotteryForm,
    loadFormSources,
    setFestivalMap,
    saveLottery,
    deleteLottery,
    setClosed,
    addEntry,
    settleEntry,
    unsettleEntry,
    deleteEntry,
    pickWinner,
    pickAnother,
    verifyWinner,
    publicLotteries,
    publicLottery,
    publicLoading,
    publicNotFound,
    entering,
    loadPublicLotteries,
    loadPublicLottery,
    applyLive,
    lookUp,
    enter,
  }
})
