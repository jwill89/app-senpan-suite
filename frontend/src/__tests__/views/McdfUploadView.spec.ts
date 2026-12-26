import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest'
import {
  enableAutoUnmount,
  flushPromises,
  mount,
  type DOMWrapper,
  type VueWrapper,
} from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { PublicMcdfLink } from '@/api/client'

// The page reads through the API client and sends through apiUpload; only those are
// faked (unwrap and ApiError are the real ones).
const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) })
const refused = (status: number, detail: string) => ({
  error: { title: 'Refused', detail },
  response: new Response(null, { status }),
})
const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), DELETE: vi.fn() }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))
const apiUpload = vi.hoisted(() => vi.fn())
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  apiUpload,
}))

import McdfUploadView from '@/views/McdfUploadView.vue'
import { ApiError } from '@/lib/api'
import { axeFindings } from '@/__tests__/axe'
import { publicMcdfLink } from '@/__tests__/mcdfFixtures'
import { allByRole, byRole } from '@/__tests__/queries'

const KitTurnstileWidget = {
  name: 'KitTurnstileWidget',
  template: '<div class="turnstile-stub" />',
  methods: { reset: vi.fn() },
}

let shown: PublicMcdfLink | null = publicMcdfLink()
let siteKey = ''

function serve(): void {
  api.GET.mockImplementation((path: string) => {
    switch (path) {
      case '/mcdf-links/{id}/public':
        return Promise.resolve(shown ? ok(shown) : refused(404, 'There is no such upload link.'))
      case '/config':
        return Promise.resolve(ok({ turnstileSiteKey: siteKey }))
      default:
        return Promise.reject(new Error(`unexpected GET ${path}`))
    }
  })
}

async function mountView(): Promise<VueWrapper> {
  const wrapper = mount(McdfUploadView, {
    props: { id: '21' },
    global: { stubs: { KitTurnstileWidget } },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

/** Chooses a file in a file input, as the browser's picker does. */
async function choose(input: DOMWrapper<Element>, file: File): Promise<void> {
  Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
  await input.trigger('change')
}

const mcdf = (name = 'Tara Summer.mcdf', bytes = 70) =>
  new File([new Uint8Array(bytes)], name, { lastModified: 1_765_000_000_000 })
const shot = (type = 'image/png') => new File([new Uint8Array(8)], 'tara.png', { type })

/** What the page's alerts say. */
const alerts = (w: VueWrapper) =>
  allByRole(w, 'alert')
    .map((alert) => alert.text())
    .join(' ')

/** A file field with its caption, limits and problem, as assistive technology finds it. */
const field = (w: VueWrapper, name: string) => byRole(w, 'group', { name: new RegExp(`^${name}`) })

/** What describes a field, its problem first, as a screen reader reads it after the name. */
const described = (w: VueWrapper, name: string) =>
  (field(w, name).attributes('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent.trim() ?? '')
    .join(' ')

const inputs = (w: VueWrapper) => w.findAll('input[type="file"]')
const upload = (w: VueWrapper) => w.findAll('button').find((b) => b.text().includes('Upload'))!

enableAutoUnmount(afterEach)

describe('McdfUploadView', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    shown = publicMcdfLink()
    siteKey = ''
    serve()
  })

  it('says the page opens from its link when this browser has none', async () => {
    shown = null
    const wrapper = await mountView()
    expect(wrapper.text()).toContain('This upload page opens from its link.')
    expect(wrapper.find('form').exists()).toBe(false)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('names the folder and asks for the MCDF, a screenshot and a comment', async () => {
    const wrapper = await mountView()
    expect(wrapper.text()).toContain('Your MCDF goes into Glamours')
    expect(field(wrapper, 'MCDF').text()).toMatch(/up to 2 GB/i)
    expect(field(wrapper, 'Screenshot').text()).toMatch(/up to 32 MB/i)
    expect(inputs(wrapper).length).toBe(2)
    expect(wrapper.find('textarea').exists()).toBe(true)
    expect(upload(wrapper).attributes('disabled')).toBeUndefined()
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('checks the choices before sending anything', async () => {
    const wrapper = await mountView()
    await wrapper.find('form').trigger('submit')
    expect(described(wrapper, 'MCDF')).toContain('Choose the MCDF to send.')
    expect(described(wrapper, 'Screenshot')).toContain('Choose a screenshot')
    expect(document.activeElement).toBe(byRole(field(wrapper, 'MCDF'), 'button').element)
    expect(await axeFindings(wrapper.element)).toEqual([])

    await choose(inputs(wrapper)[0]!, mcdf('tara.zip'))
    await choose(inputs(wrapper)[1]!, shot('image/gif'))
    await wrapper.find('form').trigger('submit')
    // Neither is of a kind its field takes, so the choice is refused as it is made.
    expect(field(wrapper, 'MCDF').text()).toContain('tara.zip')
    expect(field(wrapper, 'Screenshot').text()).toContain('tara.png')
    expect(api.POST).not.toHaveBeenCalled()
  })

  it('sends the MCDF and its screenshot, then says where it arrived', async () => {
    const wrapper = await mountView()
    api.POST.mockResolvedValue(ok({ id: 5, received: 0, bytes: 70, pieceBytes: 30 * 1024 * 1024 }))
    apiUpload.mockImplementation((endpoint: string) =>
      Promise.resolve(
        endpoint.endsWith('/finish')
          ? { name: 'Tara Summer' }
          : { id: 5, received: 70, bytes: 70, pieceBytes: 30 * 1024 * 1024 },
      ),
    )
    await choose(inputs(wrapper)[0]!, mcdf())
    await choose(inputs(wrapper)[1]!, shot())
    await wrapper.find('textarea').setValue('For the summer set.')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(apiUpload.mock.calls.map(([e]) => e)).toEqual([
      'mcdf-uploads/5?offset=0',
      'mcdf-uploads/5/finish',
    ])
    expect(wrapper.text()).toContain('MCDF Sent')
    expect(wrapper.text()).toContain('It is in Glamours as Tara Summer.')
    expect(await axeFindings(wrapper.element)).toEqual([])

    await wrapper
      .findAll('button')
      .find((b) => b.text().includes('Send Another'))!
      .trigger('click')
    expect(wrapper.find('form').exists()).toBe(true)
  })

  it('shows why an upload stopped', async () => {
    const wrapper = await mountView()
    api.POST.mockResolvedValue(ok({ id: 5, received: 0, bytes: 70, pieceBytes: 30 * 1024 * 1024 }))
    apiUpload.mockRejectedValue(
      new ApiError('OneDrive no longer has this upload. Start it again.', 404),
    )
    await choose(inputs(wrapper)[0]!, mcdf())
    await choose(inputs(wrapper)[1]!, shot())
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(alerts(wrapper)).toContain('Start it again')
    expect(alerts(wrapper)).not.toContain('kept for a day')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('takes nothing while the link is paused', async () => {
    shown = publicMcdfLink({ uploadsOpen: false })
    const wrapper = await mountView()
    expect(wrapper.text()).toContain('This link isn’t taking uploads right now.')
    expect(upload(wrapper).attributes('disabled')).toBeDefined()
  })

  it('waits for the bot check before starting', async () => {
    siteKey = 'site-key'
    const wrapper = await mountView()
    expect(upload(wrapper).attributes('disabled')).toBeDefined()
    await wrapper.findComponent({ name: 'KitTurnstileWidget' }).vm.$emit('update:modelValue', 'tok')
    expect(upload(wrapper).attributes('disabled')).toBeUndefined()
  })
})
