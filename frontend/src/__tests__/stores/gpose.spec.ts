import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { GposeBooth, GposeSignup } from '@/api/client'

// The store calls the API client; only its calls are faked (unwrap is the real one).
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

import {
  copyGposeBoothForm,
  emptyGposeBoothForm,
  formatGposeSlot,
  gposeBoothForm,
  gposeBoothInput,
  gposePriceLabel,
  gposeStanding,
  useGposeStore,
} from '@/stores/gpose'
import { useUiStore } from '@/stores/ui'
import { savedGposeSignup } from '@/lib/signups'

function booth(over: Partial<GposeBooth> = {}): GposeBooth {
  return {
    id: 3,
    title: 'Lantern Gpose',
    description: '',
    mode: 'timeslot',
    maxSignups: 0,
    maxWaitlist: 2,
    perPerson: 1,
    slotStep: 15,
    status: 'open',
    festivalMapId: 7,
    festivalMapName: 'Obon',
    occupantId: 11,
    stallName: 'Tea Bar',
    createdAt: '2026-07-01T00:00:00Z',
    types: [{ typeId: 1, name: 'Solo', price: 5000, minutes: 30 }],
    windows: [{ startAt: '2026-08-01T18:00:00Z', endAt: '2026-08-01T20:00:00Z' }],
    examples: [],
    bookedCount: 0,
    waitlistCount: 0,
    waitingCount: 0,
    ...over,
  }
}

function signup(over: Partial<GposeSignup> = {}): GposeSignup {
  return {
    id: 8,
    boothId: 3,
    typeId: 1,
    typeName: 'Solo',
    price: 5000,
    minutes: 30,
    characterName: 'Aya',
    world: 'Gilgamesh',
    waitlisted: false,
    position: 1,
    slotStart: null,
    slotEnd: null,
    status: 'waiting',
    paid: false,
    calledAt: null,
    createdAt: '2026-08-01T12:00:00Z',
    assignableStarts: [],
    photoUrl: '',
    photoExpiresAt: null,
    ...over,
  }
}

describe('gpose helpers', () => {
  it('turns a booth into its form and back, keeping only what its mode uses', () => {
    const form = gposeBoothForm(booth())
    expect(form.windows).toHaveLength(1)
    expect(form.types[0]).toEqual({ typeId: 1, price: 5000, minutes: 30 })
    const body = gposeBoothInput(form)
    expect(body.maxSignups).toBe(0)
    expect(body.windows[0]?.startAt).toBe('2026-08-01T18:00:00.000Z')
    expect(body.occupantId).toBe(11)

    const basic = { ...form, mode: 'basic' as const, maxSignups: 0, festivalMapId: null }
    const sent = gposeBoothInput(basic)
    expect(sent.maxSignups).toBe(1)
    expect(sent.windows).toEqual([])
    expect(sent.types[0]?.minutes).toBe(0)
    expect(sent.occupantId).toBeNull()
    expect(emptyGposeBoothForm().mode).toBe('basic')
  })

  it('copies a booth as a new one, without its dates, festival or examples', () => {
    const copy = copyGposeBoothForm(
      booth({ examples: [{ id: 4, url: 'https://apps.example/images/gpose_examples/a.png' }] }),
    )
    expect(copy.id).toBe(0)
    expect(copy.title).toBe('Lantern Gpose (Copy)')
    // What it offers, and at what price and length, carries over.
    expect(copy.mode).toBe('timeslot')
    expect(copy.maxWaitlist).toBe(2)
    expect(copy.types).toEqual([{ typeId: 1, price: 5000, minutes: 30 }])
    // Last festival's open times and stall don't.
    expect(copy.windows).toEqual([])
    expect(copy.festivalMapId).toBeNull()
    expect(copy.occupantId).toBeNull()
    // Its example gposes are the original booth's files.
    expect(copy.examples).toEqual([])
  })

  it('words prices, slots and where a sign-up stands', () => {
    expect(gposePriceLabel(0)).toBe('')
    expect(gposePriceLabel(5000)).toContain('gil')
    expect(formatGposeSlot('2026-08-01T18:00:00Z', '2026-08-01T18:30:00Z')).toContain(' - ')
    expect(formatGposeSlot(null, null)).toBe('')
    expect(gposeStanding(signup())).toBe('#1 in line')
    expect(gposeStanding(signup({ waitlisted: true, position: 2 }))).toBe('Waitlist #2')
    expect(gposeStanding(signup({ status: 'no_show' }))).toBe('Missed')
    expect(gposeStanding(signup({ status: 'completed' }))).toBe('Done')
    expect(gposeStanding(signup({ status: 'canceled' }))).toBe('Canceled')
    expect(gposeStanding(signup({ slotStart: '2026-08-01T18:00:00Z' }))).not.toBe('#1 in line')
  })
})

describe('gpose store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    localStorage.clear()
    vi.spyOn(useUiStore(), 'confirm').mockResolvedValue(true)
  })

  it('loads booths and splits them by status', async () => {
    api.GET.mockResolvedValueOnce(ok({ booths: [booth(), booth({ id: 4, status: 'closed' })] }))
    const store = useGposeStore()
    await store.loadBooths()
    expect(store.openBooths.map((b) => b.id)).toEqual([3])
    expect(store.closedBooths.map((b) => b.id)).toEqual([4])
  })

  it('saves a new booth from the form and reads the list again', async () => {
    const store = useGposeStore()
    store.newBoothForm()
    store.boothForm!.title = 'Lantern Gpose'
    store.boothForm!.types = [{ typeId: 1, price: 0, minutes: 15 }]
    api.POST.mockResolvedValueOnce(ok(booth({ mode: 'basic' }), 201))
    api.GET.mockResolvedValueOnce(ok({ booths: [booth()] }))
    expect(await store.saveBooth()).toBe(true)
    expect(api.POST.mock.calls[0]?.[0]).toBe('/gpose-booths')
    expect(store.boothForm).toBeNull()

    store.editBoothForm(booth())
    api.PUT.mockResolvedValueOnce(problem('This booth has sign-ups'))
    expect(await store.saveBooth()).toBe(false)
    expect(store.boothForm).not.toBeNull()
  })

  it('queues example gposes on the form, refusing what the server would', async () => {
    const store = useGposeStore()
    store.editBoothForm(
      booth({ examples: [{ id: 5, url: 'https://apps.example/images/gpose_examples/a.png' }] }),
    )
    const notify = vi.spyOn(useUiStore(), 'notify')
    const png = new File(['png'], 'shot.png', { type: 'image/png' })
    const gif = new File(['gif'], 'shot.gif', { type: 'image/gif' })
    await store.addExamples([png, gif])
    expect(store.boothForm!.addedExamples.map((a) => a.file.name)).toEqual(['shot.png'])
    // Previewed as a data: URL, which the page's policy allows.
    expect(store.boothForm!.addedExamples[0]!.preview).toMatch(/^data:image\/png;base64,/)
    expect(notify).toHaveBeenCalledWith(expect.stringContaining('shot.gif'), 'error')

    // No more than a booth shows.
    await store.addExamples(
      Array.from({ length: 12 }, (_, i) => new File(['p'], `p${i}.png`, { type: 'image/png' })),
    )
    expect(store.boothForm!.examples.length + store.boothForm!.addedExamples.length).toBe(12)

    store.removeExample(5)
    expect(store.boothForm!.examples).toEqual([])
    expect(store.boothForm!.removedExamples).toEqual([5])
    store.dropAddedExample(store.boothForm!.addedExamples[0]!.key)
    expect(store.boothForm!.addedExamples).toHaveLength(10)
  })

  it('removes then uploads the example gposes once the booth is saved', async () => {
    const store = useGposeStore()
    store.editBoothForm(
      booth({ examples: [{ id: 5, url: 'https://apps.example/images/gpose_examples/a.png' }] }),
    )
    store.removeExample(5)
    await store.addExamples([
      new File(['one'], 'one.png', { type: 'image/png' }),
      new File(['two'], 'two.webp', { type: 'image/webp' }),
    ])
    const order: string[] = []
    api.PUT.mockResolvedValueOnce(ok(booth()))
    api.DELETE.mockImplementationOnce(async () => {
      order.push('delete')
      return ok(null, 204)
    })
    apiUpload.mockImplementation(async (endpoint: string, form: FormData) => {
      order.push(`${endpoint} ${(form.get('image') as File).name}`)
      if ((form.get('image') as File).name === 'two.webp') {
        throw new Error('The example must be a PNG, JPEG or WebP image.')
      }
      return { id: 6, url: 'https://apps.example/images/gpose_examples/b.png' }
    })
    api.GET.mockResolvedValueOnce(ok(booth({ examples: [{ id: 6, url: 'b' }] })))
    api.GET.mockResolvedValueOnce(ok({ booths: [booth()] }))
    const notify = vi.spyOn(useUiStore(), 'notify')

    expect(await store.saveBooth()).toBe(true)
    expect(api.DELETE.mock.calls[0]?.[0]).toBe('/gpose-booths/{id}/examples/{exampleId}')
    expect(api.DELETE.mock.calls[0]?.[1]).toEqual({ params: { path: { id: 3, exampleId: 5 } } })
    expect(order).toEqual([
      'delete',
      'gpose-booths/3/examples one.png',
      'gpose-booths/3/examples two.webp',
    ])
    // The booth saved; the failed upload says so.
    expect(store.boothForm).toBeNull()
    expect(notify).toHaveBeenCalledWith(
      expect.stringMatching(/^Booth saved, but an example gpose failed: two\.webp/),
      'error',
    )
    apiUpload.mockReset()
  })

  it('changes, calls and deletes sign-ups, reading the list after a change', async () => {
    const store = useGposeStore()
    store.signups = [signup()]
    api.PATCH.mockResolvedValueOnce(ok(signup({ status: 'completed' })))
    api.GET.mockResolvedValueOnce(ok({ signups: [signup({ status: 'completed' })] }))
    expect(await store.changeSignup(signup(), { status: 'completed' })).toBe(true)
    expect(store.signups[0]?.status).toBe('completed')

    api.POST.mockResolvedValueOnce(ok(signup({ calledAt: '2026-08-01T18:00:00Z' })))
    await store.callSignup(signup())
    expect(api.POST.mock.calls[0]?.[0]).toBe('/gpose-booths/{id}/signups/{signupId}/call')
    expect(store.signups[0]?.calledAt).toBe('2026-08-01T18:00:00Z')

    api.DELETE.mockResolvedValueOnce(ok(null, 204))
    api.GET.mockResolvedValueOnce(ok({ signups: [] }))
    await store.deleteSignup(signup())
    expect(store.signups).toEqual([])
  })

  it("uploads a sign-up's gpose with its progress, and deletes it after asking", async () => {
    const store = useGposeStore()
    const done = signup({ status: 'completed' })
    store.signups = [done]
    const url = 'https://apps.example/api/v1/gpose-photos/0123456789abcdef0123456789abcdef'
    const withPhoto = { ...done, photoUrl: url, photoExpiresAt: '2026-08-02T18:00:00Z' }
    apiUpload.mockImplementationOnce(
      (_: string, __: FormData, opts: { onProgress?: (p: number) => void }) => {
        opts.onProgress?.(40)
        expect(store.photoUploading).toBe(8)
        expect(store.photoProgress).toBe(40)
        return Promise.resolve(withPhoto)
      },
    )
    const file = new File(['png'], 'shot.png', { type: 'image/png' })
    expect(await store.uploadPhoto(done, file)).toBe(true)
    expect(apiUpload.mock.calls[0]?.[0]).toBe('gpose-booths/3/signups/8/photo')
    expect((apiUpload.mock.calls[0]?.[1] as FormData).get('image')).toBe(file)
    expect(store.signups[0]?.photoUrl).toBe(url)
    expect(store.photoUploading).toBeNull()

    apiUpload.mockRejectedValueOnce(new Error('Mark the sign-up completed first.'))
    const notify = vi.spyOn(useUiStore(), 'notify')
    expect(await store.uploadPhoto(done, file)).toBe(false)
    expect(notify).toHaveBeenCalledWith('Mark the sign-up completed first.', 'error')

    api.DELETE.mockResolvedValueOnce(ok(null, 204))
    await store.deletePhoto(withPhoto)
    expect(api.DELETE.mock.calls[0]?.[0]).toBe('/gpose-booths/{id}/signups/{signupId}/photo')
    expect(store.signups[0]?.photoUrl).toBe('')
    expect(store.signups[0]?.photoExpiresAt).toBeNull()
  })

  it('signs a visitor up and remembers who it was', async () => {
    const store = useGposeStore()
    api.POST.mockResolvedValueOnce(
      ok({ id: 8, boothId: 3, typeName: 'Solo', waitlisted: true, status: 'waiting' }, 201),
    )
    const made = await store.signUp(
      { id: 3, title: 'Lantern Gpose' },
      { characterName: ' Aya ', world: 'Gilgamesh', typeId: 1, waitlist: true, slotStart: 'x' },
    )
    expect(made?.waitlisted).toBe(true)
    const body = (api.POST.mock.calls[0]?.[1] as { body: Record<string, unknown> }).body
    expect(body.slotStart).toBeUndefined()
    expect(body.characterName).toBe('Aya')
    expect(savedGposeSignup(3)?.name).toBe('Aya')

    api.POST.mockResolvedValueOnce(problem('This booth is full.'))
    expect(
      await store.signUp({ id: 3, title: 'x' }, { characterName: 'B', world: 'W', typeId: 1 }),
    ).toBeNull()
  })

  it('looks a visitor up, and answers null when the read fails', async () => {
    const store = useGposeStore()
    expect(await store.lookUp(3, '', 'Gilgamesh')).toEqual([])
    api.POST.mockResolvedValueOnce(ok({ signups: [{ id: 8 }] }))
    expect(await store.lookUp(3, 'Aya', 'Gilgamesh')).toHaveLength(1)
    api.POST.mockResolvedValueOnce(problem('Too many', 429))
    expect(await store.lookUp(3, 'Aya', 'Gilgamesh')).toBeNull()
  })

  it('reads a public booth, and says when it is gone', async () => {
    const store = useGposeStore()
    api.GET.mockResolvedValueOnce(problem('There is no such gpose booth.', 404))
    await store.loadPublicBooth(3)
    expect(store.publicNotFound).toBe(true)
  })
})
