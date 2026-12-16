import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import {
  enableAutoUnmount,
  flushPromises,
  mount,
  type DOMWrapper,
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
import EmaRequestPostModal from '@/components/admin/EmaRequestPostModal.vue'
import EmaBoardFormTab from '@/components/admin/EmaBoardFormTab.vue'
import { useEmaStore } from '@/stores/ema'
import { axeFindings } from '@/__tests__/axe'
import { allByRole, byRole, hasRole, nameOf, type Role } from '@/__tests__/queries'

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
 * The current boards' cards: a button each today, a link once the list is drawn with the
 * component kit's link cards.
 */
function boardCards(wrapper: VueWrapper): DOMWrapper<Element>[] {
  return between(wrapper, 'Current Boards', 'Closed Boards', ['button', 'link'])
}

/** A table's rows of data, its heading row left out. */
function bodyRows(table: Scope): DOMWrapper<Element>[] {
  return allByRole(table, 'row').filter((row) => hasRole(row, 'cell'))
}

/** The table whose columns include one headed `column`, or none. */
function tableWithColumn(scope: Scope, column: string): DOMWrapper<Element> | undefined {
  return allByRole(scope, 'table').find((table) => hasRole(table, 'columnheader', { name: column }))
}

/** The artist-requests table's rows: the table that says what each visitor asked for. */
function requestTableRows(wrapper: VueWrapper): DOMWrapper<Element>[] {
  const table = tableWithColumn(wrapper, 'What they asked for')
  return table ? bodyRows(table) : []
}

function window(id: number, label: string, artistLimit: number, artistCount: number) {
  return {
    id,
    label,
    startAt: '2026-08-01T18:00:00Z',
    endAt: '2026-08-02T04:00:00Z',
    webhookUrl: 'https://discord.com/api/webhooks/1/x',
    artistLimit,
    artistCount,
    sortOrder: id,
  }
}

const board: EmaBoard = {
  id: 4,
  festivalMapId: 7,
  festivalMapName: 'Obon',
  title: 'Wishes',
  templateImage: '',
  instructions: '',
  discordLink: '',
  allowSelf: true,
  allowSite: true,
  allowArtist: true,
  artistAway: false,
  artistName: 'Tara',
  status: 'open',
  occupantId: null,
  stallName: '',
  createdAt: '2026-07-01T00:00:00Z',
  pendingCount: 0,
  requestedCount: 2,
  windows: [window(9, 'Day 1', 5, 2), window(10, 'Day 2', 0, 1)],
}

function plaque(over: Partial<EmaPlaque>): EmaPlaque {
  return {
    id: 1,
    boardId: 4,
    windowId: 9,
    windowLabel: 'Day 1',
    kind: 'artist',
    characterName: 'Aria',
    world: 'Gilgamesh',
    description: 'A koi under the moon',
    image: '',
    status: 'requested',
    reviewedBy: '',
    reviewedAt: null,
    createdAt: '2026-08-01T18:30:00Z',
    festivalMapName: 'Obon',
    ...over,
  }
}

const plaques: EmaPlaque[] = [
  plaque({ id: 1, characterName: 'Aria', description: 'A koi under the moon' }),
  plaque({
    id: 2,
    characterName: 'Bea',
    description: 'Two cranes',
    status: 'complete',
    reviewedBy: 'admin',
  }),
  plaque({
    id: 3,
    characterName: 'Cleo',
    description: 'A lantern',
    windowId: 10,
    windowLabel: 'Day 2',
  }),
  plaque({ id: 4, kind: 'site', characterName: 'Dara', description: '', status: 'posted' }),
  plaque({
    id: 5,
    kind: 'site',
    characterName: 'Eve',
    world: 'Balmung',
    description: '',
    image: 'images/ema_plaques/eve.png',
    status: 'pending',
  }),
]

/** A board that is over, for the closed table. */
const closedBoard: EmaBoard = {
  ...board,
  id: 5,
  festivalMapId: 8,
  festivalMapName: 'Tanabata',
  title: 'Last Year',
  status: 'closed',
  requestedCount: 0,
}

// Each test's tab leaves the page: the switch's label has a fixed id, which a tab left
// behind would answer for.
enableAutoUnmount(afterEach)

/** The tab with the boards loaded, as the admin shell leaves it. */
async function mountTab(): Promise<VueWrapper> {
  // The admin shell loads the boards when the tab opens; the tab only shows them.
  await useEmaStore().loadBoards()
  const wrapper = mount(EmaPlaquesTab, {
    attachTo: document.body,
    // The board form's editor loads Tiptap on demand, which can still be loading when the
    // file ends; no test here types into it.
    global: {
      stubs: {
        MarkdownEditor: { props: ['modelValue'], template: '<textarea :value="modelValue" />' },
      },
    },
  })
  await flushPromises()
  return wrapper
}

/** Opens the board from the list, the way staff do. */
async function openBoard(): Promise<VueWrapper> {
  const wrapper = await mountTab()
  await byRole(wrapper, ['button', 'link'], { name: /Wishes/ }).trigger('click')
  await flushPromises()
  return wrapper
}

/** The detail toolbar's button reading `text`. */
function toolbarButton(wrapper: VueWrapper, text: string) {
  return byRole(wrapper, 'button', { name: text })
}

/** What the artist-requests table lists, as one string per row. */
function requestRows(wrapper: VueWrapper): string[] {
  return requestTableRows(wrapper).map((row) => row.text())
}

beforeEach(() => {
  setActivePinia(createPinia())
  Object.values(api).forEach((fn) => fn.mockReset())
  api.GET.mockImplementation(async (path: string, init?: { params?: { path?: { id?: number } } }) =>
    ok(
      path === '/ema-boards'
        ? { boards: [board, closedBoard] }
        : path === '/ema-boards/{id}'
          ? init?.params?.path?.id === closedBoard.id
            ? closedBoard
            : board
          : path === '/ema-boards/{id}/plaques'
            ? { plaques }
            : // The form's image picker reads the library's categories.
              { maps: [], categories: [] },
    ),
  )
})

describe('the list of boards', () => {
  it('shows the open boards as cards and the closed ones in a table', async () => {
    const wrapper = await mountTab()
    const cards = boardCards(wrapper)
    expect(cards).toHaveLength(1)
    expect(cards[0]!.text()).toContain('Wishes')
    expect(cards[0]!.text()).toContain('2 with the artist')
    const rows = bodyRows(byRole(wrapper, 'table'))
    expect(rows).toHaveLength(1)
    expect(rows[0]!.text()).toContain('Last Year')
    expect(rows[0]!.text()).toContain('Tanabata')
  })

  it('marks a board whose artist is away', async () => {
    api.GET.mockImplementation(async (path: string) =>
      ok(path === '/ema-boards' ? { boards: [{ ...board, artistAway: true }] } : { maps: [] }),
    )
    const wrapper = await mountTab()
    expect(byRole(wrapper, ['button', 'link'], { name: /Wishes/ }).text()).toContain('Tara away')
  })

  it('copies a closed board into a new one, read whole first', async () => {
    const wrapper = await mountTab()
    await byRole(wrapper, 'button', { name: 'Copy Last Year to a new board' }).trigger('click')
    await flushPromises()
    expect(api.GET).toHaveBeenCalledWith('/ema-boards/{id}', { params: { path: { id: 5 } } })
    expect(wrapper.findComponent(EmaBoardFormTab).exists()).toBe(true)
    const form = useEmaStore().boardForm!
    expect(form.id).toBe(0)
    expect(form.title).toBe('Last Year (Copy)')
    expect(form.festivalMapId).toBeNull()
    expect(form.windows.map((w) => [w.id, w.label, w.startAt])).toEqual([
      [0, 'Day 1', ''],
      [0, 'Day 2', ''],
    ])

    // A copy is a new board, so cancelling it goes back to the list.
    useEmaStore().cancelBoardForm()
    wrapper.findComponent(EmaBoardFormTab).vm.$emit('cancel')
    await flushPromises()
    expect(boardCards(wrapper)).toHaveLength(1)
  })
})

describe("a board's toolbar", () => {
  it('edits the board, and comes back to it', async () => {
    const wrapper = await openBoard()
    await toolbarButton(wrapper, 'Edit').trigger('click')
    expect(useEmaStore().boardForm?.id).toBe(4)
    wrapper.findComponent(EmaBoardFormTab).vm.$emit('cancel')
    await flushPromises()
    expect(wrapper.text()).toContain('Waiting for Review')
  })

  it('duplicates the board into a new one', async () => {
    const wrapper = await openBoard()
    await toolbarButton(wrapper, 'Duplicate').trigger('click')
    await flushPromises()
    const form = useEmaStore().boardForm!
    expect(form.id).toBe(0)
    expect(form.title).toBe('Wishes (Copy)')
    expect(wrapper.findComponent(EmaBoardFormTab).exists()).toBe(true)
  })

  it('switches the artist away and back, from a switch that says where it stands', async () => {
    const wrapper = await openBoard()
    const toggle = byRole(wrapper, 'switch')
    expect(toggle.attributes('aria-checked')).toBe('false')
    expect(nameOf(toggle)).toBe('Tara is away')

    api.PATCH.mockResolvedValueOnce(ok({ ...board, artistAway: true }))
    await toggle.trigger('click')
    await flushPromises()
    expect(api.PATCH).toHaveBeenCalledWith('/ema-boards/{id}', {
      params: { path: { id: 4 } },
      body: { artistAway: true },
    })
    expect(byRole(wrapper, 'switch', { name: 'Tara is away' }).attributes('aria-checked')).toBe(
      'true',
    )
    expect(wrapper.text()).toContain('Requests are paused')
    expect(await axeFindings(wrapper.element)).toEqual([])

    api.PATCH.mockResolvedValueOnce(ok({ ...board, artistAway: false }))
    await byRole(wrapper, 'switch', { name: 'Tara is away' }).trigger('click')
    await flushPromises()
    expect(api.PATCH).toHaveBeenLastCalledWith('/ema-boards/{id}', {
      params: { path: { id: 4 } },
      body: { artistAway: false },
    })
    expect(byRole(wrapper, 'switch', { name: 'Tara is away' }).attributes('aria-checked')).toBe(
      'false',
    )
  })

  it('has no away switch on a board that takes no requests', async () => {
    api.GET.mockImplementation(async (path: string) =>
      ok(
        path === '/ema-boards'
          ? { boards: [{ ...board, allowArtist: false }] }
          : path === '/ema-boards/{id}'
            ? { ...board, allowArtist: false }
            : path === '/ema-boards/{id}/plaques'
              ? { plaques: [] }
              : { maps: [] },
      ),
    )
    const wrapper = await openBoard()
    expect(hasRole(wrapper, 'switch', { hidden: true })).toBe(false)
  })
})

describe("a board's artist requests", () => {
  it("list what is left to make, across the board's days, and none of the site plaques", async () => {
    const wrapper = await openBoard()
    const rows = requestRows(wrapper)
    expect(rows).toHaveLength(2)
    expect(rows[0]).toContain('Day 1')
    expect(rows[0]).toContain('Aria')
    expect(rows[1]).toContain('Day 2')
    expect(rows[1]).toContain('Cleo')
    expect(rows.join(' ')).not.toContain('Bea')
    expect(rows.join(' ')).not.toContain('Dara')
    expect(wrapper.text()).toContain('2 to make')
  })

  it('bring the finished ones back on request', async () => {
    const wrapper = await openBoard()
    await byRole(wrapper, 'checkbox', { name: 'Show finished' }).setValue(true)
    expect(requestRows(wrapper).join(' ')).toContain('Bea')
    expect(wrapper.text()).toContain('3 requests')
  })

  it("narrow to one of the board's days", async () => {
    const wrapper = await openBoard()
    const day = byRole(wrapper, 'combobox', { name: 'Show the requests for a day' })
    // Each day says how many requests it has taken, and its limit when it has one.
    expect(allByRole(day, 'option').map((o) => o.text())).toEqual([
      'All days',
      'Day 1 (2 of 5)',
      'Day 2 (1)',
    ])
    await day.setValue(10)
    const rows = requestRows(wrapper)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toContain('Cleo')
    expect(wrapper.text()).toContain('1 of 2 request')
  })

  it('open the dialog that posts the finished plaque', async () => {
    const wrapper = await openBoard()
    expect(wrapper.findComponent(EmaRequestPostModal).exists()).toBe(false)
    await byRole(requestTableRows(wrapper)[0]!, 'button', { name: 'Post Plaque' }).trigger('click')
    await flushPromises()
    const modal = wrapper.findComponent(EmaRequestPostModal)
    expect(modal.exists()).toBe(true)
    expect(modal.props('request').id).toBe(1)
  })

  it('say so when nobody has asked yet', async () => {
    api.GET.mockImplementation(async (path: string) =>
      ok(
        path === '/ema-boards'
          ? { boards: [board] }
          : path === '/ema-boards/{id}'
            ? board
            : { plaques: [plaques[3]] },
      ),
    )
    const wrapper = await openBoard()
    expect(wrapper.text()).toContain('No plaque requests yet.')
    expect(tableWithColumn(wrapper, 'What they asked for')).toBeUndefined()
  })
})

describe('the review queue', () => {
  it('opens a plaque larger and approves it from there', async () => {
    const wrapper = await openBoard()
    await byRole(wrapper, 'button', { name: "Open Eve @ Balmung's plaque larger" }).trigger('click')
    const lightbox = byRole(wrapper, 'dialog')
    expect(nameOf(lightbox)).toBe("Eve @ Balmung's plaque")
    expect(byRole(lightbox, 'img', { name: "Eve @ Balmung's plaque" }).attributes('src')).toContain(
      'images/ema_plaques/eve.png',
    )
    expect(lightbox.text()).toContain('Day 1 - sent')
    expect(await axeFindings(wrapper.element)).toEqual([])

    api.POST.mockResolvedValueOnce(ok({ ...plaques[4]!, status: 'posted' }))
    await byRole(lightbox, 'button', { name: 'Approve' }).trigger('click')
    await flushPromises()
    expect(api.POST).toHaveBeenCalledWith('/ema-boards/{id}/plaques/{plaqueId}/approve', {
      params: { path: { id: 4, plaqueId: 5 } },
    })
    // Decided, it leaves the queue, and its larger view goes with it.
    expect(hasRole(wrapper, 'dialog', { hidden: true })).toBe(false)
    expect(hasRole(wrapper, 'button', { name: /plaque larger$/, hidden: true })).toBe(false)
  })

  it('closes the larger view without deciding', async () => {
    const wrapper = await openBoard()
    await byRole(wrapper, 'button', { name: "Open Eve @ Balmung's plaque larger" }).trigger('click')
    await byRole(byRole(wrapper, 'dialog'), 'button', { name: 'Close' }).trigger('click')
    expect(hasRole(wrapper, 'dialog', { hidden: true })).toBe(false)
    expect(api.POST).not.toHaveBeenCalled()
    expect(hasRole(wrapper, 'button', { name: "Open Eve @ Balmung's plaque larger" })).toBe(true)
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

  it('has nothing axe flags with the post dialog open', async () => {
    const wrapper = await openBoard()
    await byRole(requestTableRows(wrapper)[0]!, 'button', { name: 'Post Plaque' }).trigger('click')
    await flushPromises()
    expect(wrapper.findComponent(EmaRequestPostModal).exists()).toBe(true)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })
})
