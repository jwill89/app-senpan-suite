import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { GposeBooth } from '@/api/client'

// The form reads its pickers' sources through the API client; only its calls are faked.
const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) })
const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))

import GposeBoothFormTab from '@/components/admin/GposeBoothFormTab.vue'
import { useGposeStore } from '@/stores/gpose'
import { axeFindings } from '@/__tests__/axe'
import { typeNumber } from '@/__tests__/kitControls'
import { gposeBooth } from '@/__tests__/gposeFixtures'
import { allByRole, byRole, hasRole, nameOf } from '@/__tests__/queries'

const SAVED = 'images/gpose_examples/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png'
let whole: GposeBooth

enableAutoUnmount(afterEach)

async function mountForm(): Promise<VueWrapper> {
  const wrapper = mount(GposeBoothFormTab, {
    global: {
      stubs: {
        MarkdownEditor: { props: ['modelValue'], template: '<textarea :value="modelValue" />' },
      },
    },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

/** Opens a booth in the form, read whole as its row's Edit does. */
async function edit(over: Partial<GposeBooth> = {}): Promise<VueWrapper> {
  whole = gposeBooth(over)
  await useGposeStore().openBoothForm(whole)
  return mountForm()
}

async function press(wrapper: VueWrapper, name: string): Promise<void> {
  await byRole(wrapper, 'button', { name }).trigger('click')
  await flushPromises()
}

/** Picks a type from the Add Type menu. */
async function offer(wrapper: VueWrapper, name: string): Promise<void> {
  await byRole(wrapper, 'button', { name: 'Add Type' }).trigger('keydown', { key: 'Enter' })
  await flushPromises()
  await byRole(wrapper, 'menuitem', { name }).trigger('click')
  await flushPromises()
}

const image = (dir: string, name: string) => ({
  name,
  url: `https://apps.example/images/${dir}/${name}`,
  path: `images/${dir}/${name}`,
  size: 1,
  modified: '',
})
const type = (id: number, name: string) => ({
  id,
  name,
  createdAt: '2026-07-01T00:00:00Z',
  boothCount: 1,
})

beforeEach(() => {
  setActivePinia(createPinia())
  Object.values(api).forEach((fn) => fn.mockReset())
  api.GET.mockImplementation(async (path: string) => {
    switch (path) {
      case '/gpose-booths/{id}':
        return ok(whole)
      case '/gpose-booths':
        return ok({ booths: [] })
      case '/gpose-types':
        return ok({ types: [type(1, 'Solo'), type(2, 'Couple')] })
      case '/image-categories':
        return ok({
          categories: [
            { name: 'Gpose Examples', dir: 'gpose_examples', fileCount: 2, totalSize: 2 },
          ],
        })
      case '/image-categories/{dir}/images':
        return ok({
          dir: 'gpose_examples',
          images: [
            image('gpose_examples', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png'),
            image('gpose_examples', 'lantern.webp'),
          ],
        })
      default:
        return ok({ maps: [] })
    }
  })
})

describe('GposeBoothFormTab', () => {
  it('keeps the groups every system’s form has, in their order', async () => {
    useGposeStore().newBoothForm()
    const wrapper = await mountForm()
    const headings = () => allByRole(wrapper, 'heading').map(nameOf)
    const groups = ['New Gpose Booth', 'Basics', 'Dates', 'Festival', 'Sign-ups']
    expect(headings()).toEqual([...groups, 'Types Offered', 'The Gposer'])
    // A timeslot booth is open at times of its own.
    await press(wrapper, 'Timeslot Signup')
    expect(headings()).toEqual([...groups, 'Open Times', 'Types Offered', 'The Gposer'])
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('says what is missing beside each field, then saves the booth', async () => {
    useGposeStore().newBoothForm()
    const wrapper = await mountForm()
    await press(wrapper, 'Save Booth')
    expect(api.POST).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Give the booth a title.')
    expect(wrapper.text()).toContain('Offer at least one type.')
    expect(await axeFindings(wrapper.element)).toEqual([])

    // With the title there, Save goes to the button that adds a type.
    await byRole(wrapper, 'textbox', { name: /^Title/ }).setValue('Lantern Gpose')
    await press(wrapper, 'Save Booth')
    expect(document.activeElement).toBe(byRole(wrapper, 'button', { name: 'Add Type' }).element)

    await offer(wrapper, 'Couple')
    const couple = byRole(wrapper, 'group', { name: 'Couple' })
    await typeNumber(byRole(couple, 'spinbutton', { name: 'Price (gil)' }), '5000')
    // A basic booth's gposes have no length.
    expect(hasRole(couple, 'spinbutton', { name: 'Length (minutes)' })).toBe(false)
    await typeNumber(byRole(wrapper, 'spinbutton', { name: 'Most Sign-ups' }), '8')

    api.POST.mockResolvedValueOnce(ok(gposeBooth(), 201))
    await press(wrapper, 'Save Booth')
    const [, init] = api.POST.mock.calls[0] as [string, { body: Record<string, unknown> }]
    expect(init.body).toMatchObject({
      title: 'Lantern Gpose',
      mode: 'basic',
      maxSignups: 8,
      types: [{ typeId: 2, price: 5000, minutes: 0 }],
      windows: [],
    })
    expect(wrapper.emitted('saved')).toHaveLength(1)
  })

  it('asks a timeslot booth for open times, each with a start and an end', async () => {
    const wrapper = await edit({
      mode: 'timeslot',
      types: [{ typeId: 1, name: 'Solo', price: 0, minutes: 30 }],
    })
    const missing = 'Add at least one open time, each with a start and an end.'
    await press(wrapper, 'Save Booth')
    expect(wrapper.text()).toContain(missing)
    expect(document.activeElement).toBe(
      byRole(wrapper, 'button', { name: 'Add Open Time' }).element,
    )

    await press(wrapper, 'Add Open Time')
    expect(wrapper.text()).toContain(missing)
    useGposeStore().boothForm!.windows = [
      { startAt: '2026-08-01T18:00:00Z', endAt: '2026-08-01T20:00:00Z' },
    ]
    await flushPromises()
    expect(wrapper.text()).not.toContain(missing)
    expect(await axeFindings(wrapper.element)).toEqual([])

    await press(wrapper, 'Remove open time 1')
    expect(useGposeStore().boothForm!.windows).toEqual([])
  })

  it('offers each of the site’s types once, and takes one off again', async () => {
    const wrapper = await edit()
    await offer(wrapper, 'Couple')
    // Nothing is left to add.
    expect(hasRole(wrapper, 'button', { name: 'Add Type' })).toBe(false)
    await press(wrapper, 'Remove Solo')
    expect(useGposeStore().boothForm!.types.map((t) => t.typeId)).toEqual([2])
    expect(hasRole(wrapper, 'button', { name: 'Add Type' })).toBe(true)
  })

  it('picks its example gposes from the image library, like every picture field', async () => {
    const store = useGposeStore()
    const wrapper = await edit({ examples: [SAVED] })
    // No upload of its own: the shared picker over the library.
    expect(wrapper.find('input[type="file"]').exists()).toBe(false)
    const picked = allByRole(wrapper, 'img', { name: /^Example gpose \d+$/ })
    expect(picked).toHaveLength(1)
    expect(picked[0]!.attributes('src')).toBe(`/${SAVED}`)
    expect(await axeFindings(wrapper.element)).toEqual([])

    await press(wrapper, 'Use lantern.webp')
    expect(store.boothForm!.examples).toEqual([SAVED, 'images/gpose_examples/lantern.webp'])
    await press(wrapper, 'Remove example gpose 1')
    expect(store.boothForm!.examples).toEqual(['images/gpose_examples/lantern.webp'])
  })

  it('edits the Discord channel its gposes are posted to', async () => {
    const hook = 'https://discord.com/api/webhooks/1/abc'
    const wrapper = await edit({ webhookUrl: hook })
    const input = byRole(wrapper, 'textbox', { name: 'Discord Webhook' })
    expect((input.element as HTMLInputElement).value).toBe(hook)
    await input.setValue('')
    expect(useGposeStore().boothForm!.webhookUrl).toBe('')
  })
})
