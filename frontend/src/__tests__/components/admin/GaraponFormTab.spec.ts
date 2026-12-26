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

import GaraponFormTab from '@/components/admin/GaraponFormTab.vue'
import { useGaraponsStore } from '@/stores/garapons'
import { axeFindings } from '@/__tests__/axe'
import { choose, typeNumber } from '@/__tests__/kitControls'
import { garapon } from '@/__tests__/garaponFixtures'
import { allByRole, byRole, nameOf } from '@/__tests__/queries'

enableAutoUnmount(afterEach)

async function mountForm(): Promise<VueWrapper> {
  const wrapper = mount(GaraponFormTab, {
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
  await byRole(wrapper, 'button', { name }).trigger('click')
  await flushPromises()
}

beforeEach(() => {
  setActivePinia(createPinia())
  Object.values(api).forEach((fn) => fn.mockReset())
  api.GET.mockResolvedValue(
    ok({ garapons: [], stampRallies: [{ id: 9, title: 'Lantern Rally', status: 'open' }] }),
  )
})

describe('GaraponFormTab', () => {
  it('keeps the groups every system’s form has, in their order', async () => {
    useGaraponsStore().newGaraponForm()
    const wrapper = await mountForm()
    expect(allByRole(wrapper, 'heading').map(nameOf)).toEqual([
      'New Garapon',
      'Basics',
      'Draws',
      'Prizes',
    ])
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('asks for a title and a named grand prize, then saves the drum', async () => {
    useGaraponsStore().newGaraponForm()
    const wrapper = await mountForm()
    await press(wrapper, 'Save Garapon')
    expect(api.POST).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Give the garapon a title.')
    expect(wrapper.text()).toContain('Give the grand prize a name.')

    await byRole(wrapper, 'textbox', { name: /^Title/ }).setValue('Obon Garapon')
    await byRole(wrapper, 'textbox', { name: 'Prize Name' }).setValue('Golden Teapot')
    await choose(byRole(wrapper, 'combobox', { name: 'Stamp Rally' }), 'Lantern Rally')
    await typeNumber(byRole(wrapper, 'spinbutton', { name: 'Draws Per Link' }), '3')

    await press(wrapper, 'Add Prize')
    await allByRole(wrapper, 'textbox', { name: 'Prize Name' })[1]!.setValue('Tea Tin')
    // One drum holds one grand prize: choosing another lets go of the first.
    await allByRole(wrapper, 'radio', { name: 'Grand prize' })[1]!.trigger('click')
    expect(
      allByRole(wrapper, 'radio', { name: 'Grand prize' }).map((radio) =>
        radio.attributes('aria-checked'),
      ),
    ).toEqual(['false', 'true'])
    expect(await axeFindings(wrapper.element)).toEqual([])

    api.POST.mockResolvedValueOnce(ok(garapon(), 201))
    await press(wrapper, 'Save Garapon')
    const [, init] = api.POST.mock.calls[0] as [string, { body: Record<string, unknown> }]
    expect(init.body).toMatchObject({
      title: 'Obon Garapon',
      stampRallyId: 9,
      defaultDraws: 3,
      prizes: [
        { name: 'Golden Teapot', isGrand: false },
        { name: 'Tea Tin', isGrand: true },
      ],
    })
    expect(wrapper.emitted('saved')).toHaveLength(1)
  })
})
