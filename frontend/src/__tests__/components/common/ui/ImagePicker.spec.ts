import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { Image, ImageCategory } from '@/api/client'

// The store calls the API client and the upload helper; only those are faked (unwrap
// is the real one). Each client fake answers a call's `{ data, error, response }`.
const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) })
const api = vi.hoisted(() => ({ GET: vi.fn() }))
const apiUpload = vi.hoisted(() => vi.fn())
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  apiUpload,
}))

/** The directories the category listing was asked for, in order. */
function listedDirs(): string[] {
  return api.GET.mock.calls
    .filter(([path]) => path === '/image-categories/{dir}/images')
    .map(([, init]) => (init as { params: { path: { dir: string } } }).params.path.dir)
}

import ImagePicker from '@/components/common/ui/ImagePicker.vue'
import { useAuthStore } from '@/stores/auth'
import { axeFindings } from '@/__tests__/axe'
import { choose, optionsShown } from '@/__tests__/kitControls'
import { allByRole, byRole, hasRole, nameOf } from '@/__tests__/queries'
import type { Account } from '@/api/client'

/** The category being browsed. */
function category(wrapper: VueWrapper) {
  return byRole(wrapper, 'combobox', { name: 'Image category' })
}

/** The library's thumbnails, in order, each a button named "Use" and its file's name. */
function thumbs(wrapper: VueWrapper) {
  return allByRole(wrapper, 'button', { name: /^Use / })
}

/** The one thumbnail showing. */
function thumb(wrapper: VueWrapper) {
  return byRole(wrapper, 'button', { name: /^Use / })
}

/** The Upload button, there only for those who may upload. */
const UPLOAD = { name: 'Upload images into this category' }

function cat(name: string, dir: string): ImageCategory {
  return { name, dir, fileCount: 0, totalSize: 0 }
}
function entry(dir: string, name: string): Image {
  return {
    name,
    url: `https://h/images/${dir}/${name}`,
    path: `images/${dir}/${name}`,
    size: 1,
    modified: '',
  }
}

beforeEach(() => {
  setActivePinia(createPinia())
  api.GET.mockReset()
  apiUpload.mockReset()
  apiUpload.mockResolvedValue({ uploaded: [entry('raffles', 'new.png')], skipped: [] })
  api.GET.mockImplementation(async (path: string, init?: { params: { path: { dir: string } } }) => {
    if (path === '/image-categories') {
      return ok({ categories: [cat('Raffle', 'raffles'), cat('Flourishes', 'flourishes')] })
    }
    const dir = init!.params.path.dir
    return ok({
      dir,
      images:
        dir === 'raffles'
          ? [entry('raffles', 'prize.png')]
          : [entry('flourishes', 'swirl.svg'), entry('flourishes', 'photo.png')],
    })
  })
})

function mountPicker(modelValue = '', props: Record<string, unknown> = {}) {
  return mount(ImagePicker, { props: { modelValue, ...props }, attachTo: document.body })
}

describe('ImagePicker', () => {
  it('loads categories on mount and offers them sorted by name', async () => {
    const wrapper = mountPicker()
    await flushPromises()
    await category(wrapper).trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(optionsShown().map((option) => option.textContent.trim())).toEqual([
      'Flourishes',
      'Raffle',
    ])
    wrapper.unmount()
    expect(api.GET.mock.calls.filter(([p]) => p === '/image-categories')).toHaveLength(1)
  })

  it("starts in the current value's category and highlights it", async () => {
    const wrapper = mountPicker('images/raffles/prize.png')
    await flushPromises()
    expect(category(wrapper).text()).toBe('Raffle')
    expect(nameOf(thumb(wrapper))).toBe('Use prize.png')
    expect(thumb(wrapper).attributes('aria-pressed')).toBe('true')
  })

  it('emits the path by default when an image is clicked', async () => {
    const wrapper = mountPicker('images/raffles/other.png')
    await flushPromises()
    expect(thumb(wrapper).attributes('aria-pressed')).toBe('false')
    await thumb(wrapper).trigger('click')
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['images/raffles/prize.png'])
  })

  it('emits the absolute URL with value-key="url"', async () => {
    const wrapper = mountPicker('https://h/images/raffles/other.png', { valueKey: 'url' })
    await flushPromises()
    await thumb(wrapper).trigger('click')
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([
      'https://h/images/raffles/prize.png',
    ])
  })

  it('switches categories and loads their images on select change', async () => {
    const wrapper = mountPicker('images/raffles/prize.png')
    await flushPromises()
    await choose(category(wrapper), 'Flourishes')
    await flushPromises()
    expect(listedDirs()).toContain('flourishes')
    expect(thumbs(wrapper)).toHaveLength(2)
  })

  it('filters the grid by the extensions prop', async () => {
    const wrapper = mountPicker('images/flourishes/swirl.svg', { extensions: ['.svg'] })
    await flushPromises()
    const shown = thumbs(wrapper)
    expect(shown).toHaveLength(1)
    expect(nameOf(shown[0]!)).toBe('Use swirl.svg')
  })

  it('clears the value via the Remove button', async () => {
    const wrapper = mountPicker('images/raffles/prize.png')
    await flushPromises()
    await byRole(wrapper, 'button', { name: 'Remove image' }).trigger('click')
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([''])
  })

  it('lists images alphabetically by file name, digit-aware', async () => {
    api.GET.mockImplementation(
      async (path: string, init?: { params: { path: { dir: string } } }) =>
        path === '/image-categories'
          ? ok({ categories: [cat('Raffle', 'raffles')] })
          : ok({
              dir: init!.params.path.dir,
              images: ['img10.png', 'Zebra.png', 'img2.png', 'apple.png'].map((n) =>
                entry(init!.params.path.dir, n),
              ),
            }),
    )
    const wrapper = mountPicker('images/raffles/apple.png')
    await flushPromises()
    expect(thumbs(wrapper).map(nameOf)).toEqual([
      'Use apple.png',
      'Use img2.png',
      'Use img10.png',
      'Use Zebra.png',
    ])
  })

  it('has nothing axe flags, empty or holding an image', async () => {
    const empty = mountPicker()
    await flushPromises()
    expect(await axeFindings(empty.element)).toEqual([])

    const chosen = mountPicker('images/raffles/prize.png')
    await flushPromises()
    expect(await axeFindings(chosen.element)).toEqual([])
  })

  describe('list mode', () => {
    function mountList(list: string[], props: Record<string, unknown> = {}) {
      return mount(ImagePicker, {
        props: { list, itemLabel: 'Example gpose', ...props },
        attachTo: document.body,
      })
    }

    it('shows the pictures picked, in order, each with a remove button', async () => {
      const wrapper = mountList(['images/raffles/prize.png', 'images/flourishes/photo.png'])
      await flushPromises()
      const tiles = allByRole(byRole(wrapper, 'list'), 'listitem')
      expect(tiles.map((t) => byRole(t, 'img').attributes('src'))).toEqual([
        '/images/raffles/prize.png',
        '/images/flourishes/photo.png',
      ])
      expect(tiles.map((t) => nameOf(byRole(t, 'img')))).toEqual([
        'Example gpose 1',
        'Example gpose 2',
      ])
      // It opens on the first picture's category, with that one pressed.
      expect(category(wrapper).text()).toBe('Raffle')
      expect(thumb(wrapper).attributes('aria-pressed')).toBe('true')
      expect(await axeFindings(wrapper.element)).toEqual([])

      await byRole(wrapper, 'button', { name: 'Remove example gpose 1' }).trigger('click')
      expect(wrapper.emitted('update:list')?.at(-1)).toEqual([['images/flourishes/photo.png']])
    })

    it('adds a picture clicked, and takes one picked off again', async () => {
      const wrapper = mountList([])
      await flushPromises()
      expect(wrapper.text()).toContain('None picked yet.')
      await choose(category(wrapper), 'Raffle')
      await flushPromises()
      await thumb(wrapper).trigger('click')
      expect(wrapper.emitted('update:list')?.at(-1)).toEqual([['images/raffles/prize.png']])

      await wrapper.setProps({ list: ['images/raffles/prize.png'] })
      await thumb(wrapper).trigger('click')
      expect(wrapper.emitted('update:list')?.at(-1)).toEqual([[]])
      expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    })

    it('takes no more than its max', async () => {
      const wrapper = mountList(['images/flourishes/photo.png'], { max: 1 })
      await flushPromises()
      expect(wrapper.text()).toContain('(1 of 1)')
      await choose(category(wrapper), 'Raffle')
      await flushPromises()
      const full = thumb(wrapper)
      expect(full.attributes('disabled')).toBeDefined()
      await full.trigger('click')
      expect(wrapper.emitted('update:list')).toBeUndefined()
    })
  })

  describe('upload control', () => {
    /** Signs in a user holding exactly the given permission keys. */
    function signIn(...permissions: string[]): void {
      useAuthStore().user = {
        id: 1,
        username: 'u',
        isAdmin: false,
        permissions,
        hasPassword: true,
        owner: false,
      } satisfies Account
    }

    it('is hidden for users without the system-images permission', async () => {
      signIn('teahouse-affiliates')
      const wrapper = mountPicker()
      await flushPromises()
      expect(hasRole(wrapper, 'button', UPLOAD)).toBe(false)
      expect(wrapper.find('input[type="file"]').exists()).toBe(false)
    })

    it('is shown to system-images holders', async () => {
      signIn('system-images')
      const wrapper = mountPicker()
      await flushPromises()
      expect(hasRole(wrapper, 'button', UPLOAD)).toBe(true)
    })

    it('uploads dropped files into the category being browsed', async () => {
      signIn('system-images')
      const wrapper = mountPicker('images/raffles/prize.png')
      await flushPromises()
      const file = new File(['x'], 'new.png', { type: 'image/png' })
      // Dropped on the thumbnail grid, as a person drops files there: the drop zone around the
      // grid has no role of its own (the Upload button is the way in without a pointer).
      await thumb(wrapper).trigger('drop', { dataTransfer: { files: [file] } })
      await flushPromises()

      expect(apiUpload).toHaveBeenCalledTimes(1)
      const [endpoint, form] = apiUpload.mock.calls[0] as unknown as [string, FormData]
      expect(endpoint).toBe('image-categories/raffles/images')
      expect(form.getAll('files')).toHaveLength(1)
      // The category is re-listed so the new image appears in the grid.
      expect(listedDirs().at(-1)).toBe('raffles')
    })

    it('ignores drops when the user cannot upload', async () => {
      const wrapper = mountPicker('images/raffles/prize.png')
      await flushPromises()
      const file = new File(['x'], 'new.png', { type: 'image/png' })
      // Dropped on the thumbnail grid, as a person drops files there: the drop zone around the
      // grid has no role of its own (the Upload button is the way in without a pointer).
      await thumb(wrapper).trigger('drop', { dataTransfer: { files: [file] } })
      await flushPromises()
      expect(apiUpload).not.toHaveBeenCalled()
    })

    it('has nothing axe flags with the upload control shown', async () => {
      signIn('system-images')
      const wrapper = mountPicker('images/raffles/prize.png')
      await flushPromises()
      expect(await axeFindings(wrapper.element)).toEqual([])
    })
  })
})
