import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

// The store reads through the API client and sends through apiUpload; only those are
// faked (unwrap and ApiError are the real ones).
const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) })
const refused = (status: number, detail: string) => ({
  error: { title: 'Refused', detail },
  response: new Response(null, { status }),
})
const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), DELETE: vi.fn() }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))
const apiUpload = vi.hoisted(() => vi.fn())
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  apiUpload,
}))

import { ApiError, type UploadOptions } from '@/lib/api'
import { RETRY_WAITS, retryable, useMcdfUploadStore } from '@/stores/mcdfUpload'
import { publicMcdfLink } from '@/__tests__/mcdfFixtures'
import { soon } from '../../../../shared/test/web/wait.js'

const mcdf = (bytes = 70) =>
  new File([new Uint8Array(bytes)], 'Tara Summer.mcdf', { lastModified: 1_765_000_000_000 })
const shot = () => new File([new Uint8Array(8)], 'tara.png', { type: 'image/png' })

/** Answers each piece with where OneDrive then stands, as the server does. */
function piecesArrive(): void {
  apiUpload.mockImplementation((endpoint: string, body: FormData | Blob) => {
    if (endpoint.endsWith('/finish')) {
      return Promise.resolve({ name: 'Tara Summer' })
    }
    const offset = Number(new URL(endpoint, 'https://x/').searchParams.get('offset'))
    return Promise.resolve({
      id: 5,
      received: offset + (body as Blob).size,
      bytes: 70,
      pieceBytes: 30,
    })
  })
}

async function withLink(pieceBytes = 30) {
  api.GET.mockResolvedValue(ok(publicMcdfLink({ pieceBytes })))
  const store = useMcdfUploadStore()
  await store.loadLink(21)
  return store
}

/** The offsets of the pieces sent, in order. */
const offsets = () =>
  apiUpload.mock.calls
    .map(([endpoint]) => endpoint as string)
    .filter((e) => e.includes('?offset='))
    .map((e) => Number(e.split('=')[1]))

describe('mcdfUpload store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('retries only what may go through when sent again', () => {
    expect(retryable(new ApiError('Network', 0), true)).toBe(true)
    expect(retryable(new ApiError('Busy', 503, null, 5), false)).toBe(true)
    expect(retryable(new ApiError('Not connected', 503), false)).toBe(false)
    expect(retryable(new ApiError('Didn’t all arrive', 400), true)).toBe(true)
    expect(retryable(new ApiError('Bad', 400), false)).toBe(false)
    expect(retryable(new ApiError('Paused', 409), true)).toBe(false)
    expect(retryable(new Error('other'), true)).toBe(false)
  })

  it('says the page opens from its link when the link is not granted', async () => {
    api.GET.mockResolvedValue(refused(404, 'There is no such upload link.'))
    const store = useMcdfUploadStore()
    await store.loadLink(21)
    expect(store.notFound).toBe(true)
    expect(store.link).toBeNull()
    expect(store.problem).toBe('')
  })

  it('sends the MCDF a piece at a time, then finishes it with its screenshot and comment', async () => {
    const store = await withLink()
    api.POST.mockResolvedValue(ok({ id: 5, received: 0, bytes: 70, pieceBytes: 30 }))
    piecesArrive()
    expect(await store.send(mcdf(), shot(), '  For the summer set. ', 'tok')).toBe(true)

    expect(api.POST).toHaveBeenCalledWith('/mcdf-links/{id}/uploads', {
      params: { path: { id: 21 } },
      body: {
        fileName: 'Tara Summer.mcdf',
        fileModified: 1_765_000_000_000,
        bytes: 70,
        turnstileToken: 'tok',
      },
    })
    expect(offsets()).toEqual([0, 30, 60])
    const sizes = apiUpload.mock.calls.slice(0, 3).map(([, body]) => (body as Blob).size)
    expect(sizes).toEqual([30, 30, 10])
    expect((apiUpload.mock.calls[0]?.[2] as UploadOptions).method).toBe('PUT')

    const [finishAt, form] = apiUpload.mock.calls[3] as [string, FormData]
    expect(finishAt).toBe('mcdf-uploads/5/finish')
    expect((form.get('screenshot') as File).name).toBe('tara.png')
    expect(form.get('comment')).toBe('For the summer set.')

    expect(store.step).toBe('done')
    expect(store.finishedName).toBe('Tara Summer')
    expect(store.kept).toBe(false)
  })

  it('carries on from what OneDrive has', async () => {
    const store = await withLink()
    api.POST.mockResolvedValue(ok({ id: 5, received: 60, bytes: 70, pieceBytes: 30 }))
    piecesArrive()
    await store.send(mcdf(), shot(), '', 'tok')
    expect(offsets()).toEqual([60])
    expect(store.carriedFrom).toBe(60)
    const form = apiUpload.mock.calls[1]?.[1] as FormData
    expect(form.has('comment')).toBe(false)
  })

  it('sends a piece again at the same place after a pause when the network drops', async () => {
    vi.useFakeTimers()
    const store = await withLink()
    api.POST.mockResolvedValue(ok({ id: 5, received: 0, bytes: 70, pieceBytes: 30 }))
    piecesArrive()
    apiUpload.mockRejectedValueOnce(new ApiError('Network error during upload.', 0))
    const sending = store.send(mcdf(), shot(), '', 'tok')
    await vi.advanceTimersByTimeAsync(0)
    expect(store.waiting).toBe(RETRY_WAITS[0])
    await vi.advanceTimersByTimeAsync(RETRY_WAITS[0]! * 1000)
    expect(await sending).toBe(true)
    expect(offsets()).toEqual([0, 0, 30, 60])
    expect(store.waiting).toBe(0)
  })

  it('stops after every retry, keeping what arrived to carry on from', async () => {
    vi.useFakeTimers()
    const store = await withLink()
    api.POST.mockResolvedValue(ok({ id: 5, received: 30, bytes: 70, pieceBytes: 30 }))
    apiUpload.mockRejectedValue(new ApiError('Network error during upload.', 0))
    const sending = store.send(mcdf(), shot(), '', 'tok')
    await vi.runAllTimersAsync()
    expect(await sending).toBe(false)
    expect(offsets()).toEqual(Array(RETRY_WAITS.length + 1).fill(30))
    expect(store.problem).toBe('Network error during upload.')
    expect(store.canCarryOn).toBe(true)
    expect(store.kept).toBe(true)
    expect(store.step).toBe('idle')
  })

  it('lets an upload go that OneDrive no longer has', async () => {
    const store = await withLink()
    api.POST.mockResolvedValue(ok({ id: 5, received: 0, bytes: 70, pieceBytes: 30 }))
    apiUpload.mockRejectedValue(
      new ApiError('OneDrive no longer has this upload. Start it again.', 404),
    )
    expect(await store.send(mcdf(), shot(), '', 'tok')).toBe(false)
    expect(store.problem).toContain('Start it again')
    expect(store.canCarryOn).toBe(false)
    expect(store.kept).toBe(false)
  })

  it('shows a refused screenshot by its field and finishes without sending the MCDF again', async () => {
    const store = await withLink()
    api.POST.mockResolvedValue(ok({ id: 5, received: 0, bytes: 70, pieceBytes: 30 }))
    piecesArrive()
    apiUpload.mockImplementation((endpoint: string, body: FormData | Blob) => {
      if (endpoint.endsWith('/finish')) {
        return Promise.reject(
          new ApiError('Refused', 422, {
            errors: [
              {
                location: 'body.screenshot',
                message: 'The screenshot must be a PNG, JPEG or WebP image.',
              },
            ],
          }),
        )
      }
      const offset = Number(endpoint.split('=')[1])
      return Promise.resolve({
        id: 5,
        received: offset + (body as Blob).size,
        bytes: 70,
        pieceBytes: 30,
      })
    })
    const file = mcdf()
    expect(await store.send(file, shot(), '', 'tok')).toBe(false)
    expect(store.fieldProblems.screenshot).toContain('PNG, JPEG or WebP')
    expect(store.problem).toBe('')
    expect(store.arrived(file)).toBe(true)

    piecesArrive()
    api.POST.mockClear()
    apiUpload.mockClear()
    expect(await store.send(file, shot(), '', '')).toBe(true)
    expect(api.POST).not.toHaveBeenCalled()
    expect(apiUpload.mock.calls.map(([e]) => e)).toEqual(['mcdf-uploads/5/finish'])
  })

  it('ends the upload at OneDrive when canceled', async () => {
    const store = await withLink()
    api.POST.mockResolvedValue(ok({ id: 5, received: 0, bytes: 70, pieceBytes: 30 }))
    api.DELETE.mockResolvedValue(ok(null, 204))
    let signal: AbortSignal | undefined
    apiUpload.mockImplementation(
      (_e: string, _b: Blob, options: UploadOptions) =>
        new Promise((_resolve, reject) => {
          signal = options.signal
          options.signal?.addEventListener('abort', () =>
            reject(new ApiError('Upload canceled', 0)),
          )
        }),
    )
    const sending = store.send(mcdf(), shot(), '', 'tok')
    await soon(() => expect(signal).toBeDefined())
    expect(store.busy).toBe(true)
    await store.cancel()
    expect(await sending).toBe(false)
    expect(signal?.aborted).toBe(true)
    expect(api.DELETE).toHaveBeenCalledWith('/mcdf-uploads/{id}', { params: { path: { id: 5 } } })
    expect(store.problem).toBe('')
    expect(store.busy).toBe(false)
    expect(store.kept).toBe(false)
  })

  it('says why an upload could not start', async () => {
    const store = await withLink()
    api.POST.mockResolvedValue(
      refused(403, 'The bot check didn’t pass. Complete it and try again.'),
    )
    expect(await store.send(mcdf(), shot(), '', '')).toBe(false)
    expect(store.problem).toContain('bot check')
    expect(apiUpload).not.toHaveBeenCalled()
  })
})
