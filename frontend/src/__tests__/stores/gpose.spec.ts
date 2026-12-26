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
import { gposeBooth, gposeSignup } from '@/__tests__/gposeFixtures'
import { lastToast } from '../toasts'

/** A timeslot booth at a festival's stall, which has every part a form carries. */
function booth(over: Partial<GposeBooth> = {}): GposeBooth {
  return gposeBooth({
    mode: 'timeslot',
    maxSignups: 0,
    maxWaitlist: 2,
    festivalMapId: 7,
    festivalMapName: 'Obon',
    occupantId: 11,
    stallName: 'Tea Bar',
    types: [{ typeId: 1, name: 'Solo', price: 5000, minutes: 30 }],
    windows: [{ startAt: '2026-08-01T18:00:00Z', endAt: '2026-08-01T20:00:00Z' }],
    bookedCount: 0,
    ...over,
  })
}

function signup(over: Partial<GposeSignup> = {}): GposeSignup {
  return gposeSignup({ price: 5000, minutes: 30, ...over })
}

describe('gpose helpers', () => {
  it('turns a booth into its form and back, keeping only what its mode uses', () => {
    const form = gposeBoothForm(booth())
    expect(form.windows).toHaveLength(1)
    expect(form.types[0]).toEqual({ typeId: 1, price: 5000, minutes: 30 })
    const body = gposeBoothInput(form)
    expect(body.maxSignups).toBe(0)
    expect(body.windows[0]?.startAt).toBe('2026-08-01T18:00:00Z')
    expect(body.occupantId).toBe(11)
    expect(body.availableFrom).toBeNull()
    expect(body.availableTo).toBeNull()

    // The sign-up window and the examples go both ways.
    const windowed = gposeBoothForm(
      booth({
        availableFrom: '2026-08-01T17:00:00Z',
        availableTo: '2026-08-01T21:00:00Z',
        examples: ['images/gpose_examples/a.png', 'images/raffles/b.webp'],
      }),
    )
    const windowedBody = gposeBoothInput(windowed)
    expect(windowedBody.availableFrom).toBe('2026-08-01T17:00:00Z')
    expect(windowedBody.availableTo).toBe('2026-08-01T21:00:00Z')
    expect(windowedBody.examples).toEqual(['images/gpose_examples/a.png', 'images/raffles/b.webp'])

    const basic = { ...form, mode: 'basic' as const, maxSignups: 0, festivalMapId: null }
    const sent = gposeBoothInput(basic)
    expect(sent.maxSignups).toBe(1)
    expect(sent.windows).toEqual([])
    expect(sent.types[0]?.minutes).toBe(0)
    expect(sent.occupantId).toBeNull()
    expect(emptyGposeBoothForm().mode).toBe('basic')
  })

  it('sends the gposer and the turn details trimmed, Yao Shi for a blank name', () => {
    expect(emptyGposeBoothForm().gposerName).toBe('Yao Shi')
    const form = gposeBoothForm(booth({ gposerName: 'Mira Sol', turnDetails: 'Come up!' }))
    expect(form).toMatchObject({ gposerName: 'Mira Sol', turnDetails: 'Come up!' })
    const body = gposeBoothInput({ ...form, gposerName: '  ', turnDetails: '  Bring a friend \n' })
    expect(body.gposerName).toBe('Yao Shi')
    expect(body.turnDetails).toBe('Bring a friend')
    // A copy keeps them: they are the booth's, not the festival's.
    expect(copyGposeBoothForm(booth({ gposerName: 'Mira Sol' })).gposerName).toBe('Mira Sol')
  })

  it('sends the Discord webhook trimmed, and a copy keeps it', () => {
    const hook = 'https://discord.com/api/webhooks/1/abc'
    expect(emptyGposeBoothForm().webhookUrl).toBe('')
    const form = gposeBoothForm(booth({ webhookUrl: hook }))
    expect(form.webhookUrl).toBe(hook)
    expect(gposeBoothInput({ ...form, webhookUrl: `  ${hook} ` }).webhookUrl).toBe(hook)
    expect(copyGposeBoothForm(booth({ webhookUrl: hook })).webhookUrl).toBe(hook)
  })

  it('copies a booth as a new one, without its dates or festival', () => {
    const copy = copyGposeBoothForm(
      booth({
        examples: ['images/gpose_examples/a.png'],
        availableFrom: '2026-08-01T17:00:00Z',
        availableTo: '2026-08-01T21:00:00Z',
      }),
    )
    expect(copy.id).toBe(0)
    expect(copy.title).toBe('Lantern Gpose (Copy)')
    // What it offers, and at what price and length, carries over.
    expect(copy.mode).toBe('timeslot')
    expect(copy.maxWaitlist).toBe(2)
    expect(copy.types).toEqual([{ typeId: 1, price: 5000, minutes: 30 }])
    // Last festival's sign-up window, open times and stall don't.
    expect(copy.windows).toEqual([])
    expect(copy.availableFrom).toBe('')
    expect(copy.availableTo).toBe('')
    expect(copy.festivalMapId).toBeNull()
    expect(copy.occupantId).toBeNull()
    // Its example gposes are library pictures, which any booth may show.
    expect(copy.examples).toEqual(['images/gpose_examples/a.png'])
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

  it('loads booths and counts the open ones', async () => {
    api.GET.mockResolvedValueOnce(ok({ booths: [booth(), booth({ id: 4, status: 'closed' })] }))
    const store = useGposeStore()
    await store.loadBooths()
    expect(store.openBooths.map((b) => b.id)).toEqual([3])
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

    api.GET.mockResolvedValueOnce(ok(booth()))
    expect(await store.openBoothForm(booth())).toBe(true)
    api.PUT.mockResolvedValueOnce(problem('This booth has sign-ups'))
    expect(await store.saveBooth()).toBe(false)
    expect(store.boothForm).not.toBeNull()
  })

  it('fills the form from the whole booth, not the row, and opens nothing when it fails', async () => {
    const store = useGposeStore()
    const row = booth({ types: [], windows: [] })
    api.GET.mockResolvedValueOnce(ok(booth()))
    expect(await store.openBoothForm(row, true)).toBe(true)
    expect(store.boothForm).toMatchObject({ id: 0, title: 'Lantern Gpose (Copy)', windows: [] })
    expect(store.boothForm!.types).toHaveLength(1)

    store.cancelBoothForm()
    api.GET.mockResolvedValueOnce(problem('There is no such booth.', 404))
    expect(await store.openBoothForm(row)).toBe(false)
    expect(store.boothForm).toBeNull()
  })

  it('saves the example gposes with the booth, as library paths', async () => {
    const store = useGposeStore()
    api.GET.mockResolvedValueOnce(ok(booth({ examples: ['images/gpose_examples/a.png'] })))
    await store.openBoothForm(booth())
    store.boothForm!.examples = [...store.boothForm!.examples, 'images/raffles/b.webp']
    api.PUT.mockResolvedValueOnce(ok(booth()))
    api.GET.mockResolvedValueOnce(ok({ booths: [booth()] }))
    expect(await store.saveBooth()).toBe(true)
    expect(api.PUT.mock.calls[0]?.[1]?.body.examples).toEqual([
      'images/gpose_examples/a.png',
      'images/raffles/b.webp',
    ])
    // Nothing is uploaded: the pictures are already in the library.
    expect(apiUpload).not.toHaveBeenCalled()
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

  it("asks before freeing a basic booth's place, and keeps it used on a no", async () => {
    const store = useGposeStore()
    const confirm = vi.mocked(useUiStore().confirm)
    store.selectedBooth = booth({ mode: 'basic', maxSignups: 5 })
    store.signups = [signup(), signup({ id: 9, waitlisted: true })]
    api.PATCH.mockResolvedValue(ok(signup({ status: 'no_show', placeKept: true })))
    api.GET.mockResolvedValue(ok({ signups: [] }))

    confirm.mockResolvedValueOnce(false)
    await store.setSignupStatus(signup(), 'no_show')
    expect(confirm.mock.calls[0]?.[0]).toContain('The first person on the waitlist moves into it.')
    expect(api.PATCH.mock.calls[0]?.[1]?.body).toEqual({ status: 'no_show', freePlace: false })

    confirm.mockResolvedValueOnce(true)
    await store.setSignupStatus(signup(), 'canceled')
    expect(api.PATCH.mock.calls[1]?.[1]?.body).toEqual({ status: 'canceled', freePlace: true })

    // Nothing to ask: done, a waitlisted person, or a timeslot booth.
    confirm.mockClear()
    await store.setSignupStatus(signup(), 'completed')
    await store.setSignupStatus(signup({ waitlisted: true }), 'canceled')
    store.selectedBooth = booth({ mode: 'timeslot' })
    await store.setSignupStatus(signup(), 'no_show')
    expect(confirm).not.toHaveBeenCalled()
    expect(api.PATCH.mock.calls.slice(2).map((c) => c[1]?.body)).toEqual([
      { status: 'completed' },
      { status: 'canceled' },
      { status: 'no_show' },
    ])

    await store.freePlace(signup({ status: 'no_show', placeKept: true }))
    expect(api.PATCH.mock.calls[5]?.[1]?.body).toEqual({ freePlace: true })
  })

  it('marks the gposer away and back', async () => {
    const store = useGposeStore()
    store.selectedBooth = booth()
    store.booths = [booth()]
    api.PATCH.mockResolvedValueOnce(ok(booth({ gposerAway: true })))
    await store.setGposerAway(booth(), true)
    expect(api.PATCH).toHaveBeenCalledWith('/gpose-booths/{id}', {
      params: { path: { id: 3 } },
      body: { gposerAway: true },
    })
    expect(store.selectedBooth.gposerAway).toBe(true)
    expect(store.booths[0]?.gposerAway).toBe(true)
    expect(lastToast()?.title).toBe('Yao Shi is marked away: visitors see gposes are on hold')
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

  it("says when an upload's post to Discord failed, and posts it again", async () => {
    const store = useGposeStore()
    store.selectedBooth = booth({ webhookUrl: 'https://discord.com/api/webhooks/1/abc' })
    const done = signup({ status: 'completed' })
    store.signups = [done]
    const url = 'https://apps.example/api/v1/gpose-photos/0123456789abcdef0123456789abcdef'
    const unposted = { ...done, photoUrl: url, photoExpiresAt: '2026-08-02T18:00:00Z' }
    const notify = vi.spyOn(useUiStore(), 'notify')

    apiUpload.mockResolvedValueOnce(unposted)
    const file = new File(['png'], 'shot.png', { type: 'image/png' })
    expect(await store.uploadPhoto(done, file)).toBe(true)
    expect(notify).toHaveBeenLastCalledWith(
      "Gpose sent to Aya, but it couldn't be posted to Discord. Post it again from its row.",
      'error',
    )

    api.POST.mockResolvedValueOnce(ok({ ...unposted, photoPosted: true }))
    await store.postPhoto(unposted)
    expect(api.POST).toHaveBeenCalledWith('/gpose-booths/{id}/signups/{signupId}/photo/post', {
      params: { path: { id: 3, signupId: 8 } },
    })
    expect(store.signups[0]?.photoPosted).toBe(true)
    expect(store.photoPosting).toBeNull()
    expect(notify).toHaveBeenLastCalledWith("Aya's gpose posted to Discord", 'success')

    api.POST.mockResolvedValueOnce(problem('Discord is unreachable right now.', 503))
    await store.postPhoto(unposted)
    expect(notify).toHaveBeenLastCalledWith('Discord is unreachable right now.', 'error')

    // A post that worked is a plain success.
    apiUpload.mockResolvedValueOnce({ ...unposted, photoPosted: true })
    await store.uploadPhoto(done, file)
    expect(notify).toHaveBeenLastCalledWith('Gpose sent to Aya', 'success')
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
