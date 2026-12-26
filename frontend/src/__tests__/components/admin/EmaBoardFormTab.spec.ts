import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { EmaBoard } from '@/api/client'

// The form reads its pickers' sources through the API client; only its calls are faked.
const ok = (data: unknown) => ({ data, response: new Response(null, { status: 200 }) })
const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), PUT: vi.fn() }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))

import EmaBoardFormTab from '@/components/admin/EmaBoardFormTab.vue'
import { useEmaStore } from '@/stores/ema'
import { axeFindings } from '@/__tests__/axe'
import { choose, typeNumber } from '@/__tests__/kitControls'
import { staffBoard, staffDay } from '@/__tests__/emaFixtures'
import { allByRole, byRole, hasRole, nameOf } from '@/__tests__/queries'

let whole: EmaBoard

enableAutoUnmount(afterEach)

async function mountForm(): Promise<VueWrapper> {
  const wrapper = mount(EmaBoardFormTab, {
    global: {
      stubs: {
        MarkdownEditor: { props: ['modelValue'], template: '<textarea :value="modelValue" />' },
        ImagePicker: { template: '<div />' },
      },
    },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

async function edit(over: Partial<EmaBoard> = {}): Promise<VueWrapper> {
  whole = staffBoard(over)
  await useEmaStore().openBoardForm(whole)
  return mountForm()
}

async function press(wrapper: VueWrapper, name: string): Promise<void> {
  await byRole(wrapper, 'button', { name }).trigger('click')
  await flushPromises()
}

/** The groups a form is made of, by their headings. */
function groups(wrapper: VueWrapper): string[] {
  return allByRole(wrapper, 'heading')
    .slice(1)
    .map((heading) => heading.text())
}

beforeEach(() => {
  setActivePinia(createPinia())
  Object.values(api).forEach((fn) => fn.mockReset())
  api.GET.mockImplementation(async (path: string) =>
    ok(
      path === '/ema-boards/{id}'
        ? whole
        : path === '/festival-maps/{id}'
          ? { stalls: [] }
          : { boards: [], maps: [{ id: 7, title: 'Obon' }] },
    ),
  )
})

describe('the plaque board form', () => {
  it('keeps the groups in order, and has nothing axe flags', async () => {
    const wrapper = await edit()
    expect(groups(wrapper)).toEqual(['Basics', 'Ways to Make a Plaque', 'Days'])
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('says what a new board is missing, and goes to the first of it', async () => {
    const ema = useEmaStore()
    ema.newBoardForm()
    const wrapper = await mountForm()
    await byRole(wrapper, 'textbox', { name: 'Title (required)' }).setValue(' ')
    await press(wrapper, 'Save Board')
    expect(api.POST).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Give the board a title.')
    expect(wrapper.text()).toContain('Pick the festival it belongs to.')
    expect(wrapper.text()).toContain('Give each day a start and an end.')
    expect(document.activeElement).toBe(
      byRole(wrapper, 'textbox', { name: 'Title (required)' }).element,
    )

    await choose(byRole(wrapper, 'combobox', { name: /^Festival/ }), 'Obon')
    expect(ema.boardForm!.festivalMapId).toBe(7)
    expect(wrapper.text()).not.toContain('Pick the festival it belongs to.')
  })

  it('refuses a day that ends before it starts', async () => {
    const wrapper = await edit({
      windows: [staffDay({ startAt: '2026-08-02T04:00:00Z', endAt: '2026-08-01T18:00:00Z' })],
    })
    await press(wrapper, 'Save Board')
    expect(wrapper.text()).toContain('Each day has to end after it starts.')
    expect(api.PUT).not.toHaveBeenCalled()
  })

  it('shows what a way needs only while it is offered', async () => {
    const wrapper = await edit()
    const has = (name: string) => hasRole(wrapper, 'textbox', { name })
    expect(has('Discord Link')).toBe(true)
    expect(has('Artist')).toBe(true)
    await byRole(wrapper, 'switch', { name: 'Design it yourself' }).trigger('click')
    await byRole(wrapper, 'switch', { name: 'Ask the artist to make it' }).trigger('click')
    expect(has('Discord Link')).toBe(false)
    expect(has('Artist')).toBe(false)
    expect(hasRole(wrapper, 'spinbutton', { name: 'Most Artist Requests' })).toBe(false)
  })

  it('adds, fills and removes days, and saves them', async () => {
    const ema = useEmaStore()
    const wrapper = await edit()
    expect(wrapper.text()).toContain('2 asked so far.')
    // A board has one day at least.
    expect(byRole(wrapper, 'button', { name: 'Remove Day 1' }).attributes('disabled')).toBeDefined()
    await press(wrapper, 'Add Day')
    expect(allByRole(wrapper, 'group', { name: /^Day \d$/ }).map((g) => nameOf(g))).toEqual([
      'Day 1',
      'Day 2',
    ])
    const second = byRole(wrapper, 'group', { name: 'Day 2' })
    await typeNumber(byRole(second, 'spinbutton', { name: 'Most Artist Requests' }), '8')
    ema.boardForm!.windows[1]!.endAt = '2026-08-03T04:00:00Z'
    await press(wrapper, 'Remove Day 1')

    api.PUT.mockResolvedValue(ok(whole))
    await press(wrapper, 'Save Board')
    expect(api.PUT.mock.lastCall![1].body.windows).toEqual([
      {
        id: 0,
        label: '',
        startAt: '2026-08-02T04:00:00Z',
        endAt: '2026-08-03T04:00:00Z',
        webhookUrl: '',
        artistLimit: 8,
      },
    ])
    expect(wrapper.emitted('saved')).toHaveLength(1)
  })
})
