import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import {
  enableAutoUnmount,
  flushPromises,
  mount,
  DOMWrapper,
  type VueWrapper,
} from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { EmaBoard, EmaPlaque } from '@/api/client'

// The tab reads through the API client; only its calls are faked (unwrap is the real one).
const ok = (data: unknown) => ({ data, response: new Response(null, { status: 200 }) })
const api = vi.hoisted(() => ({
  GET: vi.fn(),
  POST: vi.fn(),
  PUT: vi.fn(),
  PATCH: vi.fn(),
  DELETE: vi.fn(),
}))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))

import EmaPlaquesTab from '@/components/admin/EmaPlaquesTab.vue'
import { useEmaStore } from '@/stores/ema'
import { useUiStore } from '@/stores/ui'
import { axeFindings } from '@/__tests__/axe'
import { choose } from '@/__tests__/kitControls'
import { staffBoard, staffDay, staffPlaque } from '@/__tests__/emaFixtures'
import { memoryRouter } from '@/__tests__/memoryRouter'
import { allByRole, byRole, hasRole, nameOf } from '@/__tests__/queries'

const WHOLE = staffBoard({
  requestedCount: 2,
  windows: [
    staffDay(),
    staffDay({ id: 10, label: 'Day 2', artistLimit: 0, artistCount: 1, sortOrder: 1 }),
  ],
})
const asked = (over: Partial<EmaPlaque>) =>
  staffPlaque({ kind: 'artist', status: 'requested', image: '', ...over })

let boards: EmaBoard[] = []
let plaques: EmaPlaque[] = []

enableAutoUnmount(afterEach)

/** The tab with the boards loaded, as the admin shell leaves it. */
async function mountTab(): Promise<VueWrapper> {
  // The admin shell loads the boards when the tab opens; the tab only shows them.
  await useEmaStore().loadBoards()
  const wrapper = mount(EmaPlaquesTab, {
    attachTo: document.body,
    global: {
      plugins: [memoryRouter('ema-plaques', 'ema-board')],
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

/** Opens the board from the list, the way staff do. */
async function openBoard(): Promise<VueWrapper> {
  const wrapper = await mountTab()
  await press(wrapper, 'Wishes')
  return wrapper
}

/** A table by its name. */
function table(wrapper: VueWrapper, name: string): DOMWrapper<Element> {
  return byRole(wrapper, 'table', { name })
}

/** A table's rows of data, its heading row left out, as text. */
function rows(wrapper: VueWrapper, name: string): string[] {
  return allByRole(table(wrapper, name), 'row')
    .filter((row) => hasRole(row, 'cell'))
    .map((row) => row.text())
}

/** The dialog that is open, which is drawn at the end of the page. */
function dialog(): DOMWrapper<Element> {
  return byRole(new DOMWrapper(document.body), 'dialog')
}

beforeEach(() => {
  setActivePinia(createPinia())
  Object.values(api).forEach((fn) => fn.mockReset())
  vi.spyOn(useUiStore(), 'confirm').mockResolvedValue(true)
  boards = [
    WHOLE,
    staffBoard({
      id: 5,
      festivalMapId: 8,
      festivalMapName: 'Tanabata',
      title: 'Last Year',
      status: 'closed',
      windows: WHOLE.windows,
    }),
  ]
  plaques = [
    asked({ id: 1, characterName: 'Aria', description: 'A koi under the moon' }),
    asked({ id: 2, characterName: 'Bea', description: 'Two cranes', status: 'complete' }),
    asked({
      id: 3,
      characterName: 'Cleo',
      description: 'A lantern',
      windowId: 10,
      windowLabel: 'Day 2',
    }),
    staffPlaque({ id: 4, characterName: 'Dara', image: '', status: 'posted' }),
    staffPlaque({
      id: 5,
      characterName: 'Eve',
      world: 'Balmung',
      image: 'images/ema_plaques/eve.png',
    }),
  ]
  api.GET.mockImplementation(async (path: string, init?: { params: { path: { id: number } } }) => {
    switch (path) {
      case '/ema-boards':
        // A list row carries no days: the whole board does.
        return ok({ boards: boards.map((b) => ({ ...b, windows: [] })) })
      case '/ema-boards/{id}':
        return ok(boards.find((b) => b.id === init?.params.path.id))
      case '/ema-boards/{id}/plaques':
        return ok({ plaques })
      default:
        return ok({ maps: [], categories: [] })
    }
  })
})

describe('the list of boards', () => {
  it('shows what waits on each current board, and the closed ones apart', async () => {
    const wrapper = await mountTab()
    const [current] = rows(wrapper, 'Current boards')
    expect(current).toContain('Wishes')
    expect(current).toContain('2 with the artist')
    expect(current).toContain('Obon')
    expect(rows(wrapper, 'Closed boards')[0]).toContain('Last Year')
  })

  it("does everything everyday from a board's row", async () => {
    const wrapper = await mountTab()
    const actions = (name: string) =>
      allByRole(table(wrapper, name), 'button')
        .map((b) => nameOf(b))
        .filter((name) => / (Wishes|Last Year)$/.test(name))
    expect(actions('Current boards')).toEqual([
      'Artist Away Wishes',
      'Edit Wishes',
      'Duplicate Wishes',
      'Copy Link Wishes',
      'Close Wishes',
      'Delete Wishes',
    ])
    expect(actions('Closed boards')).toEqual([
      'Duplicate Last Year',
      'Copy Link Last Year',
      'Reopen Last Year',
      'Delete Last Year',
    ])

    api.POST.mockResolvedValueOnce(ok({ ...WHOLE, status: 'closed' }))
    await press(wrapper, 'Close Wishes')
    expect(api.POST).toHaveBeenCalledWith('/ema-boards/{id}/close', {
      params: { path: { id: 4 } },
    })
    expect(rows(wrapper, 'Closed boards')).toHaveLength(2)
  })

  it('marks the artist away and back from the row, and says so on it', async () => {
    const wrapper = await mountTab()
    api.PATCH.mockResolvedValueOnce(ok({ ...WHOLE, artistAway: true }))
    await press(wrapper, 'Artist Away Wishes')
    expect(api.PATCH).toHaveBeenCalledWith('/ema-boards/{id}', {
      params: { path: { id: 4 } },
      body: { artistAway: true },
    })
    expect(rows(wrapper, 'Current boards')[0]).toContain('Tara away')
    expect(hasRole(wrapper, 'button', { name: 'Artist Back Wishes' })).toBe(true)
  })

  it('copies a closed board into a new one, read whole first', async () => {
    const wrapper = await mountTab()
    await press(wrapper, 'Duplicate Last Year')
    expect(api.GET).toHaveBeenCalledWith('/ema-boards/{id}', { params: { path: { id: 5 } } })
    expect(hasRole(wrapper, 'heading', { name: 'New Plaque Board' })).toBe(true)
    const form = useEmaStore().boardForm!
    expect(form.title).toBe('Last Year (Copy)')
    expect(form.windows.map((w) => [w.id, w.label, w.startAt])).toEqual([
      [0, 'Day 1', ''],
      [0, 'Day 2', ''],
    ])

    // A copy is a new board, so cancelling it goes back to the list.
    await press(wrapper, 'Cancel')
    expect(rows(wrapper, 'Current boards')).toHaveLength(1)
  })
})

describe("a board's page", () => {
  it('says what the board is, with its days', async () => {
    const wrapper = await openBoard()
    expect(wrapper.text()).toContain('Design it yourself, design it on the site, ask Tara')
    expect(wrapper.text()).toContain('2 of 5 requests')
    expect(wrapper.text()).toContain('1 request')
  })

  it('edits the board, and comes back to it', async () => {
    const wrapper = await openBoard()
    await press(wrapper, 'Edit')
    expect(useEmaStore().boardForm?.id).toBe(4)
    await press(wrapper, 'Cancel')
    expect(hasRole(wrapper, 'heading', { name: 'Waiting for Review (1)' })).toBe(true)
  })

  it('goes back to the list once its board is deleted', async () => {
    const wrapper = await openBoard()
    api.DELETE.mockResolvedValueOnce(ok(undefined))
    boards = boards.slice(1)
    await press(wrapper, 'Delete')
    expect(hasRole(wrapper, 'heading', { name: 'Current boards' })).toBe(true)
  })

  it('switches the artist away, from a switch that says where it stands', async () => {
    const wrapper = await openBoard()
    const toggle = byRole(wrapper, 'switch', { name: 'Tara is away' })
    expect(toggle.attributes('aria-checked')).toBe('false')
    api.PATCH.mockResolvedValueOnce(ok({ ...WHOLE, artistAway: true }))
    await toggle.trigger('click')
    await flushPromises()
    expect(byRole(wrapper, 'switch', { name: 'Tara is away' }).attributes('aria-checked')).toBe(
      'true',
    )
  })

  it('has no away switch on a board that takes no requests, or that is closed', async () => {
    boards = [{ ...WHOLE, allowArtist: false }]
    plaques = []
    const wrapper = await openBoard()
    expect(hasRole(wrapper, 'switch', { hidden: true })).toBe(false)
    expect(hasRole(wrapper, 'table', { name: 'Artist requests' })).toBe(false)
    wrapper.unmount()

    boards = [{ ...WHOLE, status: 'closed' }]
    expect(hasRole(await openBoard(), 'switch', { hidden: true })).toBe(false)
  })
})

describe("a board's artist requests", () => {
  it("list what is left to make, across the board's days, and none of the site plaques", async () => {
    const wrapper = await openBoard()
    const listed = rows(wrapper, 'Artist requests').join(' ')
    expect(listed).toContain('Aria')
    expect(listed).toContain('A koi under the moon')
    expect(listed).toContain('Cleo')
    expect(listed).not.toContain('Bea')
    expect(listed).not.toContain('Dara')
    expect(hasRole(wrapper, 'heading', { name: 'Artist Requests (2 to make)' })).toBe(true)
  })

  it('bring the finished ones back on request', async () => {
    const wrapper = await openBoard()
    await byRole(wrapper, 'checkbox', { name: 'Show finished' }).trigger('click')
    expect(rows(wrapper, 'Artist requests').join(' ')).toContain('Bea')
  })

  it("narrow to one of the board's days", async () => {
    const wrapper = await openBoard()
    const [day] = allByRole(wrapper, 'combobox', { name: 'Day' })
    await choose(day!, 'Day 2 (1)')
    expect(rows(wrapper, 'Artist requests')).toHaveLength(1)
    expect(rows(wrapper, 'Artist requests')[0]).toContain('Cleo')
  })

  it('are marked complete, or put back', async () => {
    const wrapper = await openBoard()
    api.POST.mockResolvedValueOnce(ok({ ...plaques[0]!, status: 'complete' }))
    await press(allByRole(table(wrapper, 'Artist requests'), 'row')[1]!, 'Complete')
    expect(api.POST).toHaveBeenCalledWith('/ema-requests/{id}/complete', {
      params: { path: { id: 1 } },
    })
    expect(rows(wrapper, 'Artist requests').join(' ')).not.toContain('Aria')
  })

  it('open the dialog that posts the finished plaque, which asks for one first', async () => {
    const wrapper = await openBoard()
    await press(allByRole(table(wrapper, 'Artist requests'), 'row')[1]!, 'Post Plaque')
    expect(nameOf(dialog())).toBe("Post Aria @ Gilgamesh's Plaque")
    expect(dialog().text()).toContain('A koi under the moon')
    await byRole(dialog(), 'button', { name: 'Post to Discord' }).trigger('click')
    await flushPromises()
    expect(dialog().text()).toContain('Pick the finished plaque.')
    expect(await axeFindings(dialog().element)).toEqual([])
  })

  it('say so when nobody has asked yet', async () => {
    plaques = [plaques[3]!]
    const wrapper = await openBoard()
    expect(wrapper.text()).toContain('No requests yet')
  })
})

describe('the review queue', () => {
  it('opens a plaque larger and approves it from there', async () => {
    const wrapper = await openBoard()
    await press(wrapper, "Open Eve @ Balmung's plaque larger")
    const lightbox = dialog()
    expect(nameOf(lightbox)).toBe("Eve @ Balmung's plaque")
    expect(byRole(lightbox, 'img', { name: "Eve @ Balmung's plaque" }).attributes('src')).toContain(
      'images/ema_plaques/eve.png',
    )
    expect(lightbox.text()).toContain('Day 1, sent')
    expect(await axeFindings(lightbox.element)).toEqual([])

    api.POST.mockResolvedValueOnce(ok({ ...plaques[4]!, status: 'posted' }))
    await press(lightbox, 'Approve')
    expect(api.POST).toHaveBeenCalledWith('/ema-boards/{id}/plaques/{plaqueId}/approve', {
      params: { path: { id: 4, plaqueId: 5 } },
    })
    // Decided, it leaves the queue, and its larger view goes with it.
    expect(hasRole(new DOMWrapper(document.body), 'dialog', { hidden: true })).toBe(false)
    expect(hasRole(wrapper, 'button', { name: /plaque larger$/, hidden: true })).toBe(false)
  })

  it('closes the larger view without deciding', async () => {
    const wrapper = await openBoard()
    await press(wrapper, "Open Eve @ Balmung's plaque larger")
    await press(dialog(), 'Close')
    expect(hasRole(new DOMWrapper(document.body), 'dialog', { hidden: true })).toBe(false)
    expect(api.POST).not.toHaveBeenCalled()
  })
})

describe('the Ema Plaques tab', () => {
  it('has nothing axe flags on the list of boards', async () => {
    const wrapper = await mountTab()
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it("has nothing axe flags on a board's page", async () => {
    const wrapper = await openBoard()
    expect(await axeFindings(wrapper.element)).toEqual([])
  })
})
