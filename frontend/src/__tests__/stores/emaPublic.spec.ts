import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { FestivalEma } from '@/api/client'

// The board as anyone sees it (GET) and as the visitor does (the lookup's POST).
const ep = vi.hoisted(() => ({
  get: vi.fn<(path: string) => unknown>(),
  lookup: vi.fn<(body: { characterName: string; world: string }) => unknown>(),
}))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api: {
    GET: async (path: string) => ({ data: ep.get(path), response: new Response(null) }),
    POST: async (_path: string, opts: { body: { characterName: string; world: string } }) => ({
      data: ep.lookup(opts.body),
      response: new Response(null),
    }),
  },
}))

import { useEmaPublicStore } from '@/stores/emaPublic'
import { useUiStore } from '@/stores/ui'
import { saveFestivalVisit, savedFestivalVisit } from '@/lib/signups'
import { emaPlaque, festivalEma } from '@/__tests__/emaFixtures'

describe('useEmaPublicStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
    ep.get.mockReset()
    ep.lookup.mockReset()
  })

  it('reads the open boards, and an empty list when that fails', async () => {
    const store = useEmaPublicStore()
    ep.get.mockReturnValue({ boards: [festivalEma()] })
    await store.loadBoards()
    expect(store.boards).toHaveLength(1)
    ep.get.mockImplementation(() => {
      throw new Error('down')
    })
    await store.loadBoards()
    expect(store.boards).toEqual([])
  })

  it("opens a board as anyone sees it while the device doesn't know the visitor", async () => {
    ep.get.mockReturnValue(festivalEma())
    const store = useEmaPublicStore()
    await store.open(1)
    expect(store.board?.title).toBe('Wishing Wall')
    expect(store.visitorName).toBe('')
    expect(ep.lookup).not.toHaveBeenCalled()
  })

  it("opens a board with the visitor's plaques when the device knows them at its festival", async () => {
    saveFestivalVisit({ mapId: 7, name: 'Aria', world: 'Gilgamesh', rallyId: 3 })
    ep.get.mockReturnValue(festivalEma())
    ep.lookup.mockReturnValue(festivalEma({ plaques: [emaPlaque()] }))
    const store = useEmaPublicStore()
    await store.open(1)
    expect(ep.lookup).toHaveBeenCalledWith({ characterName: 'Aria', world: 'Gilgamesh' })
    expect(store.board?.plaques).toHaveLength(1)
    expect(store.visitorName).toBe('Aria')
  })

  it('says a board nobody may see is not found', async () => {
    ep.get.mockImplementation(() => {
      throw new Error('not found')
    })
    const store = useEmaPublicStore()
    await store.open(9)
    expect(store.notFound).toBe(true)
    expect(store.board).toBeNull()
  })

  it("keeps who is visiting as the festival's visit, keeping its rally", async () => {
    saveFestivalVisit({ mapId: 7, name: 'Old', world: 'Balmung', rallyId: 3 })
    ep.get.mockReturnValue(festivalEma())
    ep.lookup.mockReturnValue(festivalEma())
    const store = useEmaPublicStore()
    await store.open(1)
    ep.lookup.mockReset()
    ep.lookup.mockReturnValue(festivalEma({ plaques: [emaPlaque()] }))

    expect(await store.setVisitor('  Aria ', 'Gilgamesh')).toBe(true)
    expect(savedFestivalVisit(7)).toMatchObject({ name: 'Aria', world: 'Gilgamesh', rallyId: 3 })
    expect(ep.lookup).toHaveBeenCalledWith({ characterName: 'Aria', world: 'Gilgamesh' })
    expect(store.board?.plaques).toHaveLength(1)

    expect(await store.setVisitor('Aria', '')).toBe(false)
    expect(useUiStore().toast.type).toBe('error')
  })

  it("takes a review of the visitor's plaque and the artist's comings and goings from the stream", async () => {
    saveFestivalVisit({ mapId: 7, name: 'Aria', world: 'Gilgamesh' })
    const board: FestivalEma = festivalEma({
      hasPlaqueThisWindow: true,
      plaques: [emaPlaque({ id: 5 })],
    })
    ep.get.mockReturnValue(board)
    ep.lookup.mockReturnValue(board)
    const store = useEmaPublicStore()
    store.boards = [festivalEma()]
    await store.open(1)

    store.applyPlaque({ id: 5, status: 'posted' })
    expect(store.board?.plaques[0]?.status).toBe('posted')
    expect(useUiStore().toast.message).toBe(
      'Your plaque for Day 2 was approved and posted to Discord!',
    )

    store.applyArtist({ boardId: 1, away: true })
    expect(store.board?.artistAway).toBe(true)
    expect(store.boards[0]?.artistAway).toBe(true)
  })
})
