import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { Form, FormDetail } from '@/api/client'

// The tab reads through the API client; only its calls are faked (unwrap is the real one).
const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) })
const api = vi.hoisted(() => ({
  GET: vi.fn(),
  POST: vi.fn(),
  PUT: vi.fn(),
  PATCH: vi.fn(),
  DELETE: vi.fn(),
}))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))
// The guard the tab sets on leaving its route, kept to call by hand.
const leaveGuards = vi.hoisted(() => [] as (() => Promise<boolean>)[])
vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  onBeforeRouteLeave: (guard: () => Promise<boolean>) => leaveGuards.push(guard),
}))

import FormsTab from '@/components/admin/FormsTab.vue'
import { useFormsStore } from '@/stores/forms'
import { useUiStore } from '@/stores/ui'
import { axeFindings } from '@/__tests__/axe'
import { form, formDetail, formResponses } from '@/__tests__/formFixtures'

const MarkdownEditor = {
  props: ['modelValue'],
  emits: ['update:modelValue'],
  template:
    '<textarea :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
}

let list: Form[] = []
let detail: FormDetail = formDetail()

function serve(): void {
  api.GET.mockImplementation((path: string) => {
    switch (path) {
      case '/forms':
        return Promise.resolve(ok({ forms: list }))
      case '/forms/{id}':
        return Promise.resolve(ok(detail))
      case '/forms/{id}/responses':
        return Promise.resolve(ok(formResponses()))
      default:
        return Promise.reject(new Error(`unexpected GET ${path}`))
    }
  })
}

async function mountTab(): Promise<VueWrapper> {
  // The admin shell loads the list when the tab opens; the tab only shows it.
  await useFormsStore().loadForms()
  const wrapper = mount(FormsTab, {
    global: { stubs: { MarkdownEditor } },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

const byText = (w: VueWrapper, text: string) => {
  const found = w.findAll('button').find((b) => b.text().includes(text))
  if (!found) {
    throw new Error(`no button "${text}"`)
  }
  return found
}

async function openFirst(wrapper: VueWrapper): Promise<void> {
  await wrapper.find('.media-card').trigger('click')
  await flushPromises()
}

describe('FormsTab', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    leaveGuards.length = 0
    list = [
      form(),
      form({ id: 4, title: 'Draft Survey', status: 'draft', refusal: 'draft', responses: 0 }),
      form({ id: 5, title: 'Spring Orders', status: 'closed', refusal: 'closed', responses: 12 }),
    ]
    detail = formDetail()
    serve()
  })

  it('lists the current forms as cards and the closed ones in a table', async () => {
    const wrapper = await mountTab()
    const cards = wrapper.findAll('.media-card')
    expect(cards.map((c) => c.find('h3').text())).toEqual(['Commission Request', 'Draft Survey'])
    expect(cards[0]!.text()).toContain('Open')
    expect(cards[0]!.text()).toContain('2 responses')
    expect(cards[1]!.text()).toContain('Draft')
    const closed = wrapper.find('table')
    expect(closed.text()).toContain('Spring Orders')
    expect(closed.text()).toContain('12')
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })

  it('makes a form from its title alone, and opens it', async () => {
    const wrapper = await mountTab()
    await byText(wrapper, 'New Form').trigger('click')
    const dialog = wrapper.find('[role="dialog"]')
    expect(dialog.find('button[type="submit"]').attributes('disabled')).toBeDefined()
    expect(await axeFindings(wrapper.element)).toEqual([])

    api.POST.mockResolvedValueOnce(
      ok(formDetail({ id: 9, title: 'Lantern Orders', status: 'draft' }), 201),
    )
    await dialog.find('input').setValue('Lantern Orders')
    await dialog.find('form').trigger('submit')
    await flushPromises()
    expect(api.POST).toHaveBeenCalledWith('/forms', { body: { title: 'Lantern Orders' } })
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    expect(wrapper.find('.sub-page-header').text()).toContain('Lantern Orders')
    expect(wrapper.find('.form-builder').exists()).toBe(true)
    wrapper.unmount()
  })

  it('shows a form’s page: its status, responses and link, then its questions', async () => {
    const wrapper = await mountTab()
    await openFirst(wrapper)
    const header = wrapper.find('.sub-page-header')
    expect(header.text()).toContain('Commission Request')
    expect(header.text()).toContain('Open')
    expect(wrapper.find('ul.stack').text()).toContain('2 responses')
    expect((wrapper.find('#form-link').element as HTMLInputElement).value).toBe(
      'https://apps.senpan.cafe/f/abc',
    )
    expect(byText(wrapper, 'New Link').exists()).toBe(true)
    expect(wrapper.find('.toggle-btn.is-active').text()).toBe('Questions')
    expect(wrapper.find('.form-builder').exists()).toBe(true)
    expect(await axeFindings(wrapper.element)).toEqual([])

    const copy = vi.spyOn(useUiStore(), 'copyToClipboard').mockImplementation(() => undefined)
    await byText(wrapper, 'Copy Link').trigger('click')
    expect(copy).toHaveBeenCalledWith('https://apps.senpan.cafe/f/abc', 'Link copied')
    wrapper.unmount()
  })

  it('offers to make a link for a form without one', async () => {
    detail = formDetail({ hasLink: false, link: null })
    const wrapper = await mountTab()
    await openFirst(wrapper)
    expect(wrapper.find('#form-link').exists()).toBe(false)
    expect(wrapper.text()).toContain('No link yet.')
    expect(byText(wrapper, 'Make Link').exists()).toBe(true)
    expect(wrapper.findAll('button').some((b) => b.text().includes('Remove Link'))).toBe(false)
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })

  it('closes an open form, and reopens a closed one', async () => {
    const wrapper = await mountTab()
    await openFirst(wrapper)
    api.PATCH.mockResolvedValueOnce(ok(form({ status: 'closed', refusal: 'closed' })))
    await byText(wrapper, 'Close').trigger('click')
    await flushPromises()
    expect(api.PATCH).toHaveBeenCalledWith('/forms/{id}', {
      params: { path: { id: 3 } },
      body: { status: 'closed' },
    })
    expect(wrapper.find('.sub-page-header').text()).toContain('Closed')
    expect(byText(wrapper, 'Reopen').exists()).toBe(true)
    wrapper.unmount()
  })

  it('switches to its responses and its settings', async () => {
    const wrapper = await mountTab()
    await openFirst(wrapper)
    await byText(wrapper, 'Responses (2)').trigger('click')
    await flushPromises()
    expect(api.GET).toHaveBeenCalledWith('/forms/{id}/responses', { params: { path: { id: 3 } } })
    expect(wrapper.find('.form-responses table').text()).toContain('Yao Shi')
    expect(await axeFindings(wrapper.element)).toEqual([])

    await byText(wrapper, 'Settings').trigger('click')
    expect(wrapper.find('form.form-settings').exists()).toBe(true)
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })

  it('marks unsaved changes and asks before leaving them', async () => {
    const wrapper = await mountTab()
    await openFirst(wrapper)
    const forms = useFormsStore()
    forms.draft!.sections[0]!.title = 'Changed'
    await flushPromises()
    expect(wrapper.find('.sub-page-header').text()).toContain('Unsaved changes')
    expect(wrapper.find('.toggle-btn.is-active').text()).toBe('Questions * (unsaved changes)')

    const confirm = vi.spyOn(useUiStore(), 'confirm').mockResolvedValue(false)
    await byText(wrapper, 'Back').trigger('click')
    await flushPromises()
    expect(confirm).toHaveBeenCalledOnce()
    expect(forms.selected?.id).toBe(3)
    expect(await leaveGuards[0]!()).toBe(false)

    confirm.mockResolvedValue(true)
    expect(await leaveGuards[0]!()).toBe(true)
    await byText(wrapper, 'Back').trigger('click')
    await flushPromises()
    expect(forms.selected).toBeNull()
    expect(wrapper.find('.media-card').exists()).toBe(true)
    wrapper.unmount()
  })

  it('leaves a form with nothing unsaved without asking', async () => {
    const wrapper = await mountTab()
    await openFirst(wrapper)
    const confirm = vi.spyOn(useUiStore(), 'confirm')
    expect(await leaveGuards[0]!()).toBe(true)
    await byText(wrapper, 'Back').trigger('click')
    await flushPromises()
    expect(confirm).not.toHaveBeenCalled()
    expect(useFormsStore().selected).toBeNull()
    wrapper.unmount()
  })

  it('copies a closed form into a new draft and opens it', async () => {
    const wrapper = await mountTab()
    api.POST.mockResolvedValueOnce(
      ok(
        formDetail({
          id: 6,
          title: 'Spring Orders (Copy)',
          status: 'draft',
          hasLink: false,
          link: null,
        }),
        201,
      ),
    )
    await wrapper.find('button[aria-label="Copy Spring Orders to a new form"]').trigger('click')
    await flushPromises()
    expect(api.POST).toHaveBeenCalledWith('/forms/{id}/duplicate', { params: { path: { id: 5 } } })
    expect(wrapper.find('.sub-page-header').text()).toContain('Spring Orders (Copy)')
    wrapper.unmount()
  })
})
