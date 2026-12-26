import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

// The store calls the API client; only its calls are faked (unwrap is the real one).
// Each fake answers a call's `{ data, error, response }`. The finished plaque is a
// file upload, which goes through the XHR upload helper.
const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) })
const problem = (detail: string, status = 409) => ({
  error: { title: 'Conflict', detail },
  response: new Response(null, { status }),
})
const api = vi.hoisted(() => ({
  GET: vi.fn(),
  POST: vi.fn(),
  PUT: vi.fn(),
  PATCH: vi.fn(),
  DELETE: vi.fn(),
}))
const apiUpload = vi.hoisted(() => vi.fn())
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  apiUpload,
}))

import { copyEmaBoardForm, useEmaStore } from '@/stores/ema'
import { soon } from '../../../../shared/test/web/wait.js'
import { useUiStore } from '@/stores/ui'
import { staffBoard as board, staffPlaque as plaque } from '@/__tests__/emaFixtures'
import { lastToast } from '../toasts'

/** The call to `path` among a method's calls, as `[path, init]`. */
function callTo(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string) {
  return api[method].mock.calls.find(([p]) => p === path) as
    | [string, { params: { path: Record<string, number> }; body: Record<string, unknown> }]
    | undefined
}

beforeEach(() => {
  setActivePinia(createPinia())
  Object.values(api).forEach((fn) => fn.mockReset())
  apiUpload.mockReset()
  // The whole board is read before a form is filled from it.
  api.GET.mockImplementation(async (path: string) =>
    ok(
      path === '/ema-boards'
        ? { boards: [] }
        : path === '/ema-boards/{id}'
          ? board()
          : path === '/ema-boards/{id}/plaques'
            ? { plaques: [] }
            : { maps: [] },
    ),
  )
})

describe('the board form', () => {
  it("sends a day's times back as they came, keeping its id", async () => {
    const ema = useEmaStore()
    // A list row carries no days: the form is filled from the whole board.
    expect(await ema.openBoardForm(board({ windows: [] }))).toBe(true)
    expect(ema.boardForm!.windows[0]!.startAt).toBe('2026-08-01T18:00:00Z')

    api.PUT.mockResolvedValue(ok(board()))
    expect(await ema.saveBoard()).toBe(true)
    const [, init] = callTo('PUT', '/ema-boards/{id}')!
    expect(init.params.path.id).toBe(4)
    const sent = init.body as { windows: Record<string, unknown>[] }
    // The day keeps its id, so its plaques stay attached; the count of requests is the server's.
    expect(sent.windows[0]).toEqual({
      id: 9,
      label: 'Day 1',
      startAt: '2026-08-01T18:00:00Z',
      endAt: '2026-08-02T04:00:00Z',
      webhookUrl: 'https://discord.com/api/webhooks/1/x',
      artistLimit: 5,
    })
    expect(ema.boardForm).toBeNull()
  })

  it("shows the saved board on its own page, its plaques under the days' new names", async () => {
    const ema = useEmaStore()
    ema.selectedBoard = board()
    await ema.openBoardForm(board())
    api.PUT.mockResolvedValue(ok(board({ title: 'New Wishes' })))
    await ema.saveBoard()
    expect(ema.selectedBoard).toMatchObject({ title: 'New Wishes' })
    expect(callTo('GET', '/ema-boards/{id}/plaques')).toBeDefined()
  })

  it('starts a new day where the last one ended, taking as many requests', () => {
    const ema = useEmaStore()
    ema.newBoardForm()
    ema.boardForm!.windows[0]!.endAt = '2026-08-02T04:00:00Z'
    ema.boardForm!.windows[0]!.artistLimit = 8
    ema.addWindow()
    expect(ema.boardForm!.windows[1]!.startAt).toBe('2026-08-02T04:00:00Z')
    expect(ema.boardForm!.windows[1]!.artistLimit).toBe(8)
  })

  it('pins the board to a stall of its festival, and drops the stall when the festival changes', async () => {
    const stalls = [
      { id: 31, title: 'Wish Tree' },
      { id: 32, title: 'Lantern Stand' },
    ]
    api.GET.mockImplementation(async (path: string) =>
      ok(
        path === '/festival-maps/{id}'
          ? { stalls: [{ occupants: stalls }] }
          : {
              ...board({ occupantId: 31, stallName: 'Wish Tree' }),
              boards: [],
              maps: [
                { id: 7, title: 'Obon' },
                { id: 8, title: 'Tanabata' },
              ],
            },
      ),
    )
    const ema = useEmaStore()
    await ema.openBoardForm(board({ windows: [] }))
    expect(ema.boardForm!.occupantId).toBe(31)
    await soon(() => expect(ema.mapStalls).toHaveLength(2))

    await ema.setFestival(8)
    expect(ema.boardForm!.festivalMapId).toBe(8)
    expect(ema.boardForm!.occupantId).toBeNull()
    const read = api.GET.mock.calls.filter(([p]) => p === '/festival-maps/{id}')
    expect(read.at(-1)![1]).toEqual({ params: { path: { id: 8 } } })

    ema.boardForm!.occupantId = 32
    api.PUT.mockResolvedValue(ok(board()))
    expect(await ema.saveBoard()).toBe(true)
    expect(callTo('PUT', '/ema-boards/{id}')![1].body).toMatchObject({
      festivalMapId: 8,
      occupantId: 32,
    })
  })

  it('keeps the form open when the server refuses it', async () => {
    const ema = useEmaStore()
    ema.newBoardForm()
    api.POST.mockResolvedValue(problem('Day 1 and Day 2 overlap', 422))
    expect(await ema.saveBoard()).toBe(false)
    expect(ema.boardForm).not.toBeNull()
  })
})

describe('copying a board', () => {
  it("keeps what a festival's board reuses and drops this festival and its dates", () => {
    const f = copyEmaBoardForm(board({ instructions: 'Hang it high', artistAway: true }))
    expect(f.id).toBe(0)
    expect(f.title).toBe('Wishes (Copy)')
    expect(f.festivalMapId).toBeNull()
    expect(copyEmaBoardForm(board({ occupantId: 31 })).occupantId).toBeNull()
    expect(f.templateImage).toBe('images/ema/t.png')
    expect(f.instructions).toBe('Hang it high')
    expect(f.artistName).toBe('Tara')
    expect(f.windows).toHaveLength(1)
    expect(f.windows[0]).toMatchObject({
      id: 0,
      label: 'Day 1',
      startAt: '',
      endAt: '',
      webhookUrl: 'https://discord.com/api/webhooks/1/x',
      artistLimit: 5,
    })
  })

  it('names an untitled copy, and gives a board with no days a blank one', () => {
    const f = copyEmaBoardForm(board({ title: '', windows: [] }))
    expect(f.title).toBe('Ema Plaques (Copy)')
    expect(f.windows).toHaveLength(1)
    expect(f.windows[0]).toMatchObject({ id: 0, startAt: '', endAt: '' })
  })

  it('reads the whole board before seeding the form', async () => {
    const ema = useEmaStore()
    expect(await ema.openBoardForm(board({ windows: [] }), true)).toBe(true)
    expect(callTo('GET', '/ema-boards/{id}')![1].params.path.id).toBe(4)
    expect(ema.boardForm?.title).toBe('Wishes (Copy)')
  })

  it('leaves the form shut when the board cannot be read', async () => {
    api.GET.mockImplementation(async (path: string) =>
      path === '/ema-boards/{id}' ? problem('Not found', 404) : ok({ maps: [] }),
    )
    const ema = useEmaStore()
    expect(await ema.openBoardForm(board(), true)).toBe(false)
    expect(ema.boardForm).toBeNull()
  })
})

describe("a board's state", () => {
  it('names a board saved without a title', async () => {
    api.GET.mockImplementation(async () => ok({ boards: [board({ title: '' })] }))
    const ema = useEmaStore()
    await ema.loadBoards()
    expect(ema.boards[0]!.title).toBe('Ema Plaques')
  })

  it("opens a board's page on what its row says, then reads its days", async () => {
    const ema = useEmaStore()
    const opening = ema.viewBoard(board({ windows: [] }))
    expect(ema.selectedBoard).toMatchObject({ title: 'Wishes', windows: [] })
    await opening
    expect(ema.selectedBoard?.windows).toHaveLength(1)
    expect(callTo('GET', '/ema-boards/{id}/plaques')).toBeDefined()
  })

  it('closes a board once agreed to, and takes the answer, list and page alike', async () => {
    api.GET.mockImplementation(async () => ok({ boards: [board({ windows: [] })] }))
    const ema = useEmaStore()
    const confirm = vi.spyOn(useUiStore(), 'confirm').mockResolvedValueOnce(false)
    await ema.loadBoards()
    ema.selectedBoard = board()
    api.POST.mockResolvedValue(ok(board({ status: 'closed' })))
    await ema.setBoardClosed(board(), true)
    expect(api.POST).not.toHaveBeenCalled()

    confirm.mockResolvedValueOnce(true)
    await ema.setBoardClosed(board(), true)
    expect(confirm.mock.lastCall![0]).toContain('Close "Wishes"?')
    expect(callTo('POST', '/ema-boards/{id}/close')![1].params.path.id).toBe(4)
    expect(ema.selectedBoard).toMatchObject({ status: 'closed' })
    expect(ema.boards.map((b) => b.status)).toEqual(['closed'])
    // The list's rows carry no days.
    expect(ema.boards[0]!.windows).toEqual([])
  })

  it('reopens a board without asking', async () => {
    const ema = useEmaStore()
    const confirm = vi.spyOn(useUiStore(), 'confirm')
    api.POST.mockResolvedValue(ok(board()))
    await ema.setBoardClosed(board({ status: 'closed' }), false)
    expect(callTo('POST', '/ema-boards/{id}/reopen')).toBeDefined()
    expect(confirm).not.toHaveBeenCalled()
  })

  it('marks the artist away and back, saying so', async () => {
    const ema = useEmaStore()
    const ui = useUiStore()
    const notify = vi.spyOn(ui, 'notify')
    ema.selectedBoard = board()
    api.PATCH.mockResolvedValueOnce(ok(board({ artistAway: true })))
    await ema.setArtistAway(board(), true)
    expect(callTo('PATCH', '/ema-boards/{id}')![1]).toEqual({
      params: { path: { id: 4 } },
      body: { artistAway: true },
    })
    expect(ema.selectedBoard).toMatchObject({ artistAway: true })
    expect(notify).toHaveBeenLastCalledWith('Tara is marked away: requests are paused', 'success')

    api.PATCH.mockResolvedValueOnce(ok(board({ artistAway: false })))
    await ema.setArtistAway(board({ artistAway: true }), false)
    expect(ema.selectedBoard).toMatchObject({ artistAway: false })
    expect(notify).toHaveBeenLastCalledWith('Tara is back: requests are open', 'success')
  })

  it('keeps the switch where it was when the server refuses', async () => {
    const ema = useEmaStore()
    const notify = vi.spyOn(useUiStore(), 'notify')
    ema.selectedBoard = board()
    api.PATCH.mockResolvedValueOnce(problem('No plaque board 4', 404))
    await ema.setArtistAway(board(), true)
    expect(ema.selectedBoard).toMatchObject({ artistAway: false })
    expect(notify).toHaveBeenLastCalledWith('No plaque board 4', 'error')
    expect(ema.changing).toBe(false)
  })
})

describe('review', () => {
  it('swaps in the reviewed plaque and refreshes the counts', async () => {
    const ema = useEmaStore()
    ema.plaques = [plaque()]
    api.POST.mockResolvedValue(ok(plaque({ status: 'posted', image: '' })))
    await ema.review(ema.plaques[0]!, 'approve')
    const [, init] = callTo('POST', '/ema-boards/{id}/plaques/{plaqueId}/approve')!
    expect(init.params.path).toEqual({ id: 4, plaqueId: 11 })
    expect(ema.plaques[0]!.status).toBe('posted')
    expect(ema.pendingPlaques).toHaveLength(0)
    expect(callTo('GET', '/ema-boards')).toBeDefined()
  })

  it('asks before rejecting, and does nothing on no', async () => {
    const ema = useEmaStore()
    const ui = useUiStore()
    vi.spyOn(ui, 'confirm').mockResolvedValue(false)
    ema.plaques = [plaque()]
    await ema.review(ema.plaques[0]!, 'reject')
    expect(api.POST).not.toHaveBeenCalled()
  })

  it('counts what waits on staff across boards: plaques to review and requests to make', () => {
    const ema = useEmaStore()
    ema.boards = [
      board({ pendingCount: 2, requestedCount: 1 }),
      board({ id: 5, pendingCount: 1, requestedCount: 0 }),
    ]
    expect(ema.waitingTotal).toBe(4)
  })

  it('says why a post failed and re-reads the plaques', async () => {
    const ema = useEmaStore()
    ema.selectedBoard = board()
    ema.plaques = [plaque()]
    api.POST.mockResolvedValue(problem('Someone else is reviewing this plaque.'))
    await ema.review(ema.plaques[0]!, 'approve')
    expect(lastToast()?.title).toBe('Someone else is reviewing this plaque.')
    expect(callTo('GET', '/ema-boards/{id}/plaques')).toBeDefined()
  })
})

describe("the artist's requests", () => {
  it("are the open board's artist plaques, whatever their day or state", () => {
    const ema = useEmaStore()
    ema.plaques = [
      plaque({ kind: 'artist', status: 'requested' }),
      plaque({ id: 12, kind: 'artist', status: 'complete', windowId: 10, windowLabel: 'Day 2' }),
      plaque({ id: 13, kind: 'site' }),
    ]
    expect(ema.artistRequests.map((p) => p.id)).toEqual([11, 12])
  })

  it('marks a request done and reopens it through its own commands', async () => {
    const ema = useEmaStore()
    const open = plaque({ kind: 'artist', status: 'requested', image: '' })
    ema.plaques = [open]
    api.POST.mockResolvedValueOnce(ok({ ...open, status: 'complete' }))
    await ema.setRequestComplete(open, true)
    expect(callTo('POST', '/ema-requests/{id}/complete')![1].params.path.id).toBe(11)
    expect(ema.plaques[0]!.status).toBe('complete')

    api.POST.mockResolvedValueOnce(ok({ ...open, status: 'requested' }))
    await ema.setRequestComplete(ema.plaques[0]!, false)
    expect(callTo('POST', '/ema-requests/{id}/reopen')).toBeDefined()
    expect(ema.plaques[0]!.status).toBe('requested')
  })

  it('posts the finished plaque and swaps in the completed request', async () => {
    const ema = useEmaStore()
    const open = plaque({ kind: 'artist', status: 'requested', image: '' })
    ema.plaques = [open]
    apiUpload.mockResolvedValue({ ...open, status: 'complete' })
    const image = new File([new Uint8Array([1, 2, 3])], 'done.png', { type: 'image/png' })

    expect(await ema.postRequest(open, image)).toBe(true)
    const [endpoint, form] = apiUpload.mock.calls[0] as [string, FormData]
    expect(endpoint).toBe('ema-requests/11/post')
    expect(form.get('image')).toBeInstanceOf(File)
    expect(ema.plaques[0]!.status).toBe('complete')
    expect(ema.postingRequest).toBe(false)
  })

  it("keeps the request open, and re-reads the board's plaques, when the post fails", async () => {
    const ema = useEmaStore()
    const open = plaque({ kind: 'artist', status: 'requested', image: '' })
    ema.selectedBoard = board()
    ema.plaques = [open]
    apiUpload.mockRejectedValue(new Error('Discord refused'))
    api.GET.mockResolvedValue(ok({ plaques: [open] }))

    expect(await ema.postRequest(open, new File(['x'], 'done.png'))).toBe(false)
    expect(callTo('GET', '/ema-boards/{id}/plaques')).toBeDefined()
    expect(ema.plaques[0]!.status).toBe('requested')
  })
})
