import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) })
const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))

import AffiliateFormTab from '@/components/admin/AffiliateFormTab.vue'
import { useAffiliatesStore } from '@/stores/affiliates'
import { axeFindings } from '@/__tests__/axe'
import { allByRole, byRole, nameOf } from '@/__tests__/queries'

enableAutoUnmount(afterEach)

async function mountForm(): Promise<VueWrapper> {
  const wrapper = mount(AffiliateFormTab, {
    global: {
      stubs: {
        ImagePicker: true,
        MarkdownEditor: { props: ['modelValue'], template: '<textarea :value="modelValue" />' },
      },
    },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

async function press(wrapper: VueWrapper, name: string): Promise<void> {
  await byRole(wrapper, 'button', { name }).trigger('click')
  await flushPromises()
}

beforeEach(() => {
  setActivePinia(createPinia())
  Object.values(api).forEach((fn) => fn.mockReset())
  api.GET.mockImplementation(async (path: string) =>
    path === '/affiliates' ? ok({ affiliates: [] }) : ok({ webhookUrl: '' }),
  )
  api.POST.mockResolvedValue(ok({}, 201))
})

describe('AffiliateFormTab', () => {
  it('keeps the groups every system’s form has, in their order', async () => {
    useAffiliatesStore().newAffiliateForm()
    const wrapper = await mountForm()
    expect(allByRole(wrapper, 'heading').map(nameOf)).toEqual([
      'New Affiliate',
      'Basics',
      'Opening Hours',
      'Owners and Location',
      'Discord Post',
      'Preview',
    ])
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('says what is missing beside each field, then saves the affiliate', async () => {
    useAffiliatesStore().newAffiliateForm()
    const wrapper = await mountForm()
    await press(wrapper, 'Save Affiliate')
    expect(api.POST).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Give the affiliate a name.')
    expect(wrapper.text()).toContain('Name at least one owner.')
    expect(await axeFindings(wrapper.element)).toEqual([])

    await byRole(wrapper, 'textbox', { name: /^Name/ }).setValue('Porcelain Fox')
    await byRole(wrapper, 'textbox', { name: 'Owner 1' }).setValue('Tara Moon')
    await press(wrapper, 'Add Owner')
    await byRole(wrapper, 'textbox', { name: 'Owner 2' }).setValue('Yao Shi')
    await press(wrapper, 'Save Affiliate')
    const [, init] = api.POST.mock.calls[0] as [string, { body: Record<string, unknown> }]
    expect(init.body).toMatchObject({ name: 'Porcelain Fox', owners: ['Tara Moon', 'Yao Shi'] })
    expect(wrapper.emitted('saved')).toHaveLength(1)
  })

  it('asks for the opening time of hours that would be dropped without one', async () => {
    const store = useAffiliatesStore()
    store.newAffiliateForm()
    store.affiliateForm!.name = 'Porcelain Fox'
    store.affiliateForm!.owners[0]!.value = 'Tara Moon'
    const wrapper = await mountForm()
    const missing = 'Give each one the time it opens, or remove it.'

    const row = byRole(wrapper, 'group', { name: 'Hours 1' })
    await byRole(row, 'textbox', { name: 'Label' }).setValue('Weekends')
    await press(wrapper, 'Save Affiliate')
    expect(wrapper.text()).toContain(missing)
    expect(api.POST).not.toHaveBeenCalled()
    expect(await axeFindings(wrapper.element)).toEqual([])

    store.affiliateForm!.hours[0]!.start = '19:00'
    await flushPromises()
    expect(wrapper.text()).not.toContain(missing)
    await press(wrapper, 'Save Affiliate')
    const [, init] = api.POST.mock.calls[0] as [string, { body: Record<string, unknown> }]
    expect(init.body).toMatchObject({ hours: [{ label: 'Weekends', start: '19:00' }] })
  })

  it('takes hours and owners off again', async () => {
    const store = useAffiliatesStore()
    store.newAffiliateForm()
    store.affiliateForm!.owners[0]!.value = 'Tara Moon'
    const wrapper = await mountForm()
    const before = store.affiliateForm!.hours.length
    await press(wrapper, 'Add Hours')
    await press(wrapper, `Remove hours ${String(before + 1)}`)
    expect(store.affiliateForm!.hours).toHaveLength(before)

    await press(wrapper, 'Add Owner')
    await press(wrapper, 'Remove Tara Moon')
    expect(store.affiliateForm!.owners.map((o) => o.value)).toEqual([''])
  })
})
