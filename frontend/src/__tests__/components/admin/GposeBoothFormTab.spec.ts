import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { GposeBooth } from '@/api/client'

// The form reads its pickers' sources through the API client; only its calls are faked.
const ok = (data: unknown) => ({ data, response: new Response(null, { status: 200 }) })
const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))

import GposeBoothFormTab from '@/components/admin/GposeBoothFormTab.vue'
import { useGposeStore } from '@/stores/gpose'
import { axeFindings } from '@/__tests__/axe'
import { allByRole, byRole } from '@/__tests__/queries'
import { controlLabeled } from '@/__tests__/labels'

const SAVED = 'images/gpose_examples/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png'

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
  examples: [SAVED],
  bookedCount: 0,
  waitlistCount: 0,
  waitingCount: 0,
  coverImage: '',
}

function mountForm() {
  return mount(GposeBoothFormTab, {
    global: {
      stubs: {
        MarkdownEditor: {
          props: ['modelValue'],
          template: '<textarea aria-label="Description" />',
        },
      },
    },
    attachTo: document.body,
  })
}

const image = (dir: string, name: string) => ({
  name,
  url: `https://apps.example/images/${dir}/${name}`,
  path: `images/${dir}/${name}`,
  size: 1,
  modified: '',
})

beforeEach(() => {
  setActivePinia(createPinia())
  Object.values(api).forEach((fn) => fn.mockReset())
  api.GET.mockImplementation(async (path: string) => {
    switch (path) {
      case '/gpose-types':
        return ok({
          types: [{ id: 1, name: 'Solo', createdAt: '2026-07-01T00:00:00Z', boothCount: 1 }],
        })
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

describe('a booth form', () => {
  it('picks its example gposes from the image library, like every picture field', async () => {
    const store = useGposeStore()
    store.editBoothForm(booth)
    const wrapper = mountForm()
    await flushPromises()

    // No upload of its own: the shared picker over the library.
    expect(wrapper.find('input[type="file"]').exists()).toBe(false)
    // The examples picked, each a picture named by its place.
    const picked = allByRole(wrapper, 'img', { name: /^Example gpose \d+$/ })
    expect(picked).toHaveLength(1)
    expect(picked[0]!.attributes('src')).toBe(`/${SAVED}`)
    expect(await axeFindings(wrapper.element)).toEqual([])

    // Every picture in the library is named alike: only its title says which file it is.
    const lantern = allByRole(wrapper, 'button', { name: 'Use this image' }).find(
      (t) => t.attributes('title') === 'lantern.webp',
    )!
    await lantern.trigger('click')
    expect(store.boothForm!.examples).toEqual([SAVED, 'images/gpose_examples/lantern.webp'])

    await byRole(wrapper, 'button', { name: 'Remove example gpose 1' }).trigger('click')
    expect(store.boothForm!.examples).toEqual(['images/gpose_examples/lantern.webp'])
    wrapper.unmount()
  })

  it('edits when visitors may sign up', async () => {
    const store = useGposeStore()
    store.editBoothForm({ ...booth, availableFrom: '2026-08-01T17:00:00Z' })
    const wrapper = mountForm()
    await flushPromises()
    const from = controlLabeled(wrapper, 'Available From')
    expect((from.element as HTMLInputElement).value).not.toBe('')
    await controlLabeled(wrapper, 'Available To').setValue('2026-08-02T23:00')
    expect(store.boothForm!.availableTo).toBe('2026-08-02T23:00')
    wrapper.unmount()
  })

  it('edits the Discord channel its gposes are posted to, labeled as one', async () => {
    const store = useGposeStore()
    const hook = 'https://discord.com/api/webhooks/1/abc'
    store.editBoothForm({ ...booth, webhookUrl: hook })
    const wrapper = mountForm()
    await flushPromises()
    // Named by its label as a Discord webhook.
    const input = byRole(wrapper, 'textbox', { name: 'Discord Webhook' })
    expect((input.element as HTMLInputElement).value).toBe(hook)
    await input.setValue('')
    expect(store.boothForm!.webhookUrl).toBe('')
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })
})
