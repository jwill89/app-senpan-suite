import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest'
import {
  DOMWrapper,
  enableAutoUnmount,
  flushPromises,
  mount,
  type VueWrapper,
} from '@vue/test-utils'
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
import { allByRole, byRole, hasRole, nameOf } from '@/__tests__/queries'

const MarkdownEditor = {
  props: ['modelValue'],
  emits: ['update:modelValue'],
  template:
    '<textarea aria-label="Markdown" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
}

enableAutoUnmount(afterEach)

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

type Scope = VueWrapper | DOMWrapper<Element>

/** The page the tab is in: the component kit draws a dialog outside it, in a portal. */
const page = () => new DOMWrapper(document.body)

const button = (w: Scope, name: string) => byRole(w, 'button', { name })

const press = async (w: Scope, name: string) => {
  await button(w, name).trigger('click')
  await flushPromises()
}

const openFirst = (wrapper: VueWrapper) => press(wrapper, 'Commission Request')

/** The list's row of a form, under its title. */
const row = (w: Scope, title: string) => byRole(w, 'row', { name: new RegExp(title) })

const heading = (w: Scope, title: string) => hasRole(w, 'heading', { name: title })

const tab = (w: Scope, name: RegExp) => byRole(w, 'tab', { name })
const openTab = async (w: Scope, name: RegExp) => {
  // Reka's tabs open on the press itself, not the click after it.
  await tab(w, name).trigger('mousedown', { button: 0 })
  await flushPromises()
}

/** The view shown: the tab its row says is selected. */
const currentTab = (w: Scope) => {
  const chosen = allByRole(w, 'tab').filter((t) => t.attributes('aria-selected') === 'true')
  expect(chosen).toHaveLength(1)
  return chosen[0]!
}

/** Whether the questions' builder shows: its Save Questions. */
const showsBuilder = (w: Scope) => hasRole(w, 'button', { name: 'Save Questions' })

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

  it('lists the current forms, drafts among them, then the closed ones', async () => {
    const wrapper = await mountTab()
    const current = byRole(wrapper, 'table', { name: 'Current forms' })
    expect(allByRole(current, 'rowheader').map(nameOf)).toEqual([
      'Commission Request',
      'Draft Survey',
    ])
    expect(row(current, 'Commission Request').text()).toContain('Open')
    expect(row(current, 'Draft Survey').text()).toContain('Draft')
    const closed = byRole(wrapper, 'table', { name: 'Closed forms' })
    expect(row(closed, 'Spring Orders').text()).toContain('12')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('opens a draft, closes and copies a link from the list', async () => {
    const wrapper = await mountTab()
    api.PATCH.mockResolvedValueOnce(
      ok(formDetail({ id: 4, title: 'Draft Survey', status: 'open', refusal: '' })),
    )
    await press(wrapper, 'Open Draft Survey')
    expect(api.PATCH).toHaveBeenLastCalledWith('/forms/{id}', {
      params: { path: { id: 4 } },
      body: { status: 'open' },
    })
    // Open now, it can be closed; a draft had Open in that place.
    expect(hasRole(wrapper, 'button', { name: 'Close Draft Survey' })).toBe(true)
    expect(hasRole(wrapper, 'button', { name: 'Open Draft Survey' })).toBe(false)

    const ui = useUiStore()
    vi.spyOn(ui, 'confirm').mockResolvedValue(true)
    api.PATCH.mockResolvedValueOnce(ok(formDetail({ status: 'closed', refusal: 'closed' })))
    await press(wrapper, 'Close Commission Request')
    expect(hasRole(wrapper, 'button', { name: 'Reopen Commission Request' })).toBe(true)

    const copy = vi.spyOn(ui, 'copyToClipboard').mockImplementation(() => undefined)
    await press(wrapper, 'Copy Link Commission Request')
    expect(copy).toHaveBeenCalledWith('https://apps.senpan.cafe/f/abc', 'Link copied')
    expect(useFormsStore().selected).toBeNull()
  })

  it('makes a form from its title alone, and opens it', async () => {
    const wrapper = await mountTab()
    await press(wrapper, 'New Form')
    const dialog = byRole(page(), 'dialog', { name: 'New Form' })
    await press(dialog, 'Make Form')
    expect(api.POST).not.toHaveBeenCalled()
    expect(dialog.text()).toContain('Give the form a title.')
    expect(await axeFindings(document.body)).toEqual([])

    api.POST.mockResolvedValueOnce(
      ok(formDetail({ id: 9, title: 'Lantern Orders', status: 'draft' }), 201),
    )
    await byRole(dialog, 'textbox', { name: 'Title (required)' }).setValue('Lantern Orders')
    await press(dialog, 'Make Form')
    expect(api.POST).toHaveBeenCalledWith('/forms', { body: { title: 'Lantern Orders' } })
    expect(hasRole(page(), 'dialog')).toBe(false)
    expect(heading(wrapper, 'Lantern Orders')).toBe(true)
    expect(showsBuilder(wrapper)).toBe(true)
  })

  it('shows a form’s page: its status, responses and link, then its questions', async () => {
    const wrapper = await mountTab()
    await openFirst(wrapper)
    expect(heading(wrapper, 'Commission Request')).toBe(true)
    expect(allByRole(wrapper, 'definition').map((d) => d.text())).toContain('2 responses')
    expect((byRole(wrapper, 'textbox', { name: 'Link' }).element as HTMLInputElement).value).toBe(
      'https://apps.senpan.cafe/f/abc',
    )
    expect(button(wrapper, 'New Link').exists()).toBe(true)
    expect(nameOf(currentTab(wrapper))).toBe('Questions')
    expect(showsBuilder(wrapper)).toBe(true)
    // The page is where a form is edited, so it offers no Edit.
    expect(hasRole(wrapper, 'button', { name: 'Edit' })).toBe(false)
    expect(await axeFindings(wrapper.element)).toEqual([])

    const copy = vi.spyOn(useUiStore(), 'copyToClipboard').mockImplementation(() => undefined)
    await press(wrapper, 'Copy Link')
    expect(copy).toHaveBeenCalledWith('https://apps.senpan.cafe/f/abc', 'Link copied')
  })

  it('offers to make a link for a form without one', async () => {
    detail = formDetail({ hasLink: false, link: null })
    const wrapper = await mountTab()
    await openFirst(wrapper)
    expect(hasRole(wrapper, 'textbox', { name: 'Link' })).toBe(false)
    expect(wrapper.text()).toContain('None yet.')
    expect(button(wrapper, 'Make Link').exists()).toBe(true)
    expect(hasRole(wrapper, 'button', { name: /Remove Link/ })).toBe(false)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('closes an open form, and offers to reopen it', async () => {
    const wrapper = await mountTab()
    await openFirst(wrapper)
    vi.spyOn(useUiStore(), 'confirm').mockResolvedValue(true)
    api.PATCH.mockResolvedValueOnce(ok(form({ status: 'closed', refusal: 'closed' })))
    await press(wrapper, 'Close')
    expect(api.PATCH).toHaveBeenCalledWith('/forms/{id}', {
      params: { path: { id: 3 } },
      body: { status: 'closed' },
    })
    expect(button(wrapper, 'Reopen').exists()).toBe(true)
  })

  it('switches to its responses and its settings', async () => {
    const wrapper = await mountTab()
    await openFirst(wrapper)
    await openTab(wrapper, /^Responses/)
    expect(api.GET).toHaveBeenCalledWith('/forms/{id}/responses', { params: { path: { id: 3 } } })
    expect(byRole(wrapper, 'table', { name: 'Responses' }).text()).toContain('Yao Shi')
    expect(await axeFindings(wrapper.element)).toEqual([])

    await openTab(wrapper, /^Settings/)
    expect(hasRole(wrapper, 'button', { name: 'Save Settings' })).toBe(true)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('marks unsaved changes and asks before leaving them', async () => {
    const wrapper = await mountTab()
    await openFirst(wrapper)
    const forms = useFormsStore()
    forms.draft!.sections[0]!.title = 'Changed'
    await flushPromises()
    expect(wrapper.text()).toContain('Unsaved changes')
    expect(nameOf(currentTab(wrapper))).toBe('Questions (unsaved)')

    const confirm = vi.spyOn(useUiStore(), 'confirm').mockResolvedValue(false)
    await press(wrapper, 'Back')
    expect(confirm).toHaveBeenCalledOnce()
    expect(forms.selected?.id).toBe(3)
    expect(await leaveGuards[0]!()).toBe(false)

    confirm.mockResolvedValue(true)
    expect(await leaveGuards[0]!()).toBe(true)
    await press(wrapper, 'Back')
    expect(forms.selected).toBeNull()
    expect(button(wrapper, 'Commission Request').exists()).toBe(true)
  })

  it('leaves a form with nothing unsaved without asking', async () => {
    const wrapper = await mountTab()
    await openFirst(wrapper)
    const confirm = vi.spyOn(useUiStore(), 'confirm')
    expect(await leaveGuards[0]!()).toBe(true)
    await button(wrapper, 'Back').trigger('click')
    await flushPromises()
    expect(confirm).not.toHaveBeenCalled()
    expect(useFormsStore().selected).toBeNull()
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
    await press(wrapper, 'Duplicate Spring Orders')
    expect(api.POST).toHaveBeenCalledWith('/forms/{id}/duplicate', { params: { path: { id: 5 } } })
    expect(heading(wrapper, 'Spring Orders (Copy)')).toBe(true)
  })
})
