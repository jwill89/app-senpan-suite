import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import {
  enableAutoUnmount,
  flushPromises,
  mount,
  type DOMWrapper,
  type VueWrapper,
} from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { GposeBooth, GposeSignup } from '@/api/client'

// The tab reads through the API client and uploads through apiUpload; only those
// calls are faked (unwrap is the real one).
const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) })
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

import GposeBoothsTab from '@/components/admin/GposeBoothsTab.vue'
import { useGposeStore } from '@/stores/gpose'
import { useUiStore } from '@/stores/ui'
import { axeFindings } from '@/__tests__/axe'
import { choose } from '@/__tests__/kitControls'
import { gposeBooth, gposeSignup } from '@/__tests__/gposeFixtures'
import { memoryRouter } from '@/__tests__/memoryRouter'
import { allByRole, allByText, byRole, hasRole, nameOf } from '@/__tests__/queries'

const SHOT = 'https://apps.example/api/v1/gpose-photos/0123456789abcdef0123456789abcdef'

let signups: GposeSignup[] = []
/** What the list read answers; the whole-booth read answers the one asked for. */
let booths: GposeBooth[] = []

enableAutoUnmount(afterEach)

async function mountTab(): Promise<VueWrapper> {
  // The admin shell loads the booths when the tab opens; the tab only shows them.
  await useGposeStore().loadBooths()
  const wrapper = mount(GposeBoothsTab, {
    attachTo: document.body,
    global: {
      plugins: [memoryRouter('gpose-booths', 'gpose-booth')],
      stubs: {
        MarkdownEditor: { props: ['modelValue'], template: '<textarea :value="modelValue" />' },
        ImagePicker: { template: '<div />' },
      },
    },
  })
  await flushPromises()
  return wrapper
}

async function press(scope: VueWrapper | DOMWrapper<Element>, name: string): Promise<void> {
  await byRole(scope, 'button', { name }).trigger('click')
  await flushPromises()
}

/** Opens the booth's sign-ups from the list, the way staff do. */
async function openBooth(): Promise<VueWrapper> {
  const wrapper = await mountTab()
  await press(wrapper, 'Lantern Gpose')
  return wrapper
}

/** The table row naming a character, a booth or a type. */
function rowOf(wrapper: VueWrapper, name: string): DOMWrapper<Element> {
  const row = allByRole(wrapper, 'row').find((tr) => tr.text().includes(name))
  if (!row) {
    throw new Error(`no row for ${name}`)
  }
  return row
}

beforeEach(() => {
  setActivePinia(createPinia())
  Object.values(api).forEach((fn) => fn.mockReset())
  apiUpload.mockReset()
  vi.spyOn(useUiStore(), 'confirm').mockResolvedValue(true)
  signups = []
  booths = [
    gposeBooth(),
    gposeBooth({
      id: 4,
      title: 'Spring Gpose',
      mode: 'timeslot',
      maxSignups: 0,
      status: 'closed',
      festivalMapId: 7,
      festivalMapName: 'Obon',
      occupantId: 11,
      stallName: 'Tea Bar',
      types: [{ typeId: 1, name: 'Solo', price: 5000, minutes: 30 }],
      windows: [{ startAt: '2026-04-01T18:00:00Z', endAt: '2026-04-01T20:00:00Z' }],
      bookedCount: 6,
    }),
  ]
  api.GET.mockImplementation(async (path: string, opts?: { params: { path: { id: number } } }) => {
    switch (path) {
      case '/gpose-booths':
        // A list row carries no types or open times: the whole booth does.
        return ok({ booths: booths.map((b) => ({ ...b, types: [], windows: [] })) })
      case '/gpose-booths/{id}':
        return ok(booths.find((b) => b.id === opts?.params.path.id))
      case '/gpose-booths/{id}/signups':
        return ok({ signups })
      case '/gpose-types':
        return ok({
          types: [
            { id: 1, name: 'Solo', createdAt: '2026-07-01T00:00:00Z', boothCount: 2 },
            { id: 2, name: 'Couple', createdAt: '2026-07-01T00:00:00Z', boothCount: 0 },
          ],
        })
      default:
        return ok({ maps: [] })
    }
  })
})

describe('the booth list', () => {
  it('lists the current booths and the closed ones, every action on the row', async () => {
    booths[0] = gposeBooth({ maxWaitlist: 3, waitlistCount: 1 })
    const wrapper = await mountTab()
    const current = byRole(wrapper, 'table', { name: 'Current booths' })
    expect(current.text()).toContain('Basic sign-up')
    expect(current.text()).toContain('2 of 5')
    expect(current.text()).toContain('1 of 3 waitlisted')
    expect(allByRole(rowOf(wrapper, 'Lantern Gpose'), 'button').map(nameOf)).toEqual([
      'Lantern Gpose',
      'Gposer Away Lantern Gpose',
      'Edit Lantern Gpose',
      'Duplicate Lantern Gpose',
      'Copy Link Lantern Gpose',
      'Close Lantern Gpose',
      'Delete Lantern Gpose',
    ])
    const closed = byRole(wrapper, 'table', { name: 'Closed booths' })
    expect(closed.text()).toContain('Timeslot sign-up')
    expect(closed.text()).toContain('Obon')
    expect(closed.text()).toContain('Tea Bar')
    expect(hasRole(closed, 'button', { name: 'Reopen Spring Gpose' })).toBe(true)
    // A closed booth is on no public page, so nobody is told its gposer is away.
    expect(hasRole(closed, 'button', { name: /^Gposer/, hidden: true })).toBe(false)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('searches both tables, by festival and stall as well as title', async () => {
    const wrapper = await mountTab()
    await byRole(wrapper, ['searchbox', 'textbox'], { name: 'Search booths' }).setValue('tea bar')
    await flushPromises()
    expect(wrapper.text()).toContain('No current booths match the search')
    expect(rowOf(wrapper, 'Spring Gpose').exists()).toBe(true)
  })

  it('marks the gposer away and back from the row', async () => {
    const wrapper = await mountTab()
    api.PATCH.mockResolvedValueOnce(ok(gposeBooth({ gposerAway: true })))
    await press(wrapper, 'Gposer Away Lantern Gpose')
    expect(api.PATCH).toHaveBeenCalledWith('/gpose-booths/{id}', {
      params: { path: { id: 3 } },
      body: { gposerAway: true },
    })
    expect(rowOf(wrapper, 'Lantern Gpose').text()).toContain('Yao Shi away')
    api.PATCH.mockResolvedValueOnce(ok(gposeBooth()))
    await press(wrapper, 'Gposer Back Lantern Gpose')
    expect(api.PATCH.mock.calls[1]?.[1]).toMatchObject({ body: { gposerAway: false } })
  })

  it('edits a booth from its row with its types, which the list leaves out', async () => {
    const wrapper = await mountTab()
    await press(wrapper, 'Edit Lantern Gpose')
    expect(hasRole(wrapper, 'heading', { name: 'Edit Gpose Booth' })).toBe(true)
    expect(useGposeStore().boothForm?.types).toHaveLength(1)
    await press(wrapper, 'Cancel')
    expect(hasRole(wrapper, 'heading', { name: 'Current booths' })).toBe(true)
  })

  it('duplicates a closed booth, without its dates or festival', async () => {
    const wrapper = await mountTab()
    await press(wrapper, 'Duplicate Spring Gpose')
    expect(hasRole(wrapper, 'heading', { name: 'New Gpose Booth' })).toBe(true)
    expect(useGposeStore().boothForm).toMatchObject({
      id: 0,
      title: 'Spring Gpose (Copy)',
      types: [{ typeId: 1, price: 5000, minutes: 30 }],
      windows: [],
      festivalMapId: null,
      occupantId: null,
    })
  })

  it('closes and deletes a booth from its row, asking by its name', async () => {
    const wrapper = await mountTab()
    api.POST.mockResolvedValueOnce(ok(gposeBooth({ status: 'closed' })))
    await press(wrapper, 'Close Lantern Gpose')
    expect(vi.mocked(useUiStore().confirm).mock.calls[0]?.[0]).toContain('"Lantern Gpose"')
    expect(api.POST.mock.calls[0]).toEqual([
      '/gpose-booths/{id}/close',
      { params: { path: { id: 3 } } },
    ])

    api.DELETE.mockResolvedValueOnce(ok(undefined, 204))
    await press(wrapper, 'Delete Spring Gpose')
    expect(vi.mocked(useUiStore().confirm).mock.calls[1]?.[0]).toContain('"Spring Gpose"')
    expect(api.DELETE.mock.calls[0]).toEqual([
      '/gpose-booths/{id}',
      { params: { path: { id: 4 } } },
    ])
    expect(wrapper.text()).toContain('No closed booths yet')
  })
})

describe("a booth's page", () => {
  it('works the line: calls, completes, and takes a payment', async () => {
    signups = [
      gposeSignup({ price: 5000 }),
      gposeSignup({ id: 9, characterName: 'Bo', position: 2, calledAt: '2026-08-01T13:00:00Z' }),
    ]
    const wrapper = await openBooth()
    const line = byRole(wrapper, 'table', { name: 'In line' })
    expect(rowOf(wrapper, 'Bo').text()).toContain('Called')
    expect(line.text()).toContain('5,000 gil')
    expect(await axeFindings(wrapper.element)).toEqual([])

    api.POST.mockResolvedValueOnce(ok({ ...signups[0]!, calledAt: '2026-08-01T14:00:00Z' }))
    await press(rowOf(wrapper, 'Aya'), 'Call')
    expect(api.POST.mock.calls[0]?.[0]).toBe('/gpose-booths/{id}/signups/{signupId}/call')

    api.PATCH.mockImplementation(async (_: string, init: { body: Partial<GposeSignup> }) =>
      ok(gposeSignup({ price: 5000, ...init.body })),
    )
    await press(rowOf(wrapper, 'Aya'), 'Aya: Unpaid')
    await press(rowOf(wrapper, 'Aya'), 'Complete')
    expect(api.PATCH.mock.calls.map((c) => (c[1] as { body: unknown }).body)).toEqual([
      { paid: true },
      { status: 'completed' },
    ])
  })

  it('puts a waitlisted person into a time their gpose fits', async () => {
    const starts = ['2026-08-01T18:00:00Z', '2026-08-01T18:30:00Z']
    booths = [gposeBooth({ mode: 'timeslot', maxWaitlist: 2 })]
    signups = [
      gposeSignup({ waitlisted: true, minutes: 30, assignableStarts: starts }),
      gposeSignup({ id: 9, characterName: 'Bo', waitlisted: true, position: 2 }),
    ]
    const wrapper = await openBooth()
    expect(rowOf(wrapper, 'Bo').text()).toContain('No time fits yet')
    expect(await axeFindings(wrapper.element)).toEqual([])

    const select = byRole(wrapper, 'combobox', { name: 'Time for Aya' })
    await choose(
      select,
      new Date(starts[1]!).toLocaleString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      }),
    )
    api.PATCH.mockResolvedValueOnce(ok(gposeSignup({ slotStart: starts[1]! })))
    await press(rowOf(wrapper, 'Aya'), 'Assign')
    expect(api.PATCH.mock.calls[0]?.[1]).toMatchObject({ body: { slotStart: starts[1] } })
  })

  it('marks the gposer away from a switch', async () => {
    const wrapper = await openBooth()
    const toggle = byRole(wrapper, 'switch', { name: 'Yao Shi is away' })
    expect(toggle.attributes('aria-checked')).toBe('false')
    api.PATCH.mockResolvedValueOnce(ok(gposeBooth({ gposerAway: true })))
    await toggle.trigger('click')
    await flushPromises()
    expect(api.PATCH.mock.calls[0]?.[1]).toMatchObject({ body: { gposerAway: true } })
    expect(byRole(wrapper, 'switch', { name: 'Yao Shi is away' }).attributes('aria-checked')).toBe(
      'true',
    )
  })

  it('shows a kept place, counts it as taken, and frees it on request', async () => {
    signups = [gposeSignup({ characterName: 'Cy', status: 'no_show', placeKept: true })]
    const wrapper = await openBooth()
    expect(rowOf(wrapper, 'Cy').text()).toContain('Place kept')
    expect(wrapper.text()).toContain('1 of 5')
    api.PATCH.mockResolvedValueOnce(ok(gposeSignup({ status: 'no_show' })))
    await press(rowOf(wrapper, 'Cy'), 'Free Place')
    expect(api.PATCH.mock.calls[0]?.[1]).toMatchObject({ body: { freePlace: true } })
  })

  it('goes back to the list once the booth on its page is deleted', async () => {
    const wrapper = await openBooth()
    api.DELETE.mockResolvedValueOnce(ok(undefined, 204))
    await press(wrapper, 'Delete')
    expect(hasRole(wrapper, 'heading', { name: 'Current booths' })).toBe(true)
  })
})

describe("a finished sign-up's gpose", () => {
  beforeEach(() => {
    signups = [
      gposeSignup({ status: 'completed' }),
      gposeSignup({
        id: 9,
        characterName: 'Bo',
        status: 'completed',
        photoUrl: SHOT,
        photoExpiresAt: '2026-08-02T18:00:00Z',
      }),
      gposeSignup({ id: 10, characterName: 'Cy', status: 'no_show' }),
    ]
  })

  it('is uploaded for a completed one, and shown with view, replace and delete once sent', async () => {
    const wrapper = await openBooth()
    expect(hasRole(rowOf(wrapper, 'Aya'), 'button', { name: "Upload Aya's gpose" })).toBe(true)
    const bo = rowOf(wrapper, 'Bo')
    expect(byRole(bo, 'link', { name: "View Bo's gpose" }).attributes('href')).toBe(SHOT)
    expect(hasRole(bo, 'button', { name: "Replace Bo's gpose" })).toBe(true)
    expect(bo.text()).toContain('Until')
    // A booth with no webhook posts nothing, so says nothing about it.
    expect(hasRole(bo, 'button', { name: "Post Bo's gpose to Discord", hidden: true })).toBe(false)
    expect(bo.text()).not.toContain('Posted')
    // A no-show has no gpose to take.
    expect(hasRole(rowOf(wrapper, 'Cy'), 'button', { name: /gpose/, hidden: true })).toBe(false)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('sends the file picked for that sign-up', async () => {
    const wrapper = await openBooth()
    const input = wrapper.get<HTMLInputElement>('input[type="file"]')
    // jsdom opens no file picker, so the click is only watched.
    const click = vi.spyOn(input.element, 'click').mockImplementation(() => undefined)
    await press(rowOf(wrapper, 'Aya'), "Upload Aya's gpose")
    expect(click).toHaveBeenCalled()

    const file = new File(['png'], 'shot.png', { type: 'image/png' })
    Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
    apiUpload.mockResolvedValueOnce({ ...signups[0]!, photoUrl: SHOT })
    await input.trigger('change')
    await flushPromises()
    expect(apiUpload.mock.calls[0]?.[0]).toBe('gpose-booths/3/signups/8/photo')
    expect((apiUpload.mock.calls[0]?.[1] as FormData).get('image')).toBe(file)
    expect(hasRole(rowOf(wrapper, 'Aya'), 'link', { name: "View Aya's gpose" })).toBe(true)
  })

  it('is posted to Discord again when its post failed, at a booth with a webhook', async () => {
    booths = [gposeBooth({ webhookUrl: 'https://discord.com/api/webhooks/1/abc' })]
    signups.push(gposeSignup({ ...signups[1], id: 11, characterName: 'Di', photoPosted: true }))
    const wrapper = await openBooth()
    expect(rowOf(wrapper, 'Di').text()).toContain('Posted to Discord')
    expect(await axeFindings(wrapper.element)).toEqual([])

    api.POST.mockResolvedValueOnce(ok({ ...signups[1]!, photoPosted: true }))
    await press(rowOf(wrapper, 'Bo'), "Post Bo's gpose to Discord")
    expect(api.POST).toHaveBeenCalledWith('/gpose-booths/{id}/signups/{signupId}/photo/post', {
      params: { path: { id: 3, signupId: 9 } },
    })
    expect(rowOf(wrapper, 'Bo').text()).toContain('Posted to Discord')
  })

  it('is deleted after asking', async () => {
    const wrapper = await openBooth()
    api.DELETE.mockResolvedValueOnce(ok(null, 204))
    await press(rowOf(wrapper, 'Bo'), "Delete Bo's gpose")
    expect(api.DELETE.mock.calls[0]?.[0]).toBe('/gpose-booths/{id}/signups/{signupId}/photo')
    expect(hasRole(rowOf(wrapper, 'Bo'), 'button', { name: "Upload Bo's gpose" })).toBe(true)
  })
})

describe('the gpose types', () => {
  it('are added, renamed in their row, and deleted once no booth offers them', async () => {
    const wrapper = await mountTab()
    await press(wrapper, 'Manage Types')
    expect(allByText(wrapper, 'A type can be deleted once no booth offers it.')).toHaveLength(1)
    expect(byRole(wrapper, 'button', { name: 'Delete Solo' }).attributes('disabled')).toBeDefined()
    expect(await axeFindings(wrapper.element)).toEqual([])

    api.POST.mockResolvedValueOnce(ok({}, 201))
    await byRole(wrapper, 'textbox', { name: 'Name' }).setValue(' Group ')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(api.POST.mock.calls[0]).toEqual(['/gpose-types', { body: { name: 'Group' } }])

    await press(wrapper, 'Rename Couple')
    await byRole(wrapper, 'textbox', { name: 'New name for Couple' }).setValue('Pair')
    expect(await axeFindings(wrapper.element)).toEqual([])
    api.PUT.mockResolvedValueOnce(ok({}))
    await press(wrapper, 'Save')
    expect(api.PUT.mock.calls[0]?.[1]).toEqual({
      params: { path: { id: 2 } },
      body: { name: 'Pair' },
    })

    api.DELETE.mockResolvedValueOnce(ok(undefined, 204))
    await press(wrapper, 'Delete Couple')
    expect(api.DELETE.mock.calls[0]?.[0]).toBe('/gpose-types/{id}')
    await press(wrapper, 'Back')
    expect(hasRole(wrapper, 'heading', { name: 'Current booths' })).toBe(true)
  })
})
