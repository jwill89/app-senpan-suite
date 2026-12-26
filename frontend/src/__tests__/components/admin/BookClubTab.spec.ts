import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) })
const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))

import BookClubTab from '@/components/admin/BookClubTab.vue'
import { useBookclubStore } from '@/stores/bookclub'
import { axeFindings } from '@/__tests__/axe'
import { byRole, hasRole } from '@/__tests__/queries'

const HOOK = 'https://discord.com/api/webhooks/1/abc'
const LIST = { id: 3, club: 'yaoi', title: 'Winter Reading', createdAt: null }
const ITEM = {
  id: 9,
  title: 'The Lantern Keeper',
  summary: '',
  coverImage: '',
  format: 'Manhwa',
  genres: '',
  tropes: '',
  chapters: '156',
  comments: '',
  sources: [],
}

enableAutoUnmount(afterEach)

async function open(): Promise<VueWrapper> {
  const wrapper = mount(BookClubTab, {
    global: {
      stubs: {
        MarkdownEditor: { props: ['modelValue'], template: '<textarea :value="modelValue" />' },
      },
    },
    attachTo: document.body,
  })
  useBookclubStore().openClub('yaoi')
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
  api.GET.mockImplementation(async (path: string) => {
    if (path.endsWith('/webhook')) {
      return ok({ webhookUrl: '' })
    }
    return path.endsWith('/{id}')
      ? ok({ ...LIST, items: [ITEM] })
      : ok({ readingLists: [{ ...LIST, itemCount: 1 }] })
  })
  api.PUT.mockResolvedValue(ok({ webhookUrl: HOOK }))
})

describe('BookClubTab', () => {
  it('edits an item on a screen of its own, and comes back to its list', async () => {
    const wrapper = await open()
    await press(wrapper, 'Winter Reading')
    expect(wrapper.text()).toContain('Manhwa, 156 chapters')
    expect(await axeFindings(wrapper.element)).toEqual([])

    await press(wrapper, 'Edit The Lantern Keeper')
    expect(hasRole(wrapper, 'heading', { name: 'Edit Item' })).toBe(true)
    await byRole(wrapper, 'textbox', { name: 'Chapters' }).setValue('157')
    await press(wrapper, 'Save Item')
    const [, init] = api.PUT.mock.calls[0] as [string, { body: Record<string, unknown> }]
    expect(init.body).toMatchObject({ title: 'The Lantern Keeper', chapters: '157' })
    expect(hasRole(wrapper, 'heading', { name: 'Winter Reading' })).toBe(true)
  })

  it('keeps what is typed when another admin changes the list', async () => {
    const store = useBookclubStore()
    const wrapper = await open()
    await press(wrapper, 'Winter Reading')
    await press(wrapper, 'New Item')
    await byRole(wrapper, 'textbox', { name: /^Title/ }).setValue('Half Typed')
    await store.loadListDetail(LIST.id)
    await flushPromises()
    expect(store.itemForm.title).toBe('Half Typed')
  })

  it('sets the club’s webhook on a screen of its own', async () => {
    const wrapper = await open()
    await wrapper
      .findAll('button')
      .find((b) => b.text() === 'Webhook')!
      .trigger('click')
    await flushPromises()
    expect(hasRole(wrapper, 'heading', { name: 'Yaoi Book Club Webhook' })).toBe(true)
    await byRole(wrapper, 'textbox', { name: 'Discord Webhook' }).setValue(HOOK)
    await press(wrapper, 'Save Webhook')
    expect(useBookclubStore().webhookUrl).toBe(HOOK)
    expect(hasRole(wrapper, 'heading', { name: 'Yaoi Book Club Webhook' })).toBe(false)
  })
})
