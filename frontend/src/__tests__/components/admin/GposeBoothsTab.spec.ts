import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import {
  DOMWrapper,
  enableAutoUnmount,
  flushPromises,
  mount,
  type VueWrapper,
} from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { GposeBooth, GposeSignup } from '@/api/client'

// The tab reads through the API client and uploads through apiUpload; only those
// calls are faked (unwrap is the real one).
const ok = (data: unknown) => ({ data, response: new Response(null, { status: 200 }) })
const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), DELETE: vi.fn() }))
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
import {
  allByRole,
  allByText,
  byRole,
  byText,
  hasRole,
  nameOf,
  type Role,
} from '@/__tests__/queries'

type Scope = VueWrapper | DOMWrapper<Element>

/**
 * What sits under one heading and before the next named one, with `role`: a part of the
 * page as a screen reader reads on from a heading.
 */
function between(scope: Scope, from: string, to: string, role: Role): DOMWrapper<Element>[] {
  const start = byRole(scope, 'heading', { name: from }).element
  const end = byRole(scope, 'heading', { name: to }).element
  return allByRole(scope, role).filter(
    ({ element }) =>
      (start.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 &&
      (end.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_PRECEDING) !== 0,
  )
}

/**
 * The current booths' cards: a button each today, a link once the list is drawn with the
 * component kit's link cards.
 */
function boothCards(wrapper: VueWrapper): DOMWrapper<Element>[] {
  return between(wrapper, 'Current Booths', 'Closed Booths', ['button', 'link'])
}

/** The booth's card that reads `title`. */
function boothCard(wrapper: VueWrapper, title: string): DOMWrapper<Element> {
  const found = boothCards(wrapper).find((c) => c.text().includes(title))
  if (!found) {
    throw new Error(`no card for ${title}`)
  }
  return found
}

/**
 * The row of buttons a booth's page opens with: the box that holds its Edit button. The row
 * has no role or name of its own, so it is found by what it holds.
 */
function detailToolbar(wrapper: VueWrapper): DOMWrapper<Element> {
  return new DOMWrapper(byRole(wrapper, 'button', { name: 'Edit' }).element.parentElement)
}

const SHOT = 'https://apps.example/api/v1/gpose-photos/0123456789abcdef0123456789abcdef'

const booth: GposeBooth = {
  id: 3,
  title: 'Lantern Gpose',
  description: '',
  mode: 'basic',
  gposerName: 'Yao Shi',
  gposerAway: false,
  turnDetails: '',
  webhookUrl: '',
  maxSignups: 5,
  maxWaitlist: 0,
  perPerson: 1,
  slotStep: 15,
  availableFrom: null,
  availableTo: null,
  status: 'open',
  festivalMapId: null,
  festivalMapName: '',
  occupantId: null,
  stallName: '',
  createdAt: '2026-07-01T00:00:00Z',
  types: [{ typeId: 1, name: 'Solo', price: 0, minutes: 0 }],
  windows: [],
  examples: [],
  bookedCount: 2,
  waitlistCount: 0,
  waitingCount: 0,
  coverImage: '',
}

function signup(over: Partial<GposeSignup>): GposeSignup {
  return {
    id: 8,
    boothId: 3,
    typeId: 1,
    typeName: 'Solo',
    price: 0,
    minutes: 0,
    characterName: 'Aya',
    world: 'Gilgamesh',
    waitlisted: false,
    placeKept: false,
    position: 0,
    slotStart: null,
    slotEnd: null,
    status: 'completed',
    paid: false,
    calledAt: null,
    createdAt: '2026-08-01T12:00:00Z',
    assignableStarts: [],
    photoUrl: '',
    photoExpiresAt: null,
    photoPosted: false,
    ...over,
  }
}

let signups: GposeSignup[] = []
/** What the list read answers; the whole-booth read answers the one asked for. */
let booths: GposeBooth[] = []

// Each test's tab leaves the page: the switch's label has a fixed id, which a tab left
// behind would answer for.
enableAutoUnmount(afterEach)

/** Opens the booth's sign-ups from the list, the way staff do. */
async function openBooth(): Promise<VueWrapper> {
  // The admin shell loads the booths when the tab opens; the tab only shows them.
  await useGposeStore().loadBooths()
  const wrapper = mount(GposeBoothsTab, { attachTo: document.body })
  await flushPromises()
  await boothCard(wrapper, 'Lantern Gpose').trigger('click')
  await flushPromises()
  return wrapper
}

/** The table row naming a character. */
function rowOf(wrapper: VueWrapper, name: string) {
  const row = allByRole(wrapper, 'row').find((tr) => tr.text().includes(name))
  if (!row) {
    throw new Error(`no row for ${name}`)
  }
  return row
}

/** Whether a row says its gpose was posted, in a word of its own (a badge today). */
function saysPosted(row: ReturnType<typeof rowOf>): boolean {
  return allByText(row, 'Posted').length > 0
}

beforeEach(() => {
  setActivePinia(createPinia())
  Object.values(api).forEach((fn) => fn.mockReset())
  apiUpload.mockReset()
  signups = [
    signup({ id: 8, characterName: 'Aya' }),
    signup({ id: 9, characterName: 'Bo', photoUrl: SHOT, photoExpiresAt: '2026-08-02T18:00:00Z' }),
    signup({ id: 10, characterName: 'Cy', status: 'no_show' }),
  ]
  booths = [booth]
  api.GET.mockImplementation(async (path: string, opts?: { params?: { path?: { id?: number } } }) =>
    ok(
      path === '/gpose-booths'
        ? // A list row carries no types or open times: the whole booth does.
          { booths: booths.map((b) => ({ ...b, types: [], windows: [] })) }
        : path === '/gpose-booths/{id}'
          ? (booths.find((b) => b.id === opts?.params?.path?.id) ?? booth)
          : { signups },
    ),
  )
})

describe("a finished sign-up's gpose", () => {
  it('is uploaded for a completed one, and shown with view, replace and delete once sent', async () => {
    const wrapper = await openBooth()
    expect(hasRole(rowOf(wrapper, 'Aya'), 'button', { name: "Upload Aya's gpose" })).toBe(true)
    const bo = rowOf(wrapper, 'Bo')
    expect(byRole(bo, 'link', { name: "View Bo's gpose" }).attributes('href')).toBe(SHOT)
    expect(hasRole(bo, 'button', { name: "Replace Bo's gpose" })).toBe(true)
    expect(bo.text()).toContain('Until')
    // A booth with no webhook posts nothing, so says nothing about it.
    expect(hasRole(bo, 'button', { name: "Post Bo's gpose to Discord", hidden: true })).toBe(false)
    expect(saysPosted(bo)).toBe(false)
    // A no-show has no gpose to take.
    expect(hasRole(rowOf(wrapper, 'Cy'), 'button', { name: /gpose/, hidden: true })).toBe(false)
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })

  it('sends the file picked for that sign-up', async () => {
    const wrapper = await openBooth()
    const input = wrapper.get<HTMLInputElement>('input[type="file"]')
    // jsdom opens no file picker, so the click is only watched.
    const click = vi.spyOn(input.element, 'click').mockImplementation(() => undefined)
    await byRole(rowOf(wrapper, 'Aya'), 'button', { name: "Upload Aya's gpose" }).trigger('click')
    expect(click).toHaveBeenCalled()

    const file = new File(['png'], 'shot.png', { type: 'image/png' })
    Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
    apiUpload.mockResolvedValueOnce(signups[0] && { ...signups[0], photoUrl: SHOT })
    await input.trigger('change')
    await flushPromises()
    expect(apiUpload.mock.calls[0]?.[0]).toBe('gpose-booths/3/signups/8/photo')
    expect((apiUpload.mock.calls[0]?.[1] as FormData).get('image')).toBe(file)
    expect(hasRole(rowOf(wrapper, 'Aya'), 'link', { name: "View Aya's gpose" })).toBe(true)
    wrapper.unmount()
  })

  it('is posted to Discord again when its post failed, at a booth with a webhook', async () => {
    booths = [{ ...booth, webhookUrl: 'https://discord.com/api/webhooks/1/abc' }]
    signups.push(
      signup({
        id: 11,
        characterName: 'Di',
        photoUrl: SHOT,
        photoExpiresAt: '2026-08-02T18:00:00Z',
        photoPosted: true,
      }),
    )
    const wrapper = await openBooth()
    expect(saysPosted(rowOf(wrapper, 'Di'))).toBe(true)
    const post = byRole(rowOf(wrapper, 'Bo'), 'button', { name: "Post Bo's gpose to Discord" })
    expect(await axeFindings(wrapper.element)).toEqual([])

    const bo = signups[1]
    api.POST.mockResolvedValueOnce(ok(bo && { ...bo, photoPosted: true }))
    await post.trigger('click')
    await flushPromises()
    expect(api.POST).toHaveBeenCalledWith('/gpose-booths/{id}/signups/{signupId}/photo/post', {
      params: { path: { id: 3, signupId: 9 } },
    })
    expect(saysPosted(rowOf(wrapper, 'Bo'))).toBe(true)
    wrapper.unmount()
  })

  it('is deleted after asking', async () => {
    vi.spyOn(useUiStore(), 'confirm').mockResolvedValue(true)
    const wrapper = await openBooth()
    api.DELETE.mockResolvedValueOnce({ data: null, response: new Response(null, { status: 204 }) })
    await byRole(rowOf(wrapper, 'Bo'), 'button', { name: "Delete Bo's gpose" }).trigger('click')
    await flushPromises()
    expect(api.DELETE.mock.calls[0]?.[0]).toBe('/gpose-booths/{id}/signups/{signupId}/photo')
    expect(hasRole(rowOf(wrapper, 'Bo'), 'button', { name: "Upload Bo's gpose" })).toBe(true)
    wrapper.unmount()
  })
})

describe("the booth's gposer and kept places", () => {
  it('marks the gposer away from a switch', async () => {
    const wrapper = await openBooth()
    const toggle = byRole(wrapper, 'switch')
    expect(toggle.attributes('aria-checked')).toBe('false')
    expect(wrapper.text()).toContain('Yao Shi is away')
    expect(nameOf(toggle)).toBe('Yao Shi is away')
    api.PATCH.mockResolvedValueOnce(ok({ ...booth, gposerAway: true }))
    await toggle.trigger('click')
    await flushPromises()
    expect(api.PATCH.mock.calls[0]?.[1]).toMatchObject({ body: { gposerAway: true } })
    expect(byRole(wrapper, 'switch', { name: 'Yao Shi is away' }).attributes('aria-checked')).toBe(
      'true',
    )
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })

  it('shows a kept place, counts it as taken, and frees it on request', async () => {
    signups = [signup({ id: 10, characterName: 'Cy', status: 'no_show', placeKept: true })]
    const wrapper = await openBooth()
    expect(rowOf(wrapper, 'Cy').text()).toContain('Place kept')
    expect(wrapper.text()).toContain('1 of 5 places taken')
    api.PATCH.mockResolvedValueOnce(ok(signup({ id: 10, status: 'no_show' })))
    await byRole(rowOf(wrapper, 'Cy'), 'button', { name: 'Free Place' }).trigger('click')
    await flushPromises()
    expect(api.PATCH.mock.calls[0]?.[1]).toMatchObject({ body: { freePlace: true } })
    wrapper.unmount()
  })
})

const closedBooth: GposeBooth = {
  ...booth,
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
}

/** Mounts the tab on its list, with the form stubbed. */
async function mountList(): Promise<VueWrapper> {
  // The admin shell loads the booths when the tab opens; the tab only shows them.
  await useGposeStore().loadBooths()
  const wrapper = mount(GposeBoothsTab, {
    attachTo: document.body,
    global: {
      stubs: {
        GposeBoothFormTab: {
          name: 'GposeBoothFormTab',
          emits: ['saved', 'cancel'],
          template: '<div />',
        },
      },
    },
  })
  await flushPromises()
  return wrapper
}

/** The whole-booth reads made, by booth id. */
function boothReads(): unknown[] {
  return api.GET.mock.calls
    .filter((c) => c[0] === '/gpose-booths/{id}')
    .map((c) => (c[1] as { params: { path: { id: number } } }).params.path.id)
}

describe('the booth list', () => {
  beforeEach(() => {
    vi.spyOn(useUiStore(), 'confirm').mockResolvedValue(true)
    booths = [booth, closedBooth]
  })

  it('shows each open booth as a card that opens its sign-ups', async () => {
    const wrapper = await mountList()
    const cards = boothCards(wrapper)
    expect(cards).toHaveLength(1)
    const card = cards[0]!
    expect(byRole(card, 'heading').text()).toBe('Lantern Gpose')
    // Its mode, in a word of its own (a badge today).
    expect(byText(card, 'Basic').exists()).toBe(true)
    expect(card.text()).toContain('2 of 5 places taken')
    expect(await axeFindings(wrapper.element)).toEqual([])

    await card.trigger('keydown', { key: 'Enter' })
    await flushPromises()
    // The list is gone, its cards with it.
    expect(hasRole(wrapper, 'heading', { name: 'Current Booths', hidden: true })).toBe(false)
    expect(boothReads()).toEqual([3])
    expect(api.GET.mock.calls.some((c) => c[0] === '/gpose-booths/{id}/signups')).toBe(true)
    // The detail's toolbar, in the Raffles page's order.
    expect(allByRole(detailToolbar(wrapper), 'button').map(nameOf)).toEqual([
      'Edit',
      'Duplicate',
      'Copy Link',
      'Close',
      'Delete',
    ])
    wrapper.unmount()
  })

  it("shows a booth's first example on its card, and no picture without one", async () => {
    booths = [
      { ...booth, coverImage: 'images/gpose_examples/a.webp' },
      { ...booth, id: 5, title: 'Plain Gpose' },
      closedBooth,
    ]
    const wrapper = await mountList()
    const card = (title: string) => boothCard(wrapper, title)
    expect(byRole(card('Lantern Gpose'), 'img', { name: 'Example gpose' }).attributes('src')).toBe(
      '/images/gpose_examples/a.webp',
    )
    expect(hasRole(card('Plain Gpose'), 'img', { hidden: true })).toBe(false)
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })

  it('lists the closed booths in a table that searches them', async () => {
    const wrapper = await mountList()
    const row = rowOf(wrapper, 'Spring Gpose')
    expect(row.text()).toContain('Timeslot')
    expect(row.text()).toContain('6 booked')
    expect(row.text()).toContain('Obon - Tea Bar')
    expect(allByRole(row, 'button').map(nameOf)).toEqual([
      'View Spring Gpose',
      'Copy Spring Gpose to a new booth',
      'Delete Spring Gpose',
    ])
    expect(await axeFindings(wrapper.element)).toEqual([])

    const search = byRole(wrapper, ['searchbox', 'textbox'], { name: 'Search closed booths' })
    await search.setValue('lantern')
    expect(wrapper.text()).toContain('No closed booths match your search.')
    // The festival and stall are searched as well as the title.
    await search.setValue('tea bar')
    expect(rowOf(wrapper, 'Spring Gpose').exists()).toBe(true)
    wrapper.unmount()
  })

  it('copies a closed booth into a new one, read whole, without its dates or festival', async () => {
    const wrapper = await mountList()
    await byRole(rowOf(wrapper, 'Spring Gpose'), 'button', {
      name: 'Copy Spring Gpose to a new booth',
    }).trigger('click')
    await flushPromises()
    expect(boothReads()).toEqual([4])
    expect(wrapper.findComponent({ name: 'GposeBoothFormTab' }).exists()).toBe(true)
    const form = useGposeStore().boothForm
    expect(form?.id).toBe(0)
    expect(form?.title).toBe('Spring Gpose (Copy)')
    expect(form?.types).toEqual([{ typeId: 1, price: 5000, minutes: 30 }])
    expect(form?.windows).toEqual([])
    expect(form?.festivalMapId).toBeNull()
    expect(form?.occupantId).toBeNull()
    wrapper.unmount()
  })

  it('deletes a closed booth after asking', async () => {
    const wrapper = await mountList()
    api.DELETE.mockResolvedValueOnce({ data: null, response: new Response(null, { status: 204 }) })
    await byRole(rowOf(wrapper, 'Spring Gpose'), 'button', { name: 'Delete Spring Gpose' }).trigger(
      'click',
    )
    await flushPromises()
    expect(api.DELETE.mock.calls[0]?.[0]).toBe('/gpose-booths/{id}')
    expect(api.DELETE.mock.calls[0]?.[1]).toEqual({ params: { path: { id: 4 } } })
    expect(
      allByRole(wrapper, 'row', { hidden: true }).some((tr) => tr.text().includes('Spring Gpose')),
    ).toBe(false)
    expect(wrapper.text()).toContain('No closed booths yet.')
    wrapper.unmount()
  })
})

describe("a booth's detail toolbar", () => {
  beforeEach(() => {
    vi.spyOn(useUiStore(), 'confirm').mockResolvedValue(true)
  })

  it('duplicates the booth into a new one that goes back to the list', async () => {
    const wrapper = await mountList()
    await boothCard(wrapper, 'Lantern Gpose').trigger('click')
    await flushPromises()
    await byRole(wrapper, 'button', { name: 'Duplicate' }).trigger('click')
    await flushPromises()
    expect(wrapper.findComponent({ name: 'GposeBoothFormTab' }).exists()).toBe(true)
    expect(useGposeStore().boothForm).toMatchObject({ id: 0, title: 'Lantern Gpose (Copy)' })

    // Saving or canceling the copy lands on the list, not the original's detail.
    wrapper.getComponent({ name: 'GposeBoothFormTab' }).vm.$emit('cancel')
    await flushPromises()
    expect(boothCards(wrapper)).not.toHaveLength(0)
    expect(useGposeStore().selectedBooth).toBeNull()
    wrapper.unmount()
  })

  it('closes the booth after asking', async () => {
    const wrapper = await mountList()
    await boothCard(wrapper, 'Lantern Gpose').trigger('click')
    await flushPromises()
    api.POST.mockResolvedValueOnce(ok({ ...booth, status: 'closed' }))
    await byRole(detailToolbar(wrapper), 'button', { name: 'Close' }).trigger('click')
    await flushPromises()
    expect(api.POST.mock.calls[0]?.[0]).toBe('/gpose-booths/{id}/close')
    expect(api.POST.mock.calls[0]?.[1]).toEqual({ params: { path: { id: 3 } } })
    wrapper.unmount()
  })
})
