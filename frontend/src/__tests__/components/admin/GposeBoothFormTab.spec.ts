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
import { soon } from '../../../../../shared/test/web/wait.js'

const SAVED = 'https://apps.example/images/gpose_examples/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png'

const booth: GposeBooth = {
  id: 3,
  title: 'Lantern Gpose',
  description: '',
  mode: 'basic',
  maxSignups: 5,
  maxWaitlist: 0,
  perPerson: 1,
  slotStep: 15,
  status: 'open',
  festivalMapId: null,
  festivalMapName: '',
  occupantId: null,
  stallName: '',
  createdAt: '2026-07-01T00:00:00Z',
  types: [{ typeId: 1, name: 'Solo', price: 0, minutes: 0 }],
  windows: [],
  examples: [{ id: 5, url: SAVED }],
  bookedCount: 0,
  waitlistCount: 0,
  waitingCount: 0,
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

beforeEach(() => {
  setActivePinia(createPinia())
  Object.values(api).forEach((fn) => fn.mockReset())
  api.GET.mockImplementation(async (path: string) =>
    ok(
      path === '/gpose-types'
        ? { types: [{ id: 1, name: 'Solo', createdAt: '2026-07-01T00:00:00Z', boothCount: 1 }] }
        : { maps: [] },
    ),
  )
})

describe('a booth form example gposes', () => {
  it('shows the saved ones and the ones picked, each with a remove button', async () => {
    const store = useGposeStore()
    store.editBoothForm(booth)
    const wrapper = mountForm()
    await flushPromises()

    const input = wrapper.get<HTMLInputElement>('input[type="file"]')
    expect(input.attributes('accept')).toBe('image/png,image/jpeg,image/webp')
    expect(input.attributes('multiple')).toBeDefined()
    // jsdom opens no file picker, so the click is only watched.
    const click = vi.spyOn(input.element, 'click').mockImplementation(() => undefined)
    const addButton = wrapper
      .findAll('button')
      .find((b) => b.text().includes('Add Example Gposes'))!
    await addButton.trigger('click')
    expect(click).toHaveBeenCalled()

    const file = new File(['png'], 'new.png', { type: 'image/png' })
    Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
    await input.trigger('change')
    // The preview is read by a FileReader, which answers on a later turn.
    await soon(() => expect(wrapper.findAll('.thumb-grid-item')).toHaveLength(2))

    const tiles = wrapper.findAll('.thumb-grid-item')
    expect(tiles[0]!.get('img').attributes('src')).toBe(SAVED)
    expect(tiles[1]!.get('img').attributes('src')).toMatch(/^data:image\/png;base64,/)
    expect(tiles[1]!.text()).toContain('New')
    expect(await axeFindings(wrapper.element)).toEqual([])

    await tiles[0]!.get('button[aria-label="Remove example gpose 1"]').trigger('click')
    expect(store.boothForm!.removedExamples).toEqual([5])
    await wrapper.get('button[aria-label="Remove new.png"]').trigger('click')
    expect(wrapper.find('.thumb-grid').exists()).toBe(false)
    wrapper.unmount()
  })

  it('stops taking more once the booth has the most it shows', async () => {
    const store = useGposeStore()
    store.editBoothForm({
      ...booth,
      examples: Array.from({ length: 12 }, (_, i) => ({ id: i + 1, url: `${SAVED}?${i}` })),
    })
    const wrapper = mountForm()
    await flushPromises()
    const addButton = wrapper
      .findAll('button')
      .find((b) => b.text().includes('Add Example Gposes'))!
    expect(addButton.attributes('disabled')).toBeDefined()
    wrapper.unmount()
  })
})
