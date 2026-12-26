import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { ReadingList } from '@/api/client'

const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) })
const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))

import BookClubItemForm from '@/components/admin/BookClubItemForm.vue'
import { useBookclubStore } from '@/stores/bookclub'
import { axeFindings } from '@/__tests__/axe'
import { allByRole, byRole, hasRole, nameOf } from '@/__tests__/queries'

const FOUND = {
  title: 'The Lantern Keeper',
  summary: 'Two keepers, one light.',
  coverImage: 'https://example.com/cover.png',
  format: 'Manhwa',
  genres: 'Romance',
  chapters: '156',
  sources: [{ title: 'AniList', url: 'https://anilist.co/manga/1' }],
}

enableAutoUnmount(afterEach)

async function mountForm(): Promise<VueWrapper> {
  const wrapper = mount(BookClubItemForm, {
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

async function press(wrapper: VueWrapper, name: string | RegExp): Promise<void> {
  await byRole(wrapper, 'button', { name }).trigger('click')
  await flushPromises()
}

beforeEach(() => {
  setActivePinia(createPinia())
  Object.values(api).forEach((fn) => fn.mockReset())
  api.GET.mockImplementation(async (path: string) =>
    path.endsWith('/lookup') ? ok({ results: [FOUND] }) : ok({ id: 3, title: 'Winter', items: [] }),
  )
  api.POST.mockResolvedValue(ok({}, 201))
  const store = useBookclubStore()
  store.selectedList = { id: 3, title: 'Winter', items: [] } as unknown as ReadingList
  store.newItem()
})

describe('BookClubItemForm', () => {
  it('keeps the groups every system’s form has, in their order', async () => {
    const wrapper = await mountForm()
    expect(allByRole(wrapper, 'heading').map(nameOf)).toEqual([
      'New Item',
      'From AniList',
      'Basics',
      'Comments',
      'Sources',
      'Preview',
    ])
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('fills itself in from AniList, then saves the item', async () => {
    const wrapper = await mountForm()
    await press(wrapper, 'Save Item')
    expect(wrapper.text()).toContain('Give the item its title.')
    expect(api.POST).not.toHaveBeenCalled()

    await byRole(wrapper, 'searchbox', { name: 'Find a Title' }).setValue('lantern')
    await press(wrapper, 'Search')
    expect(wrapper.text()).toContain('Manhwa, 156 chapters')
    expect(await axeFindings(wrapper.element)).toEqual([])
    await press(wrapper, /^The Lantern Keeper/)
    expect(hasRole(wrapper, 'group', { name: 'AniList' })).toBe(true)

    await byRole(wrapper, 'textbox', { name: 'Tropes' }).setValue('Slow Burn')
    await press(wrapper, 'Save Item')
    const [, init] = api.POST.mock.calls[0] as [string, { body: Record<string, unknown> }]
    expect(init.body).toMatchObject({
      title: 'The Lantern Keeper',
      tropes: 'Slow Burn',
      chapters: '156',
      sources: [{ title: 'AniList', url: 'https://anilist.co/manga/1' }],
    })
    expect(wrapper.emitted('saved')).toHaveLength(1)
  })

  it('flags a source with no link, instead of dropping it', async () => {
    const store = useBookclubStore()
    store.itemForm.title = 'The Lantern Keeper'
    const wrapper = await mountForm()
    await press(wrapper, 'Add Source')
    const count = store.itemForm.sources.length
    const row = byRole(wrapper, 'group', { name: `Source ${String(count)}` })
    await byRole(row, 'textbox', { name: 'Title' }).setValue('Official release')
    await press(wrapper, 'Save Item')
    expect(wrapper.text()).toContain('Give each one its link, or remove it.')
    expect(api.POST).not.toHaveBeenCalled()
    expect(await axeFindings(wrapper.element)).toEqual([])

    await press(wrapper, 'Remove Official release')
    expect(store.itemForm.sources).toHaveLength(count - 1)
    await press(wrapper, 'Save Item')
    expect(api.POST).toHaveBeenCalledOnce()
  })

  it('shows the cover it has, and takes it off', async () => {
    useBookclubStore().itemForm.coverImage = '/images/book_covers/lantern.png'
    const wrapper = await mountForm()
    expect(hasRole(wrapper, 'img', { name: 'The cover picked' })).toBe(true)
    await press(wrapper, 'Remove')
    expect(useBookclubStore().itemForm.coverImage).toBe('')
    expect(hasRole(wrapper, 'img', { name: 'The cover picked' })).toBe(false)
  })
})
