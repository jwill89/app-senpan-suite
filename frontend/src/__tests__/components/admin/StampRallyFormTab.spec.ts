import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

// The form's store reads and saves through the API client; only its calls are faked.
const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) })
const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))

import StampRallyFormTab from '@/components/admin/StampRallyFormTab.vue'
import { useStampRalliesStore } from '@/stores/stampRallies'
import { axeFindings } from '@/__tests__/axe'
import { choose, typeNumber } from '@/__tests__/kitControls'
import { allByRole, byRole, hasRole, nameOf } from '@/__tests__/queries'
import { stampRally } from '@/__tests__/stampRallyFixtures'

enableAutoUnmount(afterEach)

async function mountForm(): Promise<VueWrapper> {
  const wrapper = mount(StampRallyFormTab, {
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

async function press(wrapper: VueWrapper, name: string): Promise<void> {
  await byRole(wrapper, ['button', 'radio'], { name }).trigger('click')
  await flushPromises()
}

beforeEach(() => {
  setActivePinia(createPinia())
  Object.values(api).forEach((fn) => fn.mockReset())
  api.GET.mockImplementation((path: string) =>
    Promise.resolve(
      ok(
        path === '/stamp-rallies/{id}'
          ? { stampRally: stampRally(), cards: [] }
          : { maps: [], stampRallies: [], affiliates: [{ id: 3, name: 'Lunaria' }] },
      ),
    ),
  )
})

describe('StampRallyFormTab', () => {
  it('keeps the groups every system’s form has, in their order', async () => {
    useStampRalliesStore().newRallyForm()
    const wrapper = await mountForm()
    expect(allByRole(wrapper, 'heading').map(nameOf)).toEqual([
      'New Stamp Rally',
      'Basics',
      'Dates',
      'Festival',
      'Stamps and Prizes',
      'Completing a Card',
      'Empty Slots',
      'Redeeming',
    ])
    // A stamp names its own stall, so the rally's festival asks for none.
    expect(hasRole(wrapper, 'combobox', { name: 'Stall' })).toBe(false)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('sets up a stamp added to the card, and places it by number', async () => {
    const store = useStampRalliesStore()
    store.newRallyForm()
    const wrapper = await mountForm()
    await press(wrapper, 'Add Food Stamp')
    const panel = byRole(wrapper, 'group', { name: 'Food Stamp 1' })
    await byRole(panel, 'textbox', { name: 'Password' }).setValue('moon')
    await choose(byRole(panel, 'combobox', { name: 'Stall' }), 'Lunaria')
    await byRole(wrapper, 'switch', { name: 'Paused' }).trigger('click')
    expect(await axeFindings(wrapper.element)).toEqual([])

    const place = byRole(wrapper, 'group', { name: 'Where Food Stamp 1 sits' })
    await typeNumber(byRole(place, 'spinbutton', { name: 'From Left (%)' }), '30')
    // It stays on the card, as one dragged does.
    await typeNumber(byRole(place, 'spinbutton', { name: 'Width (%)' }), '95')
    const stamp = store.rallyForm!.stamps[0]!
    expect(stamp).toMatchObject({ password: 'moon', affiliateId: 3, paused: true })
    expect(stamp.placement.x).toBe(30)
    expect(stamp.placement.width).toBe(70)

    await press(wrapper, 'Remove')
    expect(store.rallyForm!.stamps).toHaveLength(0)
    expect(hasRole(wrapper, 'group', { name: 'Food Stamp 1' })).toBe(false)
  })

  it('asks for some of each type starting from what the card carries', async () => {
    const store = useStampRalliesStore()
    store.newRallyForm()
    store.rallyForm!.title = 'Lantern Rally'
    const wrapper = await mountForm()
    await press(wrapper, 'Add Food Stamp')
    await press(wrapper, 'Add Game Stamp')
    await press(wrapper, 'Some of Each Type')
    expect([store.rallyForm!.requiredFood, store.rallyForm!.requiredGame]).toEqual([1, 1])

    await typeNumber(byRole(wrapper, 'spinbutton', { name: 'Food Stamps' }), '0')
    await typeNumber(byRole(wrapper, 'spinbutton', { name: 'Game Stamps' }), '0')
    await press(wrapper, 'Save Stamp Rally')
    expect(api.POST).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Ask for at least one stamp of either type.')
  })

  it('saves an edited rally with every stamp and prize it had', async () => {
    const store = useStampRalliesStore()
    await store.openRallyForm(stampRally({ stamps: [], prizes: [] }))
    const wrapper = await mountForm()
    expect(wrapper.text()).toContain('No changes yet.')
    await byRole(wrapper, 'textbox', { name: /^Title/ }).setValue('Obon Rally')
    api.PUT.mockResolvedValueOnce(ok(stampRally({ title: 'Obon Rally' })))
    await press(wrapper, 'Save Stamp Rally')
    const [, init] = api.PUT.mock.calls[0] as [string, { body: Record<string, unknown> }]
    expect(init.body).toMatchObject({
      title: 'Obon Rally',
      stamps: [
        { id: 41, password: 'moon' },
        { id: 42, password: 'fox' },
      ],
      prizes: [{ name: 'Paper Lantern' }],
    })
    expect(wrapper.emitted('saved')).toHaveLength(1)
  })
})
