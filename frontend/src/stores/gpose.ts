/**
 * Gpose booths store: the Gpose Booth page's booths, their sign-ups and the site's
 * gpose types, and the public side - one booth as a visitor sees it, signing up, and
 * a visitor's own sign-ups. Staff upload a completed sign-up's gpose, which the visitor
 * downloads for a day.
 *
 * A basic booth takes sign-ups in order up to its limit, then a waitlist; a timeslot
 * booth books start times inside its open times. The server decides where every
 * sign-up lands and which times are free: the page shows what it answers.
 */
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import {
  api,
  unwrap,
  type FestivalMap,
  type FestivalStallOccupant,
  type GposeBooth,
  type GposeBoothInput,
  type GposeSignup,
  type GposeSignupChange,
  type GposeType,
  type PublicGposeBooth,
  type PublicGposeSignup,
} from '@/api/client'
import { loadFestivalMaps, loadFestivalStalls } from '@/lib/festivalSources'
import { apiUpload } from '@/lib/api'
import { datetimeLocalToUtc, utcToDatetimeLocal } from '@/lib/datetime'
import { saveGposeSignup } from '@/lib/signups'
import { useUiStore } from './ui'

export type GposeMode = 'basic' | 'timeslot'

/** One type a booth offers, as the form edits it. */
export interface GposeBoothTypeForm {
  typeId: number
  price: number
  minutes: number
}

/** One open time, as `datetime-local` values in this admin's wall clock. */
export interface GposeWindowForm {
  startAt: string
  endAt: string
}

/** The most example gposes a booth shows (the server's gpose.MaxExamples). */
export const GPOSE_MAX_EXAMPLES = 12

/** The admin form model for a booth (id 0 = new). */
export interface GposeBoothForm {
  id: number
  title: string
  description: string
  mode: GposeMode
  maxSignups: number
  maxWaitlist: number
  perPerson: number
  slotStep: number
  types: GposeBoothTypeForm[]
  windows: GposeWindowForm[]
  /** When visitors may sign up, as `datetime-local` values ('' = no limit that end). */
  availableFrom: string
  availableTo: string
  festivalMapId: number | null
  occupantId: number | null
  /** The example gposes it shows: image library paths, in order. */
  examples: string[]
  /** Who takes the gposes, named to visitors (Yao Shi when left blank). */
  gposerName: string
  /** What a visitor is told when it is their turn (Markdown; '' for nothing). */
  turnDetails: string
  /** The Discord webhook each uploaded gpose is posted to ('' for none). */
  webhookUrl: string
}

/** What a visitor's sign-up sends. */
export interface GposeSignUpRequest {
  characterName: string
  world: string
  typeId: number
  slotStart?: string
  waitlist?: boolean
  turnstileToken?: string
}

/** Who takes the gposes when a booth names nobody else, as the server has it. */
export const GPOSER_NAME = 'Yao Shi'

/** A blank booth: basic, one place per person. */
export function emptyGposeBoothForm(): GposeBoothForm {
  return {
    id: 0,
    title: '',
    description: '',
    mode: 'basic',
    maxSignups: 10,
    maxWaitlist: 0,
    perPerson: 1,
    slotStep: 15,
    types: [],
    windows: [],
    availableFrom: '',
    availableTo: '',
    festivalMapId: null,
    occupantId: null,
    examples: [],
    gposerName: GPOSER_NAME,
    turnDetails: '',
    webhookUrl: '',
  }
}

/** The form for an existing booth. */
export function gposeBoothForm(b: GposeBooth): GposeBoothForm {
  return {
    id: b.id,
    title: b.title,
    description: b.description,
    mode: b.mode,
    maxSignups: b.mode === 'basic' ? b.maxSignups : 10,
    maxWaitlist: b.maxWaitlist,
    perPerson: b.perPerson,
    slotStep: b.slotStep,
    types: b.types.map((t) => ({ typeId: t.typeId, price: t.price, minutes: t.minutes || 15 })),
    windows: b.windows.map((w) => ({
      startAt: utcToDatetimeLocal(w.startAt),
      endAt: utcToDatetimeLocal(w.endAt),
    })),
    availableFrom: utcToDatetimeLocal(b.availableFrom),
    availableTo: utcToDatetimeLocal(b.availableTo),
    festivalMapId: b.festivalMapId,
    occupantId: b.occupantId,
    examples: [...b.examples],
    gposerName: b.gposerName,
    turnDetails: b.turnDetails,
    webhookUrl: b.webhookUrl,
  }
}

/**
 * A new booth's form seeded from an existing one: its wording, mode, limits, the types
 * it offers at their prices and lengths, its example gposes (pictures from the
 * library, which any booth may show) and the Discord channel its gposes go to, with a
 * new id and "(Copy)" on the title. A copy
 * is almost always next festival's, so its dates are dropped - its sign-up window and
 * its open times (a timeslot copy needs its own) - and so is its festival link, which
 * would file it under the finished one.
 */
export function copyGposeBoothForm(b: GposeBooth): GposeBoothForm {
  return {
    ...gposeBoothForm(b),
    id: 0,
    title: `${b.title} (Copy)`,
    windows: [],
    availableFrom: '',
    availableTo: '',
    festivalMapId: null,
    occupantId: null,
  }
}

/** The form as the save sends it. */
export function gposeBoothInput(f: GposeBoothForm): GposeBoothInput {
  const timeslot = f.mode === 'timeslot'
  return {
    title: f.title.trim(),
    description: f.description,
    mode: f.mode,
    maxSignups: timeslot ? 0 : Math.max(1, Math.round(f.maxSignups || 0)),
    maxWaitlist: Math.max(0, Math.round(f.maxWaitlist || 0)),
    perPerson: Math.max(1, Math.round(f.perPerson || 0)),
    slotStep: Math.round(f.slotStep || 0),
    types: f.types.map((t) => ({
      typeId: t.typeId,
      price: Math.max(0, Math.round(t.price || 0)),
      minutes: timeslot ? Math.round(t.minutes || 0) : 0,
    })),
    windows: timeslot
      ? f.windows.map((w) => ({
          startAt: datetimeLocalToUtc(w.startAt),
          endAt: datetimeLocalToUtc(w.endAt),
        }))
      : [],
    availableFrom: datetimeLocalToUtc(f.availableFrom) || null,
    availableTo: datetimeLocalToUtc(f.availableTo) || null,
    examples: [...f.examples],
    gposerName: f.gposerName.trim() || GPOSER_NAME,
    turnDetails: f.turnDetails.trim(),
    webhookUrl: f.webhookUrl.trim(),
    festivalMapId: f.festivalMapId,
    occupantId: f.festivalMapId ? f.occupantId : null,
  }
}

/** A gil price as a label, or '' for none. */
export function gposePriceLabel(price: number): string {
  return price > 0 ? `${price.toLocaleString()} gil` : ''
}

/** A shoot's time as weekday, day and clock in the reader's zone. */
export function formatGposeTime(at: string | null | undefined): string {
  if (!at) {
    return ''
  }
  const d = new Date(at)
  if (Number.isNaN(d.getTime())) {
    return ''
  }
  return d.toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

/** Just the clock of a time, for the end of a slot on the same day. */
export function formatGposeClock(at: string | null | undefined): string {
  if (!at) {
    return ''
  }
  const d = new Date(at)
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}

/** A slot as "Sat, Aug 1, 6:00 PM - 6:15 PM". */
export function formatGposeSlot(
  start: string | null | undefined,
  end: string | null | undefined,
): string {
  const from = formatGposeTime(start)
  return from && end ? `${from} - ${formatGposeClock(end)}` : from
}

/** Where a sign-up stands, in words. */
export function gposeStanding(s: PublicGposeSignup | GposeSignup): string {
  switch (s.status) {
    case 'completed':
      return 'Done'
    case 'no_show':
      return 'Missed'
    case 'canceled':
      return 'Canceled'
  }
  if (s.waitlisted) {
    return `Waitlist #${s.position}`
  }
  if (s.slotStart) {
    return formatGposeSlot(s.slotStart, s.slotEnd)
  }
  return `#${s.position} in line`
}

export const useGposeStore = defineStore('gpose', () => {
  const ui = useUiStore()

  // -- Types ----------------------------------------------------------------------

  const types = ref<GposeType[]>([])
  const typesLoading = ref(false)

  async function loadTypes(): Promise<void> {
    typesLoading.value = true
    try {
      types.value = (await unwrap(api.GET('/gpose-types'))).types
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    } finally {
      typesLoading.value = false
    }
  }

  async function createType(name: string): Promise<boolean> {
    if (!name.trim()) {
      return false
    }
    try {
      await unwrap(api.POST('/gpose-types', { body: { name: name.trim() } }))
      await loadTypes()
      return true
    } catch (e) {
      ui.notify((e as Error).message, 'error')
      return false
    }
  }

  async function renameType(id: number, name: string): Promise<boolean> {
    try {
      await unwrap(
        api.PUT('/gpose-types/{id}', { params: { path: { id } }, body: { name: name.trim() } }),
      )
      await loadTypes()
      return true
    } catch (e) {
      ui.notify((e as Error).message, 'error')
      return false
    }
  }

  async function deleteType(t: GposeType): Promise<void> {
    if (
      !(await ui.confirm(`Delete the ${t.name} type?`, {
        title: 'Delete gpose type',
        confirmText: 'Delete',
      }))
    ) {
      return
    }
    try {
      await unwrap(api.DELETE('/gpose-types/{id}', { params: { path: { id: t.id } } }))
      types.value = types.value.filter((x) => x.id !== t.id)
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    }
  }

  // -- Booths ---------------------------------------------------------------------

  const booths = ref<GposeBooth[]>([])
  const boothsLoading = ref(false)
  /** The booth open on its detail screen, with its types and open times. */
  const selectedBooth = ref<GposeBooth | null>(null)
  const signups = ref<GposeSignup[]>([])
  const signupsLoading = ref(false)
  /** The sign-up a change is being sent for, so its buttons wait. */
  const changing = ref<number | null>(null)
  /** Whether the gposer's away switch is being saved. */
  const gposerChanging = ref(false)
  const boothForm = ref<GposeBoothForm | null>(null)
  const saving = ref(false)
  const festivalMaps = ref<FestivalMap[]>([])
  const mapStalls = ref<FestivalStallOccupant[]>([])

  const openBooths = computed(() => booths.value.filter((b) => b.status === 'open'))
  const closedBooths = computed(() => booths.value.filter((b) => b.status !== 'open'))

  async function loadBooths(): Promise<void> {
    boothsLoading.value = true
    try {
      booths.value = (await unwrap(api.GET('/gpose-booths'))).booths
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    } finally {
      boothsLoading.value = false
    }
  }

  async function loadBoothDetail(id: number): Promise<void> {
    try {
      selectedBooth.value = await unwrap(
        api.GET('/gpose-booths/{id}', { params: { path: { id } } }),
      )
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    }
  }

  async function loadSignups(id: number): Promise<void> {
    signupsLoading.value = signups.value.length === 0
    try {
      signups.value = (
        await unwrap(api.GET('/gpose-booths/{id}/signups', { params: { path: { id } } }))
      ).signups
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    } finally {
      signupsLoading.value = false
    }
  }

  /** Opens a booth's detail screen. */
  async function viewBooth(b: GposeBooth): Promise<void> {
    selectedBooth.value = b
    signups.value = []
    await Promise.all([loadBoothDetail(b.id), loadSignups(b.id)])
  }

  function newBoothForm(): void {
    boothForm.value = emptyGposeBoothForm()
  }

  function editBoothForm(b: GposeBooth): void {
    boothForm.value = gposeBoothForm(b)
  }

  /** Opens the create form seeded from a booth (see copyGposeBoothForm). */
  function copyBoothForm(b: GposeBooth): void {
    boothForm.value = copyGposeBoothForm(b)
  }

  function cancelBoothForm(): void {
    boothForm.value = null
  }

  /** Saves the form; true once the booth is saved. */
  async function saveBooth(): Promise<boolean> {
    const f = boothForm.value
    if (!f || saving.value) {
      return false
    }
    saving.value = true
    try {
      const body = gposeBoothInput(f)
      const saved = f.id
        ? await unwrap(api.PUT('/gpose-booths/{id}', { params: { path: { id: f.id } }, body }))
        : await unwrap(api.POST('/gpose-booths', { body }))
      boothForm.value = null
      if (selectedBooth.value?.id === saved.id) {
        selectedBooth.value = saved
      }
      ui.notify(f.id ? 'Booth saved' : 'Booth created', 'success')
      await loadBooths()
      return true
    } catch (e) {
      ui.notify((e as Error).message, 'error')
      return false
    } finally {
      saving.value = false
    }
  }

  /** Closes (after asking) or reopens the booth open on its detail screen. */
  async function setBoothClosed(closed: boolean): Promise<void> {
    const b = selectedBooth.value
    if (!b) {
      return
    }
    if (
      closed &&
      !(await ui.confirm(
        `Close ${b.title}? It stops taking sign-ups and leaves the public pages.`,
        {
          title: 'Close booth',
          confirmText: 'Close',
        },
      ))
    ) {
      return
    }
    try {
      const params = { path: { id: b.id } }
      const saved = await unwrap(
        closed
          ? api.POST('/gpose-booths/{id}/close', { params })
          : api.POST('/gpose-booths/{id}/reopen', { params }),
      )
      if (selectedBooth.value?.id === saved.id) {
        selectedBooth.value = saved
      }
      ui.notify(closed ? 'Booth closed' : 'Booth reopened', 'success')
      await loadBooths()
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    }
  }

  /**
   * Marks the open booth's gposer away or back. Nothing else changes: sign-ups go on as
   * before, and visitors (the booth's page, the festival dashboard) are told gposes are
   * on hold until they're back.
   */
  async function setGposerAway(away: boolean): Promise<void> {
    const b = selectedBooth.value
    if (!b || gposerChanging.value) {
      return
    }
    gposerChanging.value = true
    try {
      const saved = await unwrap(
        api.PATCH('/gpose-booths/{id}', {
          params: { path: { id: b.id } },
          body: { gposerAway: away },
        }),
      )
      if (selectedBooth.value?.id === saved.id) {
        selectedBooth.value = saved
      }
      booths.value = booths.value.map((x) => (x.id === saved.id ? saved : x))
      ui.notify(
        away
          ? `${saved.gposerName} is marked away: visitors see gposes are on hold`
          : `${saved.gposerName} is back`,
        'success',
      )
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    } finally {
      gposerChanging.value = false
    }
  }

  /** Deletes a booth after asking; true once it is gone. */
  async function deleteBooth(id: number): Promise<boolean> {
    if (
      !(await ui.confirm('Delete this booth and all its sign-ups?', {
        title: 'Delete booth',
        confirmText: 'Delete',
      }))
    ) {
      return false
    }
    try {
      await unwrap(api.DELETE('/gpose-booths/{id}', { params: { path: { id } } }))
      booths.value = booths.value.filter((b) => b.id !== id)
      if (selectedBooth.value?.id === id) {
        selectedBooth.value = null
      }
      ui.notify('Booth deleted', 'info')
      return true
    } catch (e) {
      ui.notify((e as Error).message, 'error')
      return false
    }
  }

  /** Loads the festivals (and the linked one's stalls) for the form's pickers. */
  async function loadFormSources(): Promise<void> {
    if (!types.value.length) {
      await loadTypes()
    }
    festivalMaps.value = await loadFestivalMaps()
    await loadMapStalls(boothForm.value?.festivalMapId ?? null)
  }

  async function loadMapStalls(mapId: number | null): Promise<void> {
    mapStalls.value = await loadFestivalStalls(mapId)
  }

  /** Files the form's booth under a festival (or none); its stall belongs to the old one. */
  async function setFestivalMap(mapId: number | null): Promise<void> {
    const f = boothForm.value
    if (!f || f.festivalMapId === mapId) {
      return
    }
    f.festivalMapId = mapId
    f.occupantId = null
    await loadMapStalls(mapId)
  }

  // -- Sign-ups, as staff work them ------------------------------------------------

  function replaceSignup(s: GposeSignup): void {
    signups.value = signups.value.map((x) => (x.id === s.id ? s : x))
  }

  /** Sends a change to a sign-up and reads the list again: one change can move others. */
  async function changeSignup(s: GposeSignup, change: GposeSignupChange): Promise<boolean> {
    if (changing.value !== null) {
      return false
    }
    changing.value = s.id
    try {
      const saved = await unwrap(
        api.PATCH('/gpose-booths/{id}/signups/{signupId}', {
          params: { path: { id: s.boothId, signupId: s.id } },
          body: change,
        }),
      )
      replaceSignup(saved)
      await loadSignups(s.boothId)
      return true
    } catch (e) {
      ui.notify((e as Error).message, 'error')
      await loadSignups(s.boothId)
      return false
    } finally {
      changing.value = null
    }
  }

  /**
   * Sets a sign-up's status. Marking someone in line at a basic booth a no-show or
   * canceled asks first whether to open their place back up: staff may be too busy for
   * another person, so answering no (or closing the question) leaves the place used.
   * A place kept this way can be freed later (freePlace).
   */
  async function setSignupStatus(s: GposeSignup, status: GposeSignup['status']): Promise<boolean> {
    const b = selectedBooth.value
    const holds = !s.waitlisted && (s.status === 'waiting' || s.status === 'completed')
    if (b?.mode === 'basic' && holds && (status === 'no_show' || status === 'canceled')) {
      const next = signups.value.some((x) => x.status === 'waiting' && x.waitlisted)
        ? ' The first person on the waitlist moves into it.'
        : ''
      const free = await ui.confirm(
        `Open ${s.characterName}'s place back up for someone else?${next} If you're too busy ` +
          'to take another person, keep it used: you can free it later from the Finished list.',
        {
          title: 'Free the place?',
          confirmText: 'Free the Place',
          cancelText: 'Keep It Used',
          danger: false,
        },
      )
      return changeSignup(s, { status, freePlace: free })
    }
    return changeSignup(s, { status })
  }

  /** Opens up a place kept by a no-show or a cancellation (see setSignupStatus). */
  async function freePlace(s: GposeSignup): Promise<void> {
    if (await changeSignup(s, { freePlace: true })) {
      ui.notify(`${s.characterName}'s place is free again`, 'success')
    }
  }

  /** Calls a person up: their dashboard and booth page alert them until they dismiss it. */
  async function callSignup(s: GposeSignup): Promise<void> {
    if (changing.value !== null) {
      return
    }
    changing.value = s.id
    try {
      replaceSignup(
        await unwrap(
          api.POST('/gpose-booths/{id}/signups/{signupId}/call', {
            params: { path: { id: s.boothId, signupId: s.id } },
          }),
        ),
      )
      ui.notify(`Called ${s.characterName}`, 'success')
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    } finally {
      changing.value = null
    }
  }

  async function deleteSignup(s: GposeSignup): Promise<void> {
    if (
      !(await ui.confirm(`Delete ${s.characterName}'s sign-up? This can't be undone.`, {
        title: 'Delete sign-up',
        confirmText: 'Delete',
      }))
    ) {
      return
    }
    try {
      await unwrap(
        api.DELETE('/gpose-booths/{id}/signups/{signupId}', {
          params: { path: { id: s.boothId, signupId: s.id } },
        }),
      )
      await loadSignups(s.boothId)
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    }
  }

  // -- Gposes ------------------------------------------------------------------------

  /** The sign-up a gpose is being uploaded for, and how much of it is sent (0-100). */
  const photoUploading = ref<number | null>(null)
  const photoProgress = ref(0)

  /**
   * Uploads the gpose for a completed sign-up, replacing one it had: the visitor can
   * view and download it for a day, and a booth with a webhook posts it to Discord.
   * True once it is saved, whether or not the post worked.
   */
  async function uploadPhoto(s: GposeSignup, file: File): Promise<boolean> {
    if (photoUploading.value !== null) {
      return false
    }
    photoUploading.value = s.id
    photoProgress.value = 0
    try {
      const form = new FormData()
      form.append('image', file)
      const saved = await apiUpload<GposeSignup>(
        `gpose-booths/${s.boothId}/signups/${s.id}/photo`,
        form,
        {
          onProgress: (p) => (photoProgress.value = p),
        },
      )
      replaceSignup(saved)
      if (
        selectedBooth.value?.id === s.boothId &&
        selectedBooth.value.webhookUrl &&
        !saved.photoPosted
      ) {
        ui.notify(
          `Gpose sent to ${s.characterName}, but it couldn't be posted to Discord. Post it again from its row.`,
          'error',
        )
      } else {
        ui.notify(`Gpose sent to ${s.characterName}`, 'success')
      }
      return true
    } catch (e) {
      ui.notify((e as Error).message, 'error')
      return false
    } finally {
      photoUploading.value = null
    }
  }

  /** The sign-up whose gpose is being posted to Discord. */
  const photoPosting = ref<number | null>(null)

  /** Posts a sign-up's gpose to its booth's Discord webhook, when the upload's post failed. */
  async function postPhoto(s: GposeSignup): Promise<void> {
    if (photoPosting.value !== null) {
      return
    }
    photoPosting.value = s.id
    try {
      replaceSignup(
        await unwrap(
          api.POST('/gpose-booths/{id}/signups/{signupId}/photo/post', {
            params: { path: { id: s.boothId, signupId: s.id } },
          }),
        ),
      )
      ui.notify(`${s.characterName}'s gpose posted to Discord`, 'success')
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    } finally {
      photoPosting.value = null
    }
  }

  /** Deletes a sign-up's gpose after asking, before its day is over. */
  async function deletePhoto(s: GposeSignup): Promise<void> {
    if (
      !(await ui.confirm(`Delete ${s.characterName}'s gpose? They won't be able to download it.`, {
        title: 'Delete gpose',
        confirmText: 'Delete',
      }))
    ) {
      return
    }
    try {
      await unwrap(
        api.DELETE('/gpose-booths/{id}/signups/{signupId}/photo', {
          params: { path: { id: s.boothId, signupId: s.id } },
        }),
      )
      replaceSignup({ ...s, photoUrl: '', photoExpiresAt: null, photoPosted: false })
      ui.notify('Gpose deleted', 'info')
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    }
  }

  // -- The public side -------------------------------------------------------------

  const publicBooths = ref<PublicGposeBooth[]>([])
  const publicBooth = ref<PublicGposeBooth | null>(null)
  const publicLoading = ref(false)
  const publicNotFound = ref(false)
  /** The visitor's own sign-ups at the booth open publicly. */
  const mySignups = ref<PublicGposeSignup[]>([])
  const signingUp = ref(false)

  async function loadPublicBooths(): Promise<void> {
    publicLoading.value = true
    try {
      publicBooths.value = (await unwrap(api.GET('/gpose-booths/public'))).booths
    } catch {
      publicBooths.value = []
    } finally {
      publicLoading.value = false
    }
  }

  /** Reads one open booth for its page; quiet when `silent` (a background refresh). */
  async function loadPublicBooth(id: number, silent = false): Promise<void> {
    if (!silent) {
      publicLoading.value = true
      publicNotFound.value = false
    }
    try {
      publicBooth.value = await unwrap(
        api.GET('/gpose-booths/{id}/public', { params: { path: { id } } }),
      )
    } catch {
      if (!silent) {
        publicBooth.value = null
        publicNotFound.value = true
      }
    } finally {
      publicLoading.value = false
    }
  }

  /** A visitor's own sign-ups at a booth, by their whole name and world. */
  async function lookUp(
    boothId: number,
    name: string,
    world: string,
  ): Promise<PublicGposeSignup[] | null> {
    if (!name.trim() || !world.trim()) {
      return []
    }
    try {
      return (
        await unwrap(
          api.POST('/gpose-booths/{id}/lookup', {
            params: { path: { id: boothId } },
            body: { characterName: name.trim(), world: world.trim() },
          }),
        )
      ).signups
    } catch {
      return null
    }
  }

  /**
   * Signs the visitor up, remembering on this device the name it was made under so
   * the booth page finds it again. Answers the sign-up, or null when refused (the
   * reason is shown).
   */
  async function signUp(
    booth: { id: number; title: string },
    req: GposeSignUpRequest,
  ): Promise<PublicGposeSignup | null> {
    if (signingUp.value) {
      return null
    }
    signingUp.value = true
    try {
      const made = await unwrap(
        api.POST('/gpose-booths/{id}/sign-up', {
          params: { path: { id: booth.id } },
          body: {
            characterName: req.characterName.trim(),
            world: req.world.trim(),
            typeId: req.typeId,
            slotStart: req.waitlist ? undefined : req.slotStart,
            waitlist: req.waitlist || undefined,
            turnstileToken: req.turnstileToken || undefined,
          },
        }),
      )
      saveGposeSignup({
        boothId: booth.id,
        boothTitle: booth.title,
        name: req.characterName.trim(),
        world: req.world.trim(),
      })
      ui.notify(made.waitlisted ? "You're on the waitlist." : "You're signed up!", 'success')
      return made
    } catch (e) {
      ui.notify((e as Error).message, 'error')
      return null
    } finally {
      signingUp.value = false
    }
  }

  return {
    types,
    typesLoading,
    loadTypes,
    createType,
    renameType,
    deleteType,
    booths,
    boothsLoading,
    openBooths,
    closedBooths,
    selectedBooth,
    signups,
    signupsLoading,
    changing,
    boothForm,
    saving,
    festivalMaps,
    mapStalls,
    loadBooths,
    loadBoothDetail,
    loadSignups,
    viewBooth,
    newBoothForm,
    editBoothForm,
    copyBoothForm,
    cancelBoothForm,
    saveBooth,
    setBoothClosed,
    setGposerAway,
    setSignupStatus,
    freePlace,
    gposerChanging,
    deleteBooth,
    loadFormSources,
    setFestivalMap,
    changeSignup,
    callSignup,
    deleteSignup,
    photoUploading,
    photoProgress,
    uploadPhoto,
    photoPosting,
    postPhoto,
    deletePhoto,
    publicBooths,
    publicBooth,
    publicLoading,
    publicNotFound,
    mySignups,
    signingUp,
    loadPublicBooths,
    loadPublicBooth,
    lookUp,
    signUp,
  }
})
