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

import RaffleFormTab from '@/components/admin/RaffleFormTab.vue'
import { useRafflesStore } from '@/stores/raffles'
import { axeFindings } from '@/__tests__/axe'
import { typeNumber } from '@/__tests__/kitControls'
import { allByRole, byRole, hasRole, nameOf } from '@/__tests__/queries'
import { raffle } from '@/__tests__/raffleFixtures'

enableAutoUnmount(afterEach)

async function mountForm(): Promise<VueWrapper> {
  const wrapper = mount(RaffleFormTab, {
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

async function save(wrapper: VueWrapper): Promise<void> {
  await byRole(wrapper, 'button', { name: 'Save Raffle' }).trigger('click')
  await flushPromises()
}

beforeEach(() => {
  setActivePinia(createPinia())
  api.GET.mockResolvedValue(ok({ maps: [], raffles: [] }))
})

describe('RaffleFormTab', () => {
  it('keeps the groups every system’s form has, in their order', async () => {
    useRafflesStore().newRaffleForm()
    const wrapper = await mountForm()
    expect(allByRole(wrapper, 'heading').map(nameOf)).toEqual([
      'New Raffle',
      'Basics',
      'Dates',
      'Festival',
      'Entries',
      'Signing Up',
    ])
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('says what is missing beside the field, once Save is pressed, and goes to it', async () => {
    useRafflesStore().newRaffleForm()
    const wrapper = await mountForm()
    const title = byRole(wrapper, 'textbox', { name: /^Title/ })
    expect(title.attributes('aria-invalid')).toBeUndefined()
    await save(wrapper)
    expect(api.POST).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Give the raffle a title.')
    expect(document.activeElement).toBe(title.element)

    await title.setValue('Lantern Raffle')
    expect(wrapper.text()).not.toContain('Give the raffle a title.')
    api.POST.mockResolvedValueOnce(ok(raffle({ title: 'Lantern Raffle' }), 201))
    await save(wrapper)
    expect(api.POST).toHaveBeenCalledOnce()
    expect(wrapper.emitted('saved')).toHaveLength(1)
  })

  it('says whether anything has changed', async () => {
    useRafflesStore().editRaffleForm(raffle())
    const wrapper = await mountForm()
    expect(wrapper.text()).toContain('No changes yet.')
    await byRole(wrapper, 'textbox', { name: /^Title/ }).setValue('Another name')
    expect(wrapper.text()).toContain('You have unsaved changes.')
  })

  it('swaps one price for a ladder of them', async () => {
    useRafflesStore().newRaffleForm()
    const wrapper = await mountForm()
    expect(hasRole(wrapper, 'spinbutton', { name: 'Cost Per Entry' })).toBe(true)
    await byRole(wrapper, ['button', 'radio'], { name: 'Custom Cost per Entry' }).trigger('click')
    expect(hasRole(wrapper, 'spinbutton', { name: 'Cost Per Entry' })).toBe(false)

    await typeNumber(byRole(wrapper, 'spinbutton', { name: 'Cost of Entry 1' }), '1000')
    await byRole(wrapper, 'button', { name: 'Add Entry Cost' }).trigger('click')
    await typeNumber(byRole(wrapper, 'spinbutton', { name: 'Cost of Entry 2' }), '2500')
    expect(wrapper.text()).toContain('A player may buy 2, for 3,500 gil in all.')
    await byRole(wrapper, 'button', { name: 'Remove entry 1' }).trigger('click')
    expect(wrapper.text()).toContain('A player may buy 1, for 2,500 gil in all.')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })
})
