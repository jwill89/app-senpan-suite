import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { FestivalMap } from '@/api/client'

const ok = (data: unknown) => ({ data, response: new Response(null, { status: 200 }) })
const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), PUT: vi.fn() }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))

import FestivalMapFormTab from '@/components/admin/FestivalMapFormTab.vue'
import { useFestivalMapsStore } from '@/stores/festivalMaps'
import { axeFindings } from '@/__tests__/axe'
import { choose } from '@/__tests__/kitControls'
import { festivalMap } from '@/__tests__/festivalMapFixtures'
import { allByRole, byRole, hasRole } from '@/__tests__/queries'

let whole: FestivalMap

enableAutoUnmount(afterEach)

/** The plan's editor, stood in by a button for each stall: jsdom lays nothing out to drag on. */
const MapStallEditor = {
  props: ['stalls', 'selectedUid'],
  emits: ['select', 'update'],
  template: `<div><button v-for="(s, i) in stalls" :key="s._uid" type="button"
    @click="$emit('select', s._uid)">On the plan {{ i + 1 }}</button></div>`,
}

async function mountForm(): Promise<VueWrapper> {
  const wrapper = mount(FestivalMapFormTab, {
    global: {
      stubs: {
        MapStallEditor,
        MarkdownEditor: {
          props: ['modelValue', 'placeholder'],
          template: '<textarea :value="modelValue" :aria-label="placeholder" />',
        },
        ImagePicker: { template: '<div />' },
      },
    },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

async function edit(over: Partial<FestivalMap> = {}): Promise<VueWrapper> {
  whole = festivalMap(over)
  await useFestivalMapsStore().openMapForm(whole)
  return mountForm()
}

async function press(wrapper: VueWrapper, name: string): Promise<void> {
  await byRole(wrapper, 'button', { name }).trigger('click')
  await flushPromises()
}

beforeEach(() => {
  setActivePinia(createPinia())
  Object.values(api).forEach((fn) => fn.mockReset())
  api.GET.mockImplementation(async (path: string) =>
    ok(
      path === '/festival-maps/{id}'
        ? whole
        : { maps: [], affiliates: [{ id: 3, name: 'Flora Teahouse' }] },
    ),
  )
})

describe('the festival map form', () => {
  it('keeps the groups in order, and has nothing axe flags with a stall picked', async () => {
    const wrapper = await edit()
    await press(wrapper, 'On the plan 1')
    expect(
      allByRole(wrapper, 'heading')
        .slice(1)
        .map((heading) => heading.text()),
    ).toEqual(['Basics', 'Dates', 'Stalls (1)', 'Flora Teahouse'])
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('says what is missing, and goes to the first of it', async () => {
    const store = useFestivalMapsStore()
    store.newMapForm()
    const wrapper = await mountForm()
    await byRole(wrapper, 'textbox', { name: 'Label' }).setValue('Day 1')
    await press(wrapper, 'Save Map')
    expect(wrapper.text()).toContain('Give the festival a title.')
    expect(wrapper.text()).toContain('Give each one a start, or remove it.')
    expect(document.activeElement).toBe(
      byRole(wrapper, 'textbox', { name: 'Title (required)' }).element,
    )
    expect(api.POST).not.toHaveBeenCalled()
  })

  it('picks the stall that is missing something, and shows what', async () => {
    const wrapper = await edit()
    await press(wrapper, 'Add Game')
    await press(wrapper, 'On the plan 1')
    await press(wrapper, 'Save Map')
    expect(wrapper.text()).toContain('Something is missing in: Stall 2.')
    expect(wrapper.text()).toContain('Pick who runs it.')
    const affiliate = byRole(wrapper, 'combobox', { name: /^Affiliate/ })
    expect(document.activeElement).toBe(affiliate.element)

    await choose(affiliate, 'Flora Teahouse')
    expect(wrapper.text()).not.toContain('Something is missing')
    api.PUT.mockResolvedValue(ok(whole))
    await press(wrapper, 'Save Map')
    expect(api.PUT.mock.lastCall![1].body.stalls).toHaveLength(2)
    expect(wrapper.emitted('saved')).toHaveLength(1)
  })

  it('asks for a title once the affiliate is hidden', async () => {
    const wrapper = await edit()
    await press(wrapper, 'On the plan 1')
    await byRole(wrapper, 'switch', { name: 'Hide the affiliate' }).trigger('click')
    const [, title] = allByRole(wrapper, 'textbox', { name: 'Title (required)' })
    await title!.setValue('')
    await press(wrapper, 'Save Map')
    expect(wrapper.text()).toContain('Give it a title')
    expect(document.activeElement).toBe(title!.element)
  })

  it("re-shapes a stall by its first occupant's offer alone", async () => {
    const store = useFestivalMapsStore()
    const wrapper = await edit()
    await press(wrapper, 'On the plan 1')
    await press(wrapper, 'Add Another Occupant')
    const offers = () => allByRole(wrapper, 'combobox', { name: 'Offers' })
    await choose(offers()[1]!, 'Game')
    expect(store.mapForm!.stalls[0]!.shape).toBe('rect')
    await choose(offers()[0]!, 'Game')
    expect(store.mapForm!.stalls[0]!.shape).toBe('circle')
  })

  it('takes an occupant away while another is left, and the stall itself', async () => {
    const wrapper = await edit()
    await press(wrapper, 'On the plan 1')
    expect(hasRole(wrapper, 'button', { name: 'Remove Flora Teahouse' })).toBe(false)
    await press(wrapper, 'Add Another Occupant')
    await press(wrapper, 'Remove Occupant 2')
    expect(hasRole(wrapper, 'group', { name: 'Occupant 2' })).toBe(false)
    await press(wrapper, 'Remove Stall')
    expect(hasRole(wrapper, 'heading', { name: 'Stalls (0)' })).toBe(true)
  })

  it('adds and removes dates and hours', async () => {
    const store = useFestivalMapsStore()
    const wrapper = await edit()
    await press(wrapper, 'Add Date')
    expect(store.mapForm!.times).toHaveLength(2)
    await press(wrapper, 'Remove Day 1')
    expect(store.mapForm!.times.map((t) => t.label)).toEqual([''])
    await press(wrapper, 'On the plan 1')
    await press(wrapper, 'Add Hours')
    expect(store.mapForm!.stalls[0]!.occupants[0]!.times).toHaveLength(2)
  })
})
