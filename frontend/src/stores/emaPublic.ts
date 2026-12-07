/**
 * Ema Plaques, visitor side: the open plaque boards (/ema-plaques) and one board's own
 * page (/ema-plaques/:id), where a visitor designs a plaque or asks the artist for one.
 *
 * A board belongs to a festival, and so does the visitor: who they are is the
 * festival's visit record on this device (lib/signups), the same one the festival
 * dashboard keeps, so saying who you are on either page says it on both. Plaques and
 * requests are sent through the board's festival (lib/ema), as the dashboard sends them.
 */
import { defineStore } from 'pinia'
import { ref } from 'vue'
import {
  api,
  unwrap,
  type EmaArtistPayload,
  type EmaPlaquePayload,
  type FestivalEma,
} from '@/api/client'
import { withEmaArtistAway, withEmaPlaqueStatus } from '@/lib/ema'
import { saveFestivalVisit, savedFestivalVisit } from '@/lib/signups'
import { useUiStore } from './ui'

export const useEmaPublicStore = defineStore('emaPublic', () => {
  const ui = useUiStore()

  /** The boards taking plaques now (the home page card and the list). */
  const boards = ref<FestivalEma[]>([])
  /** The board whose page is open, with the visitor's own plaques once they say who they are. */
  const board = ref<FestivalEma | null>(null)
  const loading = ref(false)
  const notFound = ref(false)
  /** Who is visiting the board's festival, as this device keeps it; '' until they say. */
  const visitorName = ref('')
  const visitorWorld = ref('')

  /** The open boards of published festivals; empty when the list can't be read. */
  async function loadBoards(): Promise<void> {
    try {
      boards.value = (await unwrap(api.GET('/ema-boards/public'))).boards
    } catch {
      boards.value = []
    }
  }

  /**
   * The board as the visitor sees it: with their plaques when they have said who they
   * are, else as anyone does. A board that has closed since is not found.
   */
  async function read(id: number): Promise<FestivalEma> {
    if (visitorName.value) {
      return unwrap(
        api.POST('/ema-boards/{id}/lookup', {
          params: { path: { id } },
          body: { characterName: visitorName.value, world: visitorWorld.value },
        }),
      )
    }
    return unwrap(api.GET('/ema-boards/{id}/public', { params: { path: { id } } }))
  }

  /**
   * Opens one board's page: reads it as anyone sees it to learn its festival, then,
   * when this device knows who is visiting that festival, again with their plaques.
   */
  async function open(id: number): Promise<void> {
    loading.value = true
    notFound.value = false
    visitorName.value = ''
    visitorWorld.value = ''
    try {
      const b = await read(id)
      const visit = savedFestivalVisit(b.festivalMapId)
      visitorName.value = visit?.name ?? ''
      visitorWorld.value = visit?.world ?? ''
      board.value = visitorName.value ? await read(id) : b
    } catch {
      board.value = null
      notFound.value = true
    } finally {
      loading.value = false
    }
  }

  /** Reads the open board again, quietly: a failure leaves it as it was. */
  async function refresh(): Promise<void> {
    const b = board.value
    if (!b) {
      return
    }
    try {
      board.value = await read(b.id)
    } catch {
      // Closed since, most likely: the next opening says so.
    }
  }

  /**
   * Who is visiting, kept as the festival's visit record (the dashboard's too), then
   * the board read again with their plaques. Both are needed: the world tells apart
   * two characters of one name.
   */
  async function setVisitor(name: string, world: string): Promise<boolean> {
    const b = board.value
    const n = name.trim()
    const w = world.trim()
    if (!b || !n || !w) {
      ui.notify('Enter your character name and pick your home world', 'error')
      return false
    }
    const prev = savedFestivalVisit(b.festivalMapId)
    saveFestivalVisit({ mapId: b.festivalMapId, name: n, world: w, rallyId: prev?.rallyId })
    visitorName.value = n
    visitorWorld.value = w
    await refresh()
    return true
  }

  /** A plaque's new status from the festival's stream: the visitor's own takes it, with a toast. */
  function applyPlaque(payload: EmaPlaquePayload): void {
    const changed = board.value ? withEmaPlaqueStatus(board.value, payload) : null
    if (!changed) {
      return
    }
    board.value = changed.ema
    if (changed.notice) {
      ui.notify(changed.notice.message, changed.notice.type)
    }
  }

  /** The board's artist went away or came back, from the festival's stream. */
  function applyArtist(payload: EmaArtistPayload): void {
    const b = board.value ? withEmaArtistAway(board.value, payload) : null
    if (b) {
      board.value = b
    }
    boards.value = boards.value.map((x) => withEmaArtistAway(x, payload) ?? x)
  }

  return {
    boards,
    board,
    loading,
    notFound,
    visitorName,
    visitorWorld,
    loadBoards,
    open,
    refresh,
    setVisitor,
    applyPlaque,
    applyArtist,
  }
})
