/**
 * Stamp Rally store: admin management (events with stamps/prizes placed on the card,
 * tokenized participant cards, and the event-wide collection log) plus the public
 * token-based participant view (load a card, collect stamps by password).
 *
 * An event owns sub-entities and the admin issues each participant a tokenized
 * link; stamps and prizes are placed visually on the card, and the public side
 * collects stamps by password.
 */
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import {
  api,
  unwrap,
  type Affiliate,
  type FestivalMap,
  type FestivalStallOccupant,
  type Placement,
  type PublicStampCard,
  type SignupRally,
  type StampLookupEntry,
  type StampRally,
  type StampRallyCard,
  type StampRallyLogEntry,
  type StampRallyStamp,
  type StampSignup,
} from '@/api/client'
import { saveRallySignup } from '@/lib/signups'
import type {
  StampRallyForm,
  StampRallyPrizeForm,
  StampRallyStampForm,
  StampType,
} from '@/types/api'
import { stampTypeForStall } from '@/lib/festivalmap'
import { participantLabel } from '@/lib/participant'
import { withLoading } from '@/lib/withLoading'
import { useUiStore } from './ui'

/** A fresh placement for a new stamp/prize: centered, modest size, no rotation. */
function defaultPlacement(): Placement {
  return { x: 42, y: 42, width: 16, height: 16, rotation: 0 }
}

function blankStamp(type: StampType): StampRallyStampForm {
  return {
    id: 0,
    occupantId: null,
    affiliateId: null,
    image: '',
    password: '',
    stampType: type,
    placement: defaultPlacement(),
    activeFrom: '',
    activeTo: '',
    paused: false,
  }
}

function blankPrize(): StampRallyPrizeForm {
  return { name: '', image: '', placement: defaultPlacement(), requiresAllStamps: false }
}

/**
 * Settles whatever a number input left in a per-type requirement into a whole,
 * non-negative count. An emptied `<input type="number">` binds as '', which would
 * otherwise be sent as a string and rejected by the API. Exported for the form,
 * which clamps against the stamps on the card as well.
 */
export function toStampCount(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0
}

/**
 * Settles the placeholder size a number input left into what the API takes: 0 (fit
 * the smallest slot) for an emptied field or anything not above 0, at most 100% of
 * the card's width, to a tenth of a percent.
 */
export function toPlaceholderSize(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.min(100, Math.round(value * 10) / 10) : 0
}

export const useStampRalliesStore = defineStore('stampRallies', () => {
  const ui = useUiStore()

  // -- Admin state ----------------------------------------------------------
  const rallies = ref<StampRally[]>([])
  const selectedRally = ref<StampRally | null>(null)
  const rallyCards = ref<StampRallyCard[]>([])
  const rallyLogs = ref<StampRallyLogEntry[]>([])
  const rallyForm = ref<StampRallyForm | null>(null)
  /** Affiliates, for the per-stamp "stall" select (null = Senpan Tea House). */
  const affiliates = ref<Affiliate[]>([])
  /** Festival maps a rally can be linked to (published or still in progress). */
  const festivalMaps = ref<FestivalMap[]>([])
  /**
   * The linked map's pitch OCCUPANTS - the stall list a linked rally picks from,
   * flattened across pitches. A pitch that changes hands between days contributes
   * one entry per occupant, since each is a different business running a
   * different activity and so needs its own stamp.
   */
  const mapStalls = ref<FestivalStallOccupant[]>([])
  /** New-card form state. */
  const cardAdd = ref({ participantName: '', world: '' })
  /** The stamps of the rally whose stalls are being paused from the list, by rally id. */
  const cardStamps = ref<Record<number, StampRallyStamp[]>>({})

  const ralliesLoading = ref(false)
  const detailLoading = ref(false)
  // Monotonic token guarding loadRallyDetail against a last-write-wins race
  // (a slow earlier open overwriting a newer one). Only the latest request applies.
  let detailSeq = 0
  const logsLoading = ref(false)
  const savingRally = ref(false)
  /** A rally is being read for the form, so a second press doesn't read it again. */
  let openingForm = false
  const creatingCard = ref(false)

  // -- Public state ---------------------------------------------------------
  const publicCard = ref<PublicStampCard | null>(null)
  const publicLoading = ref(false)
  const submitting = ref(false)
  /** The most recently collected stamp id (drives the reveal animation/highlight). */
  const lastCollectedId = ref<number | null>(null)

  // -- Computed -------------------------------------------------------------
  const openRallies = computed(() => rallies.value.filter((r) => r.status !== 'closed'))

  const drawsRemaining = computed(() => {
    const c = publicCard.value
    if (!c) {
      return 0
    }
    return c.stamps.filter((s) => !s.collected && s.available).length
  })

  /**
   * Progress on the loaded public card, phrased the way the rally's completion
   * rule works: a "counts" rally is measured per type (so many food stamps, so
   * many game stamps, the rest optional), anything else against the whole card.
   */
  const cardProgress = computed(() => {
    const c = publicCard.value
    const stamps = c?.stamps ?? []
    /**
     * One type's tally. `unreachable` means the requirement can no longer be met -
     * what is collected plus what is still collectable falls short, because stalls
     * closed for good (the server's `expired`, not a stall that merely reopens
     * later). The card says so rather than leaving the participant to work out why
     * it never finishes.
     */
    const tally = (type: StampType, required: number) => {
      const of = stamps.filter((s) => (s.stampType === 'game' ? 'game' : 'food') === type)
      const collected = of.filter((s) => s.collected).length
      const open = of.filter((s) => !s.collected && !s.expired).length
      return {
        collected,
        open,
        required,
        total: of.length,
        unreachable: required > 0 && collected < required && collected + open < required,
      }
    }
    return {
      byType: c?.rally.completionMode === 'counts',
      food: tally('food', c?.rally.requiredFood ?? 0),
      game: tally('game', c?.rally.requiredGame ?? 0),
      collected: stamps.filter((s) => s.collected).length,
      total: stamps.length,
    }
  })

  // -- Admin: load ----------------------------------------------------------
  async function loadRallies(): Promise<void> {
    await withLoading(ralliesLoading, async () => {
      rallies.value = (await unwrap(api.GET('/stamp-rallies'))).stampRallies
    })
    // A live change (admin.ts) reads the list again, so the stalls being paused from it
    // are read again too.
    await refreshLoadedCardStamps()
  }

  async function loadRallyDetail(id: number): Promise<void> {
    const reqId = ++detailSeq
    detailLoading.value = true
    try {
      const data = await unwrap(api.GET('/stamp-rallies/{id}', { params: { path: { id } } }))
      if (reqId !== detailSeq) {
        return // a newer load superseded this one
      }
      selectedRally.value = data.stampRally
      rallyCards.value = data.cards
    } catch (e) {
      if (reqId === detailSeq) {
        ui.notify((e as Error).message, 'error')
      }
    } finally {
      if (reqId === detailSeq) {
        detailLoading.value = false
      }
    }
  }

  async function loadRallyLogs(id: number): Promise<void> {
    await withLoading(logsLoading, async () => {
      const data = await unwrap(api.GET('/stamp-rallies/{id}/logs', { params: { path: { id } } }))
      rallyLogs.value = data.logs
    })
  }

  /** Admin: open a rally's detail view (loads detail + cards). */
  function viewRally(r: StampRally): void {
    selectedRally.value = r
    rallyCards.value = []
    rallyLogs.value = []
    cardAdd.value = { participantName: '', world: '' }
    void loadRallyDetail(r.id)
  }

  /**
   * Loads what the form's per-stamp "stall" select offers: the affiliates, plus
   * the festival maps a rally can be linked to. A rally already linked to a map
   * also loads that map's stalls, which then REPLACE the affiliate list - a
   * linked rally names stalls, not bare partners.
   *
   * A closed map is deliberately still offered: a rally is usually authored
   * against the map at the same time, and dropping the link the moment the
   * festival closed would silently strip every stamp's stall.
   */
  async function loadFormSources(): Promise<void> {
    // All three are independent - none consumes another's result - so run them
    // together rather than paying two or three sequential round trips every time
    // the form opens. Each keeps its own fallback, so one failing (typically the
    // map list, for a grantee without that page) still leaves the others loaded.
    const mapID = rallyForm.value?.festivalMapId ?? null
    await Promise.all([
      (async () => {
        try {
          affiliates.value = (await unwrap(api.GET('/affiliates'))).affiliates
        } catch {
          affiliates.value = []
        }
      })(),
      (async () => {
        try {
          festivalMaps.value = (await unwrap(api.GET('/festival-maps'))).maps
        } catch {
          // No festival-map permission (or none exist) - the link select just
          // stays empty and the rally keeps naming affiliates.
          festivalMaps.value = []
        }
      })(),
      loadMapStalls(mapID),
    ])
  }

  /** Loads a festival map's stalls for the stall select ('' / null clears them). */
  async function loadMapStalls(mapId: number | null): Promise<void> {
    if (!mapId) {
      mapStalls.value = []
      return
    }
    try {
      const stalls = (
        await unwrap(api.GET('/festival-maps/{id}', { params: { path: { id: mapId } } }))
      ).stalls
      mapStalls.value = stalls.flatMap((stall) => stall.occupants)
    } catch {
      mapStalls.value = []
    }
  }

  /**
   * Links (or unlinks) the form's rally to a festival map and reloads its stalls.
   * Switching maps clears every stamp's stall: the ids belong to the map that was
   * linked before, and the server would drop them on save anyway - better the
   * admin sees the empty selects now than a silent reset afterwards.
   */
  async function setFestivalMap(mapId: number | null): Promise<void> {
    const f = rallyForm.value
    if (!f) {
      return
    }
    if (f.festivalMapId === mapId) {
      return
    }
    f.festivalMapId = mapId
    for (const stamp of f.stamps) {
      stamp.occupantId = null
    }
    await loadMapStalls(mapId)
  }

  /**
   * Points a stamp at one of the linked map's stall OCCUPANTS, taking its
   * affiliate and seeding the stamp type from what it offers. Both stay editable
   * afterwards - the occupant is the starting point, not a lock.
   */
  function setStampStall(stampIndex: number, occupantId: number | null): void {
    const stamp = rallyForm.value?.stamps[stampIndex]
    if (!stamp) {
      return
    }
    stamp.occupantId = occupantId
    const occupant = mapStalls.value.find((o) => o.id === occupantId)
    if (!occupant) {
      return
    }
    stamp.affiliateId = occupant.affiliateId ?? null
    stamp.stampType = stampTypeForStall(occupant.stallType)
  }

  // -- Admin: form ----------------------------------------------------------
  function newRallyForm(): void {
    rallyForm.value = {
      id: 0,
      title: '',
      cardImage: '',
      notStampedImage: '',
      placeholderSize: 0,
      availableFrom: '',
      availableTo: '',
      details: '',
      redeemInstructions: '',
      redeemImage: '',
      publicSignup: false,
      completionMode: 'all',
      requiredFood: 0,
      requiredGame: 0,
      festivalMapId: null,
      stamps: [],
      prizes: [],
    }
  }

  /**
   * Opens the form on a rally, or with `copy` on a copy of it; false when it can't be read.
   *
   * It is read again first, and there is no other way to the form: the list leaves `stamps`
   * and `prizes` empty and a save is a FULL REPLACE, so a form filled from a row would
   * delete every stamp on the rally and every participant's collected rows.
   */
  async function openRallyForm(r: StampRally, copy = false): Promise<boolean> {
    if (openingForm) {
      return false
    }
    openingForm = true
    try {
      const { stampRally } = await unwrap(
        api.GET('/stamp-rallies/{id}', { params: { path: { id: r.id } } }),
      )
      rallyForm.value = copy ? copyOf(stampRally) : formOf(stampRally)
      return true
    } catch (e) {
      ui.notify((e as Error).message, 'error')
      return false
    } finally {
      openingForm = false
    }
  }

  /** The form a rally, read whole, is edited in. */
  function formOf(r: StampRally): StampRallyForm {
    return {
      id: r.id,
      title: r.title,
      cardImage: r.cardImage,
      notStampedImage: r.notStampedImage,
      placeholderSize: r.placeholderSize,
      availableFrom: r.availableFrom ?? '',
      availableTo: r.availableTo ?? '',
      details: r.details,
      redeemInstructions: r.redeemInstructions,
      redeemImage: r.redeemImage,
      publicSignup: r.publicSignup,
      completionMode: r.completionMode === 'counts' ? 'counts' : 'all',
      requiredFood: r.requiredFood,
      requiredGame: r.requiredGame,
      festivalMapId: r.festivalMapId,
      stamps: r.stamps.map((s) => ({
        id: s.id,
        occupantId: s.occupantId,
        affiliateId: s.affiliateId,
        image: s.image,
        password: s.password,
        stampType: s.stampType === 'game' ? 'game' : 'food',
        placement: { ...s.placement },
        activeFrom: s.activeFrom ?? '',
        activeTo: s.activeTo ?? '',
        paused: s.paused,
      })),
      prizes: r.prizes.map((p) => ({
        name: p.name,
        image: p.image,
        placement: { ...p.placement },
        requiresAllStamps: p.requiresAllStamps,
      })),
    }
  }

  /**
   * The form of a brand-new rally made from an existing one - the same event run again,
   * with its stalls, prizes, artwork and instructions already in place.
   *
   * What it deliberately does NOT carry over is everything tied to the run that
   * already happened: every id (so saving creates rather than overwrites), the
   * availability window, and the per-stamp active windows - a stale window would
   * silently gate a stall on dates from the last event. Issued cards belong to the
   * original rally and are not touched at all.
   */
  function copyOf(r: StampRally): StampRallyForm {
    const f = formOf(r)
    f.id = 0
    f.title = `${r.title} (Copy)`
    f.availableFrom = ''
    f.availableTo = ''
    // The festival link points at the map the ORIGINAL rally ran at, whose stalls
    // still exist - so nothing on the server would clear it, and next year's rally
    // would quietly file itself under the finished festival with its stamps
    // naming last year's stalls. Both go, the same way a garapon copy drops its
    // stamp_rally_id; pick the festival again on the copy.
    f.festivalMapId = null
    for (const stamp of f.stamps) {
      stamp.id = 0
      stamp.occupantId = null
      stamp.activeFrom = ''
      stamp.activeTo = ''
      stamp.paused = false
    }
    return f
  }

  function cancelRallyForm(): void {
    rallyForm.value = null
  }

  function addStamp(type: StampType = 'food'): void {
    rallyForm.value?.stamps.push(blankStamp(type))
  }
  function removeStamp(index: number): void {
    rallyForm.value?.stamps.splice(index, 1)
  }
  function addPrize(): void {
    rallyForm.value?.prizes.push(blankPrize())
  }
  function removePrize(index: number): void {
    rallyForm.value?.prizes.splice(index, 1)
  }

  /** Saves the rally form. Returns true on success (caller navigates back). */
  async function saveRally(): Promise<boolean> {
    const f = rallyForm.value
    if (!f) {
      return false
    }
    if (!f.title.trim()) {
      ui.notify('Title is required', 'error')
      return false
    }
    // The number inputs can hold anything the admin typed (including an empty
    // field), so settle them into whole counts before they are validated or sent.
    const requiredFood = toStampCount(f.requiredFood)
    const requiredGame = toStampCount(f.requiredGame)
    // Per-type completion that requires nothing of either type would finish every
    // card at its first stamp - the server refuses it, so say so here rather than
    // bouncing the admin off a 400.
    if (f.completionMode === 'counts' && requiredFood + requiredGame === 0) {
      ui.notify(
        'Set how many food or game stamps a card needs, or switch completion back to every stamp.',
        'error',
      )
      return false
    }
    savingRally.value = true
    try {
      const { id, ...fields } = f
      const body = {
        ...fields,
        availableFrom: f.availableFrom || null,
        availableTo: f.availableTo || null,
        requiredFood,
        requiredGame,
        placeholderSize: toPlaceholderSize(f.placeholderSize),
        stamps: f.stamps.map((s) => ({
          ...s,
          activeFrom: s.activeFrom || null,
          activeTo: s.activeTo || null,
        })),
      }
      if (id) {
        await unwrap(api.PUT('/stamp-rallies/{id}', { params: { path: { id } }, body }))
        ui.notify('Stamp rally updated', 'success')
      } else {
        await unwrap(api.POST('/stamp-rallies', { body }))
        ui.notify('Stamp rally created', 'success')
      }
      rallyForm.value = null
      await loadRallies()
      // Edited from its own page: the page goes back to showing it, as it now is.
      if (id && selectedRally.value?.id === id) {
        await loadRallyDetail(id)
      }
      return true
    } catch (e) {
      ui.notify((e as Error).message, 'error')
      return false
    } finally {
      savingRally.value = false
    }
  }

  async function deleteRally(r: StampRally): Promise<void> {
    const { id } = r
    if (
      !(await ui.confirm(`Delete "${r.title}" and all its cards and stamp records?`, {
        title: 'Delete stamp rally',
        confirmText: 'Delete',
      }))
    ) {
      return
    }
    try {
      await unwrap(api.DELETE('/stamp-rallies/{id}', { params: { path: { id } } }))
      rallies.value = rallies.value.filter((r) => r.id !== id)
      if (selectedRally.value?.id === id) {
        selectedRally.value = null
      }
      ui.notify('Stamp rally deleted', 'info')
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    }
  }

  /** Closes a rally, once the admin agrees, or opens it again. */
  async function setRallyClosed(r: StampRally, closed: boolean): Promise<void> {
    const { id } = r
    if (
      closed &&
      !(await ui.confirm(`Close "${r.title}"? It takes no more stamps and no more sign-ups.`, {
        title: 'Close stamp rally',
        confirmText: 'Close',
      }))
    ) {
      return
    }
    try {
      const params = { params: { path: { id } } }
      const changed = await unwrap(
        closed
          ? api.POST('/stamp-rallies/{id}/close', params)
          : api.POST('/stamp-rallies/{id}/reopen', params),
      )
      if (selectedRally.value?.id === id) {
        selectedRally.value.status = changed.status
      }
      const inList = rallies.value.find((other) => other.id === id)
      if (inList) {
        inList.status = changed.status
      }
      ui.notify(closed ? 'Stamp rally closed' : 'Stamp rally reopened', 'success')
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    }
  }

  /** Loads a rally's stamps, to pause its stalls from the list; false when they can't be read. */
  async function loadCardStamps(rallyId: number): Promise<boolean> {
    try {
      const data = await unwrap(
        api.GET('/stamp-rallies/{id}', { params: { path: { id: rallyId } } }),
      )
      cardStamps.value = { ...cardStamps.value, [rallyId]: data.stampRally.stamps }
      return true
    } catch (e) {
      ui.notify((e as Error).message, 'error')
      return false
    }
  }

  /** Lets go of them once the admin is done, so the list no longer keeps them fresh. */
  function dropCardStamps(rallyId: number): void {
    cardStamps.value = Object.fromEntries(
      Object.entries(cardStamps.value).filter(([id]) => Number(id) !== rallyId),
    )
  }

  /**
   * Reads the stalls being paused from the list again, after the list itself was. Errors
   * are swallowed: a refresh nobody asked for must not toast, and what was read before
   * stays on screen.
   */
  async function refreshLoadedCardStamps(): Promise<void> {
    const ids = Object.keys(cardStamps.value).map(Number)
    await Promise.all(
      ids.map(async (rallyId) => {
        try {
          const data = await unwrap(
            api.GET('/stamp-rallies/{id}', { params: { path: { id: rallyId } } }),
          )
          // Unless the admin was done with them meanwhile.
          if (rallyId in cardStamps.value) {
            cardStamps.value = { ...cardStamps.value, [rallyId]: data.stampRally.stamps }
          }
        } catch {
          /* leave the cached stamps in place on a transient error */
        }
      }),
    )
  }

  /** Pauses or resumes one stamp on the server. */
  async function setPaused(rallyId: number, stampId: number, paused: boolean): Promise<void> {
    await unwrap(
      api.PATCH('/stamp-rallies/{id}/stamps/{stampId}', {
        params: { path: { id: rallyId, stampId } },
        body: { paused },
      }),
    )
  }

  /** Pause/resume a stall from the list, updating the row's count of open stalls without
   *  a reload. */
  async function setStampPausedInList(
    rallyId: number,
    stampId: number,
    paused: boolean,
  ): Promise<void> {
    try {
      await setPaused(rallyId, stampId, paused)
      const st = cardStamps.value[rallyId]?.find((s) => s.id === stampId)
      if (st) {
        st.paused = paused
      }
      const r = rallies.value.find((rr) => rr.id === rallyId)
      if (r) {
        r.activeStampCount = Math.max(0, r.activeStampCount + (paused ? -1 : 1))
      }
      ui.notify(paused ? 'Stall paused' : 'Stall resumed', 'success')
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    }
  }

  /** Pause/resume a single stamp on the selected rally (live availability toggle). */
  async function setStampPaused(stampId: number, paused: boolean): Promise<void> {
    if (!selectedRally.value) {
      return
    }
    try {
      await setPaused(selectedRally.value.id, stampId, paused)
      const st = selectedRally.value.stamps.find((s) => s.id === stampId)
      if (st) {
        st.paused = paused
      }
      ui.notify(paused ? 'Stall paused' : 'Stall resumed', 'success')
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    }
  }

  // -- Admin: participant cards ---------------------------------------------
  async function createCard(): Promise<void> {
    if (!selectedRally.value) {
      return
    }
    const name = cardAdd.value.participantName.trim()
    if (!name) {
      ui.notify('Character name is required', 'error')
      return
    }
    creatingCard.value = true
    try {
      const card = await unwrap(
        api.POST('/stamp-rallies/{id}/cards', {
          params: { path: { id: selectedRally.value.id } },
          body: { participantName: name, world: cardAdd.value.world },
        }),
      )
      let copied = false
      try {
        await navigator.clipboard.writeText(cardLinkUrl(card))
        copied = true
      } catch {
        /* clipboard blocked - the per-row copy button still works */
      }
      ui.notify(
        copied ? 'Card link created and copied to clipboard' : 'Card link created',
        'success',
      )
      cardAdd.value = { participantName: '', world: '' }
      await loadRallyDetail(selectedRally.value.id)
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    } finally {
      creatingCard.value = false
    }
  }

  async function deleteCard(card: StampRallyCard): Promise<void> {
    if (!selectedRally.value) {
      return
    }
    if (
      !(await ui.confirm(
        `Delete the card for ${participantLabel(card.participantName, card.world)}? Their stamp record is removed.`,
        {
          title: 'Delete card',
          confirmText: 'Delete',
        },
      ))
    ) {
      return
    }
    try {
      await unwrap(
        api.DELETE('/stamp-rallies/{id}/cards/{cardId}', {
          params: { path: { id: selectedRally.value.id, cardId: card.id } },
        }),
      )
      rallyCards.value = rallyCards.value.filter((c) => c.id !== card.id)
      ui.notify('Card deleted', 'info')
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    }
  }

  /** A participant card's full public link (origin + tokenized path). */
  function cardLinkUrl(card: StampRallyCard): string {
    return `${window.location.origin}/stamp-card/${card.token}`
  }

  /**
   * Copies a link to the clipboard, falling back to showing it in a toast when
   * the clipboard is unavailable (an insecure origin, or a browser that refuses
   * without a user gesture) - the participant can still read and copy it by hand
   * rather than being told nothing happened.
   */
  async function copyLink(url: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(url)
      ui.notify('Link copied to clipboard', 'success')
    } catch {
      ui.notify(url, 'info')
    }
  }

  async function copyCardLink(card: StampRallyCard): Promise<void> {
    await copyLink(cardLinkUrl(card))
  }

  // -- Public: self-service sign-up + link lookup ----------------------------
  //
  // The tokens the server hands back are turned into links here rather than by
  // each view, so the participant-facing URLs are built in exactly one place (the
  // same shape cardLinkUrl produces for the admin card list).

  /** Rallies currently open to public sign-up (empty until loadSignupRallies). */
  const signupRallies = ref<SignupRally[]>([])
  const signupLoading = ref(false)
  /** The result of a successful sign-up, held so the view can show the links. */
  const signupResult = ref<StampSignup | null>(null)
  /** Lookup results; null = no search run yet, [] = searched and found nothing. */
  const lookupResults = ref<StampLookupEntry[] | null>(null)
  const lookupLoading = ref(false)

  /** A stamp card's public link for a bare token. */
  function stampCardUrl(token: string): string {
    return `${window.location.origin}/stamp-card/${token}`
  }

  /** A garapon drawing link for a bare token. */
  function garaponUrl(token: string): string {
    return `${window.location.origin}/garapon/${token}`
  }

  async function loadSignupRallies(): Promise<void> {
    signupLoading.value = true
    try {
      signupRallies.value = (await unwrap(api.GET('/stamp-rallies/public'))).rallies
    } catch {
      signupRallies.value = []
    } finally {
      signupLoading.value = false
    }
  }

  /**
   * Signs the participant up for a rally. Returns true on success, leaving the
   * issued tokens in signupResult. A duplicate name comes back as a 409 whose
   * message names the fix (the lookup page), so it is surfaced verbatim rather
   * than replaced with a generic failure.
   */
  async function signUp(
    rallyId: number,
    name: string,
    world: string,
    turnstileToken = '',
  ): Promise<boolean> {
    if (submitting.value) {
      return false
    }
    const trimmed = name.trim()
    if (!trimmed) {
      ui.notify('Enter your character name', 'error')
      return false
    }
    // Both halves are required: the world is what tells two players who share a
    // character name apart, here and in every other system that records one.
    const trimmedWorld = world.trim()
    if (!trimmedWorld) {
      ui.notify('Pick your home world', 'error')
      return false
    }
    submitting.value = true
    try {
      const issued = await unwrap(
        api.POST('/stamp-rallies/{id}/sign-up', {
          params: { path: { id: rallyId } },
          body: {
            characterName: trimmed,
            world: trimmedWorld,
            turnstileToken: turnstileToken || undefined,
          },
        }),
      )
      signupResult.value = issued
      // The only moment the drawing token exists client-side: no name-keyed lookup
      // returns it, because a draw is irreversible and a character name is public.
      // Saving it here is what lets this browser show the link again later.
      saveRallySignup({
        rallyId,
        rallyTitle: issued.rallyTitle,
        name: issued.participantName,
        world: issued.world,
        cardToken: issued.cardToken,
        garaponToken: issued.garaponToken || undefined,
        garaponTitle: issued.garaponTitle || undefined,
      })
      return true
    } catch (e) {
      ui.notify((e as Error).message, 'error')
      return false
    } finally {
      submitting.value = false
    }
  }

  /** The cards held under the whole name and world, for the lookup page and the dashboard. */
  function lookUpCards(name: string, world: string) {
    return unwrap(
      api.POST('/stamp-cards/lookup', { body: { characterName: name, world: world || undefined } }),
    )
  }

  /** Looks up a participant's links by the exact name they signed up with. */
  async function lookupLinks(name: string, world: string): Promise<void> {
    const trimmed = name.trim()
    if (!trimmed) {
      ui.notify('Enter the name you signed up with', 'error')
      return
    }
    lookupLoading.value = true
    try {
      lookupResults.value = (await lookUpCards(trimmed, world.trim())).entries
    } catch (e) {
      ui.notify((e as Error).message, 'error')
      lookupResults.value = null
    } finally {
      lookupLoading.value = false
    }
  }

  function resetSignup(): void {
    signupResult.value = null
  }

  function resetLookup(): void {
    lookupResults.value = null
  }

  // -- Public: card view + collect ------------------------------------------
  function resetPublic(): void {
    publicCard.value = null
    lastCollectedId.value = null
  }

  /**
   * Shows a card loaded by someone else - the festival dashboard, which reads it
   * as part of the participant's whole standing - through the same state the card
   * page uses, so the one panel renders both.
   */
  function showPublic(card: PublicStampCard): void {
    publicCard.value = card
  }

  async function loadByToken(token: string): Promise<boolean> {
    resetPublic()
    publicLoading.value = true
    try {
      publicCard.value = await unwrap(
        api.GET('/stamp-cards/{token}', { params: { path: { token } } }),
      )
      return true
    } catch {
      return false
    } finally {
      publicLoading.value = false
    }
  }

  /** Submits a stamp password. Returns true on a successful collection. */
  async function submitPassword(token: string, password: string): Promise<boolean> {
    if (submitting.value) {
      return false
    }
    const pw = password.trim()
    if (!pw) {
      ui.notify('Enter a password', 'error')
      return false
    }
    // A "counts" card can be finished with stalls left to visit, so completion is
    // announced only when this stamp is the one that finished it - otherwise every
    // later stamp re-congratulates the participant.
    const wasComplete = publicCard.value?.completed ?? false
    // A prize that requires all stamps is revealed after completion, by the last stamp.
    const revealedBefore = publicCard.value?.prizes.filter((p) => p.revealed).length ?? 0
    submitting.value = true
    try {
      const data = await unwrap(
        api.POST('/stamp-cards/{token}/stamp', {
          params: { path: { token } },
          body: { password: pw },
        }),
      )
      publicCard.value = data.card
      lastCollectedId.value = data.collectedStampId
      ui.notify('Stamp collected!', 'success')
      const more = data.card.prizes.filter((p) => p.revealed).length - revealedBefore
      if (data.card.completed && !wasComplete) {
        ui.notify('Card complete - your prizes are revealed below!', 'success')
      } else if (more > 0) {
        ui.notify(
          `Every stamp collected - ${more === 1 ? 'one more prize is' : `${more} more prizes are`} revealed below!`,
          'success',
        )
      }
      return true
    } catch (e) {
      ui.notify((e as Error).message, 'error')
      return false
    } finally {
      submitting.value = false
    }
  }

  return {
    // admin state
    rallies,
    selectedRally,
    rallyCards,
    rallyLogs,
    rallyForm,
    affiliates,
    festivalMaps,
    mapStalls,
    cardStamps,
    cardAdd,
    ralliesLoading,
    detailLoading,
    logsLoading,
    savingRally,
    creatingCard,
    // public state
    publicCard,
    publicLoading,
    submitting,
    lastCollectedId,
    // computed
    openRallies,
    drawsRemaining,
    cardProgress,
    // admin actions
    loadRallies,
    loadRallyDetail,
    loadRallyLogs,
    viewRally,
    loadFormSources,
    setFestivalMap,
    setStampStall,
    newRallyForm,
    openRallyForm,
    cancelRallyForm,
    addStamp,
    removeStamp,
    addPrize,
    removePrize,
    saveRally,
    deleteRally,
    setRallyClosed,
    loadCardStamps,
    dropCardStamps,
    refreshLoadedCardStamps,
    setStampPausedInList,
    setStampPaused,
    createCard,
    deleteCard,
    cardLinkUrl,
    copyLink,
    copyCardLink,
    // public actions
    resetPublic,
    showPublic,
    loadByToken,
    submitPassword,
    // public self-service sign-up + lookup
    signupRallies,
    signupLoading,
    signupResult,
    lookupResults,
    lookupLoading,
    stampCardUrl,
    garaponUrl,
    loadSignupRallies,
    signUp,
    lookupLinks,
    lookUpCards,
    resetSignup,
    resetLookup,
  }
})
