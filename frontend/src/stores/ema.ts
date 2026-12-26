/**
 * Ema Plaques, admin side: the festival plaque boards (setup, windows and their
 * webhooks), the review queue for plaques designed on the site, and the artist's
 * requests, which are rows of the open board like any other plaque.
 *
 * Approving a site plaque is what posts it: the server sends it to the window's
 * Discord webhook with the image attached, records it as posted, and deletes the
 * stored image. The public side (submitting a plaque) lives with the festival
 * dashboard, which knows who the visitor is.
 */
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import {
  api,
  unwrap,
  type EmaBoard,
  type EmaBoardInput,
  type EmaPlaque,
  type FestivalMap,
  type FestivalStallOccupant,
} from '@/api/client'
import { apiUpload } from '@/lib/api'
import { loadFestivalMaps, loadFestivalStalls } from '@/lib/festivalSources'
import { nextUid } from '@/lib/uid'
import { withLoading } from '@/lib/withLoading'
import type { EmaBoardForm, EmaWindowForm } from '@/types/api'
import { useUiStore } from './ui'

/**
 * A new window row, starting where the last one ended so days follow on, and
 * taking the same number of artist requests.
 */
function blankWindow(after?: EmaWindowForm): EmaWindowForm {
  return {
    id: 0,
    label: '',
    startAt: after?.endAt ?? '',
    endAt: '',
    webhookUrl: '',
    artistLimit: after?.artistLimit ?? 0,
    _uid: nextUid(),
  }
}

/** What a board saved without a title is called, from before one was asked for. */
const UNTITLED = 'Ema Plaques'

/** A board with a title to show and to act on by name. */
function named(b: EmaBoard): EmaBoard {
  return b.title ? b : { ...b, title: UNTITLED }
}

/** The form for editing a board. */
export function emaBoardForm(b: EmaBoard): EmaBoardForm {
  return {
    id: b.id,
    festivalMapId: b.festivalMapId,
    occupantId: b.occupantId,
    title: b.title,
    templateImage: b.templateImage,
    instructions: b.instructions,
    discordLink: b.discordLink,
    allowSelf: b.allowSelf,
    allowSite: b.allowSite,
    allowArtist: b.allowArtist,
    artistName: b.artistName,
    windows: b.windows.map((w) => ({
      id: w.id,
      label: w.label,
      startAt: w.startAt,
      endAt: w.endAt,
      webhookUrl: w.webhookUrl,
      artistLimit: w.artistLimit,
      artistCount: w.artistCount,
      _uid: nextUid(),
    })),
  }
}

/**
 * A new board's form seeded from an existing one: its wording, template, the ways it
 * offers and its artist, and its days with their labels, webhooks and request limits,
 * with new ids and "(Copy)" on the title. A copy is almost always next festival's, so
 * the days' dates are dropped, and so are its festival and its stall: each festival has
 * one board, and the finished one already has this one. The board's whole record - its days with
 * their windows - has to be loaded first; a list row carries no days.
 */
export function copyEmaBoardForm(b: EmaBoard): EmaBoardForm {
  const f = emaBoardForm(b)
  return {
    ...f,
    id: 0,
    festivalMapId: null,
    occupantId: null,
    title: `${b.title || UNTITLED} (Copy)`,
    windows: f.windows.length
      ? f.windows.map((w) => ({
          id: 0,
          label: w.label,
          startAt: '',
          endAt: '',
          webhookUrl: w.webhookUrl,
          artistLimit: w.artistLimit,
          _uid: nextUid(),
        }))
      : [blankWindow()],
  }
}

function blankForm(): EmaBoardForm {
  return {
    id: 0,
    festivalMapId: null,
    occupantId: null,
    title: UNTITLED,
    templateImage: '',
    instructions: '',
    discordLink: '',
    allowSelf: true,
    allowSite: true,
    allowArtist: true,
    artistName: 'Tara',
    windows: [blankWindow()],
  }
}

export const useEmaStore = defineStore('ema', () => {
  const ui = useUiStore()

  const boards = ref<EmaBoard[]>([])
  const boardsLoading = ref(false)
  const selectedBoard = ref<EmaBoard | null>(null)
  const plaques = ref<EmaPlaque[]>([])
  const plaquesLoading = ref(false)
  const boardForm = ref<EmaBoardForm | null>(null)
  const saving = ref(false)
  /** The festivals the form's picker offers. */
  const festivals = ref<FestivalMap[]>([])
  /** The picked festival's stalls, for the form's Stall picker. */
  const mapStalls = ref<FestivalStallOccupant[]>([])
  /** Plaque ids with a review (approve/reject) in flight. */
  const reviewing = ref<Set<number>>(new Set())

  /** A finished plaque is on its way to Discord. */
  const postingRequest = ref(false)

  /**
   * What waits on staff across every board: site plaques to review and artist requests
   * to make (the sidebar count).
   */
  const waitingTotal = computed(() =>
    boards.value.reduce((n, b) => n + b.pendingCount + b.requestedCount, 0),
  )
  /** A Close, Reopen or artist switch in flight. */
  const changing = ref(false)

  /** What visitors asked the artist for on the open board, every day of it. */
  const artistRequests = computed(() => plaques.value.filter((p) => p.kind === 'artist'))

  const pendingPlaques = computed(() =>
    plaques.value.filter(
      (p) => p.kind === 'site' && (p.status === 'pending' || p.status === 'posting'),
    ),
  )

  async function loadBoards(): Promise<void> {
    await withLoading(boardsLoading, async () => {
      try {
        boards.value = (await unwrap(api.GET('/ema-boards'))).boards.map(named)
      } catch (e) {
        ui.notify((e as Error).message, 'error')
      }
    })
  }

  /** Whether a board's page is still the one open, asked again once a read has come back. */
  function isOpen(id: number): boolean {
    return selectedBoard.value?.id === id
  }

  /** Opens a board's page: what its row says at once, its days and plaques as they are read. */
  async function viewBoard(b: EmaBoard): Promise<void> {
    selectedBoard.value = b
    plaques.value = []
    const [whole] = await Promise.all([fetchBoard(b.id), loadPlaques(b.id)])
    if (whole && isOpen(b.id)) {
      selectedBoard.value = whole
    }
  }

  /** Reads one board with its days, or null (and says why) when it can't be read. */
  async function fetchBoard(id: number): Promise<EmaBoard | null> {
    try {
      return named(await unwrap(api.GET('/ema-boards/{id}', { params: { path: { id } } })))
    } catch (e) {
      ui.notify((e as Error).message, 'error')
      return null
    }
  }

  async function loadPlaques(id: number): Promise<void> {
    await withLoading(plaquesLoading, async () => {
      try {
        plaques.value = (
          await unwrap(api.GET('/ema-boards/{id}/plaques', { params: { path: { id } } }))
        ).plaques
      } catch (e) {
        ui.notify((e as Error).message, 'error')
      }
    })
  }

  /** What the form's Festival and Stall pickers offer, for the form just opened. */
  async function loadFormSources(): Promise<void> {
    mapStalls.value = []
    festivals.value = await loadFestivalMaps()
    mapStalls.value = await loadFestivalStalls(boardForm.value?.festivalMapId ?? null)
  }

  /** Files the form's board under a festival; its stall belonged to the old one. */
  async function setFestival(mapId: number | null): Promise<void> {
    const f = boardForm.value
    if (!f || f.festivalMapId === mapId) {
      return
    }
    f.festivalMapId = mapId
    f.occupantId = null
    mapStalls.value = await loadFestivalStalls(mapId)
  }

  // -- The board form -------------------------------------------------------------

  function newBoardForm(): void {
    boardForm.value = blankForm()
    void loadFormSources()
  }

  /**
   * Fills the form from a board, or with `copy` a new one seeded from it (see
   * copyEmaBoardForm); true once it is ready to show. The whole board is read first: a list
   * row carries no days, and a save replaces them all.
   */
  async function openBoardForm(b: EmaBoard, copy = false): Promise<boolean> {
    const whole = await fetchBoard(b.id)
    if (!whole) {
      return false
    }
    boardForm.value = copy ? copyEmaBoardForm(whole) : emaBoardForm(whole)
    void loadFormSources()
    return true
  }

  function cancelBoardForm(): void {
    boardForm.value = null
  }

  function addWindow(): void {
    const f = boardForm.value
    if (f) {
      f.windows.push(blankWindow(f.windows.at(-1)))
    }
  }

  function removeWindow(index: number): void {
    boardForm.value?.windows.splice(index, 1)
  }

  /** Saves the form; true once the board is saved. */
  async function saveBoard(): Promise<boolean> {
    const f = boardForm.value
    if (!f || saving.value) {
      return false
    }
    const body: EmaBoardInput = {
      festivalMapId: f.festivalMapId ?? 0,
      occupantId: f.occupantId,
      title: f.title,
      templateImage: f.templateImage,
      instructions: f.instructions,
      discordLink: f.discordLink,
      allowSelf: f.allowSelf,
      allowSite: f.allowSite,
      allowArtist: f.allowArtist,
      artistName: f.artistName,
      windows: f.windows.map((w) => ({
        id: w.id,
        label: w.label,
        startAt: w.startAt,
        endAt: w.endAt,
        webhookUrl: w.webhookUrl,
        artistLimit: w.artistLimit,
      })),
    }
    saving.value = true
    try {
      const saved = f.id
        ? await unwrap(api.PUT('/ema-boards/{id}', { params: { path: { id: f.id } }, body }))
        : await unwrap(api.POST('/ema-boards', { body }))
      ui.notify(f.id ? 'Plaque board saved' : 'Plaque board created', 'success')
      boardForm.value = null
      if (selectedBoard.value?.id === saved.id) {
        selectedBoard.value = named(saved)
        // Its days may have new names, which its plaques are listed by.
        void loadPlaques(saved.id)
      }
      await loadBoards()
      return true
    } catch (e) {
      ui.notify((e as Error).message, 'error')
      return false
    } finally {
      saving.value = false
    }
  }

  /** Takes a board the server answered with into the open board and the list. */
  function takeBoard(answer: EmaBoard): void {
    const changed = named(answer)
    if (selectedBoard.value?.id === changed.id) {
      selectedBoard.value = changed
    }
    // The list's rows carry no days; keep it that way.
    boards.value = boards.value.map((b) => (b.id === changed.id ? { ...changed, windows: [] } : b))
  }

  /** Closes (after asking) or reopens a board. */
  async function setBoardClosed(b: EmaBoard, closed: boolean): Promise<void> {
    if (
      changing.value ||
      (closed &&
        !(await ui.confirm(
          `Close "${b.title}"? It stops taking plaques and leaves the public pages.`,
          { title: 'Close plaque board', confirmText: 'Close' },
        )))
    ) {
      return
    }
    changing.value = true
    try {
      const params = { params: { path: { id: b.id } } }
      takeBoard(
        await unwrap(
          closed
            ? api.POST('/ema-boards/{id}/close', params)
            : api.POST('/ema-boards/{id}/reopen', params),
        ),
      )
      ui.notify(closed ? 'Plaque board closed' : 'Plaque board reopened', 'success')
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    } finally {
      changing.value = false
    }
  }

  /**
   * Marks the board's artist away, or back. While away, visitors can't send the artist
   * a request and the festival page says they'll be back later.
   */
  async function setArtistAway(b: EmaBoard, away: boolean): Promise<void> {
    if (changing.value) {
      return
    }
    changing.value = true
    try {
      takeBoard(
        await unwrap(
          api.PATCH('/ema-boards/{id}', {
            params: { path: { id: b.id } },
            body: { artistAway: away },
          }),
        ),
      )
      ui.notify(
        away
          ? `${b.artistName} is marked away: requests are paused`
          : `${b.artistName} is back: requests are open`,
        'success',
      )
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    } finally {
      changing.value = false
    }
  }

  /** Deletes a board after asking. */
  async function deleteBoard(b: EmaBoard): Promise<void> {
    const ok = await ui.confirm(
      `Delete "${b.title}"? Its days, its plaque record and any plaques still waiting for review go with it.`,
      { title: 'Delete plaque board', confirmText: 'Delete', danger: true },
    )
    if (!ok) {
      return
    }
    try {
      await unwrap(api.DELETE('/ema-boards/{id}', { params: { path: { id: b.id } } }))
      if (selectedBoard.value?.id === b.id) {
        selectedBoard.value = null
      }
      ui.notify('Plaque board deleted', 'info')
      await loadBoards()
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    }
  }

  // -- Review -------------------------------------------------------------------

  async function review(p: EmaPlaque, action: 'approve' | 'reject'): Promise<void> {
    if (reviewing.value.has(p.id)) {
      return
    }
    if (action === 'reject') {
      const ok = await ui.confirm(
        `Reject ${p.characterName}'s plaque? Its image is deleted, and they can send another for ${p.windowLabel}.`,
        { confirmText: 'Reject', danger: true },
      )
      if (!ok) {
        return
      }
    }
    reviewing.value = new Set(reviewing.value).add(p.id)
    try {
      const params = { params: { path: { id: p.boardId, plaqueId: p.id } } }
      const res = await unwrap(
        action === 'approve'
          ? api.POST('/ema-boards/{id}/plaques/{plaqueId}/approve', params)
          : api.POST('/ema-boards/{id}/plaques/{plaqueId}/reject', params),
      )
      plaques.value = plaques.value.map((x) => (x.id === p.id ? res : x))
      ui.notify(action === 'approve' ? 'Posted to Discord' : 'Plaque rejected', 'success')
      void loadBoards()
    } catch (e) {
      ui.notify((e as Error).message, 'error')
      if (selectedBoard.value) {
        void loadPlaques(selectedBoard.value.id)
      }
    } finally {
      const next = new Set(reviewing.value)
      next.delete(p.id)
      reviewing.value = next
    }
  }

  // -- The artist's requests --------------------------------------------------------

  /** Swaps a plaque the server answered with into the open board's list. */
  function replacePlaque(res: EmaPlaque): void {
    plaques.value = plaques.value.map((x) => (x.id === res.id ? res : x))
  }

  /** Reads the open board's plaques again, after a request the server refused. */
  function reloadPlaques(): void {
    if (selectedBoard.value) {
      void loadPlaques(selectedBoard.value.id)
    }
  }

  async function setRequestComplete(p: EmaPlaque, complete: boolean): Promise<void> {
    try {
      const params = { params: { path: { id: p.id } } }
      const res = await unwrap(
        complete
          ? api.POST('/ema-requests/{id}/complete', params)
          : api.POST('/ema-requests/{id}/reopen', params),
      )
      replacePlaque(res)
    } catch (e) {
      ui.notify((e as Error).message, 'error')
      reloadPlaques()
    }
  }

  /**
   * Posts the artist's finished plaque for a request to its day's Discord channel,
   * which also marks the request complete. The server keeps no copy. Returns
   * whether it posted.
   */
  async function postRequest(p: EmaPlaque, image: File): Promise<boolean> {
    if (postingRequest.value) {
      return false
    }
    const form = new FormData()
    form.append('image', image)
    postingRequest.value = true
    try {
      const res = await apiUpload<EmaPlaque>(`ema-requests/${p.id}/post`, form)
      replacePlaque(res)
      ui.notify('Posted to Discord', 'success')
      return true
    } catch (e) {
      ui.notify((e as Error).message, 'error')
      reloadPlaques()
      return false
    } finally {
      postingRequest.value = false
    }
  }

  return {
    boards,
    boardsLoading,
    selectedBoard,
    plaques,
    plaquesLoading,
    boardForm,
    saving,
    festivals,
    mapStalls,
    reviewing,
    postingRequest,
    changing,
    waitingTotal,
    artistRequests,
    pendingPlaques,
    loadBoards,
    viewBoard,
    loadPlaques,
    newBoardForm,
    openBoardForm,
    cancelBoardForm,
    setFestival,
    addWindow,
    removeWindow,
    saveBoard,
    setBoardClosed,
    setArtistAway,
    deleteBoard,
    review,
    setRequestComplete,
    postRequest,
  }
})
