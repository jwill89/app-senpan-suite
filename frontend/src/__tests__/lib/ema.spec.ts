import { describe, it, expect, vi, beforeEach } from 'vitest'

const upload = vi.hoisted(() => vi.fn())
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  apiUpload: upload,
}))
const post = vi.hoisted(() => vi.fn())
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api: { POST: post },
}))

import { askEmaArtist, sendEmaPlaque, withEmaArtistAway, withEmaPlaqueStatus } from '@/lib/ema'
import { emaPlaque, festivalEma } from '@/__tests__/emaFixtures'

describe('withEmaPlaqueStatus', () => {
  const waiting = () =>
    festivalEma({
      hasPlaqueThisWindow: true,
      plaques: [emaPlaque({ id: 5, image: 'images/ema_plaques/1-abc.png' })],
    })

  it('takes a rejection, frees the day and asks for another design', () => {
    const changed = withEmaPlaqueStatus(waiting(), { id: 5, status: 'rejected' })!
    expect(changed.ema.plaques[0]).toMatchObject({ status: 'rejected', image: '' })
    expect(changed.ema.hasPlaqueThisWindow).toBe(false)
    expect(changed.notice).toEqual({
      message: 'Your plaque for Day 2 was not approved by staff. Please design another one.',
      type: 'info',
    })
  })

  it("doesn't ask for another design for a day that is over", () => {
    const board = festivalEma({
      plaques: [emaPlaque({ id: 5, windowId: 1, windowLabel: 'Day 1' })],
    })
    const changed = withEmaPlaqueStatus(board, { id: 5, status: 'rejected' })!
    expect(changed.notice?.message).toBe('Your plaque for Day 1 was not approved by staff.')
  })

  it('says an approved plaque was posted, and a finished request who finished it', () => {
    expect(withEmaPlaqueStatus(waiting(), { id: 5, status: 'posted' })!.notice).toEqual({
      message: 'Your plaque for Day 2 was approved and posted to Discord!',
      type: 'success',
    })
    const asked = festivalEma({
      plaques: [emaPlaque({ id: 6, kind: 'artist', status: 'requested' })],
    })
    expect(withEmaPlaqueStatus(asked, { id: 6, status: 'complete' })!.notice?.message).toBe(
      'Tara finished your plaque for Day 2!',
    )
  })

  it("leaves someone else's plaque, and a status already shown, alone", () => {
    expect(withEmaPlaqueStatus(waiting(), { id: 99, status: 'posted' })).toBeNull()
    expect(withEmaPlaqueStatus(waiting(), { id: 5, status: 'pending' })).toBeNull()
  })
})

describe('withEmaArtistAway', () => {
  it("takes this board's artist going away, and ignores another board or no change", () => {
    expect(withEmaArtistAway(festivalEma(), { boardId: 1, away: true })?.artistAway).toBe(true)
    expect(withEmaArtistAway(festivalEma(), { boardId: 2, away: true })).toBeNull()
    expect(withEmaArtistAway(festivalEma(), { boardId: 1, away: false })).toBeNull()
  })
})

describe('sending through the festival', () => {
  beforeEach(() => {
    upload.mockReset()
    post.mockReset()
  })

  it("sends a design to the board's festival, by its shortcode", async () => {
    upload.mockResolvedValue(emaPlaque())
    await sendEmaPlaque(festivalEma(), new Blob(['png']), 'Aria', 'Gilgamesh', 'tok')
    const [path, form] = upload.mock.calls[0] as [string, FormData]
    expect(path).toBe('festivals/obon/ema-plaques')
    expect(form.get('characterName')).toBe('Aria')
    expect(form.get('world')).toBe('Gilgamesh')
    expect(form.get('turnstileToken')).toBe('tok')
  })

  it('asks the artist through the festival, the description trimmed', async () => {
    post.mockResolvedValue({ data: emaPlaque({ kind: 'artist' }), response: new Response(null) })
    await askEmaArtist(festivalEma(), 'Aria', 'Gilgamesh', '  A fox  ', '')
    expect(post).toHaveBeenCalledWith('/festivals/{idOrSlug}/ema-requests', {
      params: { path: { idOrSlug: 'obon' } },
      body: {
        characterName: 'Aria',
        world: 'Gilgamesh',
        description: 'A fox',
        turnstileToken: undefined,
      },
    })
  })
})
