/**
 * Festival Map store: admin management (a floor plan with stalls placed on the
 * base image, plus its publish status) and the public read side (the published
 * maps and one map's interactive view).
 *
 * An event owning positioned sub-entities, authored in a visual editor. A map is
 * published rather than opened/closed, and its public side is a browsable page
 * rather than a per-participant token.
 */
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import {
  api,
  unwrap,
  type Affiliate,
  type EventTime,
  type EventTimeInput,
  type FestivalMap,
  type FestivalMapInput,
  type Placement,
  type PublicFestivalMap,
  type PublicFestivalMapSummary,
} from '@/api/client'
import type {
  EventTimeForm,
  FestivalMapForm,
  FestivalMapStatus,
  FestivalStallForm,
  FestivalStallOccupantForm,
  StallShape,
  StallType,
} from '@/types/api'
import { isCircle, stallTypeMeta } from '@/lib/festivalmap'
import { nextUid } from '@/lib/uid'
import { withLoading } from '@/lib/withLoading'
import { useUiStore } from './ui'

/**
 * A fresh placement for a new stall: centered, modest size, no rotation. A CIRCLE
 * starts narrower because its height follows its width on screen (see
 * `stallStyle`), so an 8%-wide disc on a wide floor plan is already about as tall
 * as a 13%-tall rectangle - at the rectangle's 14% it would dominate the map.
 */
function defaultPlacement(shape: StallShape): Placement {
  return isCircle(shape)
    ? { x: 46, y: 44, width: 8, height: 8, rotation: 0 }
    : { x: 43, y: 44, width: 14, height: 8, rotation: 0 }
}

/** A blank occupant of the given type - the business standing in a pitch. */
export function blankOccupant(type: StallType): FestivalStallOccupantForm {
  return {
    id: 0,
    affiliateId: null,
    title: '',
    description: '',
    eventCarrd: '',
    stallType: type,
    typeLabel: '',
    times: [],
    hideAffiliate: false,
    _uid: nextUid(),
  }
}

/**
 * A blank pitch of the given type, pre-shaped the way that type is usually drawn
 * and holding one occupant - the common case, a booth that keeps the same
 * business all festival. More occupants are added when it changes hands by day.
 */
function blankStall(type: StallType): FestivalStallForm {
  const meta = stallTypeMeta(type)
  return {
    id: 0,
    shape: meta.shape,
    // Left empty so the pitch follows its occupant's type color until someone
    // picks one - changing the type then still restyles it, which a copied
    // literal wouldn't.
    color: '',
    // Also empty: the selection halo falls back to the app's highlight until an
    // admin picks a color that reads against this pitch's fill.
    selectionColor: '',
    // Empty means white, which reads on most fills; an admin picks another where
    // it does not.
    textColor: '',
    placement: defaultPlacement(meta.shape),
    occupants: [blankOccupant(type)],
    _uid: nextUid(),
  }
}

/** A blank datetime range for the festival/stall time repeaters. */
export function blankEventTime(): EventTimeForm {
  return { label: '', start: '', end: '', _uid: nextUid() }
}

/** Stored ranges -> the form's rows, an end left out as ''. */
function timesToForm(times: EventTime[]): EventTimeForm[] {
  return times.map((t) => ({
    label: t.label,
    start: t.start,
    end: t.end ?? '',
    _uid: nextUid(),
  }))
}

/**
 * Form rows -> the ranges the API takes, dropping a row with no start (it says nothing)
 * and the client-only `_uid`. The form asks for a start where anything else is filled in.
 */
function timesToPayload(times: EventTimeForm[]): EventTimeInput[] {
  return times
    .filter((t) => t.start.trim())
    .map((t) => ({
      label: t.label.trim(),
      start: t.start,
      end: t.end || null,
    }))
}

/**
 * What an occupant still needs before the map can be saved; '' for nothing. Every one names
 * who runs it, since the map labels a stall by its affiliate and the venue is one in its own
 * right; with its affiliate hidden, a stall is named by its title alone.
 */
export function occupantNeeds(o: FestivalStallOccupantForm): '' | 'affiliate' | 'title' {
  if (o.affiliateId === null) {
    return 'affiliate'
  }
  return o.hideAffiliate && !o.title.trim() ? 'title' : ''
}

/**
 * The form for editing a map. It needs the whole map: a list row carries no pitches, and a
 * save replaces them all, so a form filled from a row would delete every pitch, with the
 * rally stamps and raffles pinned to them.
 */
function mapFormFrom(m: FestivalMap): FestivalMapForm {
  return {
    id: m.id,
    title: m.title,
    slug: m.slug,
    description: m.description,
    mapImage: m.mapImage,
    times: timesToForm(m.times),
    stalls: m.stalls.map((s) => ({
      id: s.id,
      shape: s.shape === 'circle' ? 'circle' : 'rect',
      color: s.color,
      selectionColor: s.selectionColor,
      textColor: s.textColor,
      placement: { ...s.placement },
      occupants: s.occupants.map((o) => ({
        id: o.id,
        affiliateId: o.affiliateId ?? null,
        title: o.title,
        description: o.description,
        eventCarrd: o.eventCarrd,
        stallType: o.stallType,
        typeLabel: o.typeLabel,
        times: timesToForm(o.times),
        hideAffiliate: o.hideAffiliate,
        _uid: nextUid(),
      })),
      _uid: nextUid(),
    })),
  }
}

/**
 * The create form seeded from a map: the same venue laid out again for next year's festival,
 * with every stall already in place.
 *
 * It drops what belonged to the run that already happened: every id (so saving makes a new
 * map), every date and hour, which would mark the new festival as long over, and the
 * shortcode, which names one map and still links the original.
 */
function copyMapFormFrom(m: FestivalMap): FestivalMapForm {
  const form = mapFormFrom(m)
  return {
    ...form,
    id: 0,
    title: `${m.title} (Copy)`,
    slug: '',
    times: [blankEventTime()],
    stalls: form.stalls.map((stall) => ({
      ...stall,
      id: 0,
      occupants: stall.occupants.map((occupant) => ({ ...occupant, id: 0, times: [] })),
    })),
  }
}

export const useFestivalMapsStore = defineStore('festivalMaps', () => {
  const ui = useUiStore()

  // -- Admin state ----------------------------------------------------------
  const maps = ref<FestivalMap[]>([])
  const selectedMap = ref<FestivalMap | null>(null)
  const mapForm = ref<FestivalMapForm | null>(null)
  /** Affiliates, for the per-stall operator select (null = Senpan Tea House). */
  const affiliates = ref<Affiliate[]>([])

  const mapsLoading = ref(false)
  const detailLoading = ref(false)
  const savingMap = ref(false)
  /** A Publish, Close or Reopen in flight. */
  const changing = ref(false)
  // Monotonic token guarding loadMapDetail against a last-write-wins race
  // (a slow earlier open overwriting a newer one). Only the latest applies.
  let detailSeq = 0

  // -- Public state ---------------------------------------------------------
  const publicMaps = ref<PublicFestivalMapSummary[]>([])
  const publicMap = ref<PublicFestivalMap | null>(null)
  const publicLoading = ref(false)

  // -- Computed -------------------------------------------------------------
  const publishedMaps = computed(() => maps.value.filter((m) => m.status === 'published'))

  // -- Admin: load ----------------------------------------------------------
  async function loadMaps(): Promise<void> {
    await withLoading(mapsLoading, async () => {
      maps.value = (await unwrap(api.GET('/festival-maps'))).maps
    })
  }

  async function loadMapDetail(id: number): Promise<void> {
    const reqId = ++detailSeq
    detailLoading.value = true
    try {
      const data = await unwrap(api.GET('/festival-maps/{id}', { params: { path: { id } } }))
      if (reqId !== detailSeq) {
        return // a newer load superseded this one
      }
      selectedMap.value = data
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

  /** Admin: open a map's detail view. */
  function viewMap(m: FestivalMap): void {
    selectedMap.value = m
    void loadMapDetail(m.id)
  }

  /** Loads the affiliates list for the per-stall operator select. */
  async function loadFormSources(): Promise<void> {
    try {
      affiliates.value = (await unwrap(api.GET('/affiliates'))).affiliates
    } catch {
      affiliates.value = []
    }
  }

  // -- Admin: form ----------------------------------------------------------
  function newMapForm(): void {
    mapForm.value = {
      id: 0,
      title: '',
      slug: '',
      description: '',
      mapImage: '',
      times: [blankEventTime()],
      stalls: [],
    }
    void loadFormSources()
  }

  /**
   * Fills the form from a map, or with `copy` a new one seeded from it; true once it is ready
   * to show. The whole map is read first (see mapFormFrom).
   */
  async function openMapForm(m: FestivalMap, copy = false): Promise<boolean> {
    try {
      const whole = await unwrap(api.GET('/festival-maps/{id}', { params: { path: { id: m.id } } }))
      mapForm.value = copy ? copyMapFormFrom(whole) : mapFormFrom(whole)
    } catch (e) {
      ui.notify((e as Error).message, 'error')
      return false
    }
    void loadFormSources()
    return true
  }

  function cancelMapForm(): void {
    mapForm.value = null
  }

  function addStall(type: StallType): FestivalStallForm | null {
    const f = mapForm.value
    if (!f) {
      return null
    }
    const stall = blankStall(type)
    f.stalls.push(stall)
    return stall
  }

  function removeStall(index: number): void {
    mapForm.value?.stalls.splice(index, 1)
  }

  /**
   * Adds another occupant to a pitch - the second business that stands there on a
   * different day. It starts as the same kind of thing the pitch already hosts,
   * since a booth that changes hands usually keeps doing roughly the same job.
   */
  function addOccupant(stallIndex: number): FestivalStallOccupantForm | null {
    const stall = mapForm.value?.stalls[stallIndex]
    if (!stall) {
      return null
    }
    const occupant = blankOccupant(stall.occupants[0]?.stallType ?? 'other')
    stall.occupants.push(occupant)
    return occupant
  }

  /**
   * Removes one occupant from a pitch. The last one is kept: a pitch with nobody
   * in it is a colored box the server drops on save, so the form never lets you
   * arrive there by accident.
   */
  function removeOccupant(stallIndex: number, occupantIndex: number): void {
    const stall = mapForm.value?.stalls[stallIndex]
    if (!stall || stall.occupants.length <= 1) {
      return
    }
    stall.occupants.splice(occupantIndex, 1)
  }

  /** Saves the form; true once the map is saved. */
  async function saveMap(): Promise<boolean> {
    const f = mapForm.value
    if (!f) {
      return false
    }
    if (!f.title.trim()) {
      ui.notify('Title is required', 'error')
      return false
    }
    const bad = f.stalls.find((stall) => stall.occupants.some(occupantNeeds))
    if (bad) {
      const place = f.stalls.indexOf(bad) + 1
      ui.notify(
        bad.occupants.some((o) => occupantNeeds(o) === 'affiliate')
          ? `Stall ${place} needs an affiliate`
          : `Stall ${place} hides its affiliate, so it needs a title`,
        'error',
      )
      return false
    }
    savingMap.value = true
    try {
      // Spread each pitch and occupant rather than listing their fields, so a field
      // the editor gains is sent without anyone remembering to add it here. Only the
      // client-only `_uid` and the datetime shapes need handling.
      const body: FestivalMapInput = {
        title: f.title,
        slug: f.slug,
        description: f.description,
        mapImage: f.mapImage,
        times: timesToPayload(f.times),
        stalls: f.stalls.map(({ _uid, occupants, ...stall }) => ({
          ...stall,
          occupants: occupants.map(({ _uid: _occupantUid, times, ...occupant }) => ({
            ...occupant,
            times: timesToPayload(times),
          })),
        })),
      }
      const saved = f.id
        ? await unwrap(api.PUT('/festival-maps/{id}', { params: { path: { id: f.id } }, body }))
        : await unwrap(api.POST('/festival-maps', { body }))
      ui.notify(f.id ? 'Festival map updated' : 'Festival map created', 'success')
      mapForm.value = null
      if (selectedMap.value?.id === saved.id) {
        selectedMap.value = saved
      }
      await loadMaps()
      return true
    } catch (e) {
      ui.notify((e as Error).message, 'error')
      return false
    } finally {
      savingMap.value = false
    }
  }

  /** Deletes a map after asking. */
  async function deleteMap(m: FestivalMap): Promise<void> {
    if (
      !(await ui.confirm(
        `Delete "${m.title}" and all its stalls? A stamp rally linked to it is kept, but its stamps lose their stall.`,
        { title: 'Delete festival map', confirmText: 'Delete', danger: true },
      ))
    ) {
      return
    }
    try {
      await unwrap(api.DELETE('/festival-maps/{id}', { params: { path: { id: m.id } } }))
      maps.value = maps.value.filter((x) => x.id !== m.id)
      if (selectedMap.value?.id === m.id) {
        selectedMap.value = null
      }
      ui.notify('Festival map deleted', 'info')
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    }
  }

  /** Publishes a map, or takes it back to in progress; Close and Reopen are below. */
  async function setStatus(m: FestivalMap, status: FestivalMapStatus): Promise<void> {
    if (changing.value) {
      return
    }
    changing.value = true
    const reopening = m.status === 'closed'
    try {
      await unwrap(
        api.PATCH('/festival-maps/{id}', { params: { path: { id: m.id } }, body: { status } }),
      )
      for (const shown of [selectedMap.value, maps.value.find((x) => x.id === m.id)]) {
        if (shown?.id === m.id) {
          shown.status = status
        }
      }
      const said: Record<FestivalMapStatus, string> = {
        in_progress: reopening ? 'Festival map reopened' : 'Festival map moved back to in progress',
        published: 'Festival map published',
        closed: 'Festival map closed',
      }
      ui.notify(said[status], 'success')
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    } finally {
      changing.value = false
    }
  }

  /** Closes a map after asking, or reopens it: in progress, to be published again. */
  async function setMapClosed(m: FestivalMap, closed: boolean): Promise<void> {
    if (
      closed &&
      !(await ui.confirm(
        `Close "${m.title}"? It leaves the public pages until it is reopened and published again.`,
        { title: 'Close festival map', confirmText: 'Close' },
      ))
    ) {
      return
    }
    await setStatus(m, closed ? 'closed' : 'in_progress')
  }

  // -- Public ---------------------------------------------------------------
  async function loadPublicMaps(): Promise<void> {
    publicLoading.value = true
    try {
      publicMaps.value = (await unwrap(api.GET('/festival-maps/public'))).maps
    } catch {
      publicMaps.value = []
    } finally {
      publicLoading.value = false
    }
  }

  /**
   * Loads one published map by its shortcode OR its numeric id - the server
   * resolves either, so a link posted before a shortcode existed still works.
   * Returns false when the map isn't public (or is gone).
   */
  async function loadPublicMap(idOrSlug: string): Promise<boolean> {
    publicMap.value = null
    publicLoading.value = true
    try {
      publicMap.value = await unwrap(
        api.GET('/festival-maps/public/{idOrSlug}', { params: { path: { idOrSlug } } }),
      )
      return true
    } catch {
      return false
    } finally {
      publicLoading.value = false
    }
  }

  /**
   * The path segment a map is linked by, as the server decides it (the shortcode
   * when it has one, else the id), so the admin's "copy public link", the public
   * list and the map page can't disagree about a map's URL.
   */
  function mapPath(m: { publicPath: string }): string {
    return m.publicPath
  }

  return {
    // admin state
    maps,
    selectedMap,
    mapForm,
    affiliates,
    mapsLoading,
    detailLoading,
    savingMap,
    changing,
    // public state
    publicMaps,
    publicMap,
    publicLoading,
    // computed
    publishedMaps,
    // admin actions
    loadMaps,
    loadMapDetail,
    viewMap,
    loadFormSources,
    newMapForm,
    openMapForm,
    cancelMapForm,
    addStall,
    removeStall,
    addOccupant,
    removeOccupant,
    saveMap,
    deleteMap,
    setStatus,
    setMapClosed,
    // public actions
    loadPublicMaps,
    loadPublicMap,
    mapPath,
  }
})
