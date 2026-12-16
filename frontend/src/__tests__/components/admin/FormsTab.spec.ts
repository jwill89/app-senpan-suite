import { describe, it, expect, beforeEach, vi } from 'vitest'
import { DOMWrapper, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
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
import { allByRole, byRole, byText, closestRole, hasRole, nameOf } from '@/__tests__/queries'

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

type Scope = VueWrapper | DOMWrapper<Element>

/** The page the tab is in: the component kit draws a dialog outside it, in a portal. */
const page = () => new DOMWrapper(document.body)

const button = (w: Scope, name: string) => byRole(w, 'button', { name })

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * The current forms' cards, in order: each opens its form (a button today, a link card in the
 * component kit) and is titled by a heading.
 */
const cards = (w: Scope) => allByRole(w, ['button', 'link']).filter((c) => hasRole(c, 'heading'))
const titleOf = (card: DOMWrapper<Element>) => nameOf(byRole(card, 'heading'))

function card(w: Scope, title: string): DOMWrapper<Element> {
  const found = cards(w).find((c) => titleOf(c) === title)
  if (!found) {
    throw new Error(`no card for ${title}; the cards are ${cards(w).map(titleOf).join(', ')}`)
  }
  return found
}

async function openFirst(wrapper: VueWrapper): Promise<void> {
  await card(wrapper, 'Commission Request').trigger('click')
  await flushPromises()
}

/** A form's page heading: its title, then its status and whether anything is unsaved. */
const pageHeading = (w: Scope, title: string) =>
  byRole(w, 'heading', { name: new RegExp(`^${escaped(title)}(\\s|$)`) })

/**
 * The switch between a form's views ("Show"): pressed buttons today, which the component kit
 * may draw as a segmented control's radios or as tabs.
 */
const VIEW = ['button', 'radio', 'tab'] as const
const views = (w: Scope) => byRole(w, ['group', 'radiogroup', 'tablist'], { name: 'Show' })
const view = (w: Scope, name: string) => byRole(views(w), VIEW, { name })

/** The view shown: the one its switch says is pressed, checked or selected. */
function currentView(w: Scope): DOMWrapper<Element> {
  const on = allByRole(views(w), VIEW).filter((v) =>
    ['aria-pressed', 'aria-checked', 'aria-selected'].some((a) => v.attributes(a) === 'true'),
  )
  if (on.length !== 1) {
    throw new Error(`${String(on.length)} views are shown as current`)
  }
  return on[0]!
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

  it('lists the current forms as cards and the closed ones in a table', async () => {
    const wrapper = await mountTab()
    const current = cards(wrapper)
    expect(current.map(titleOf)).toEqual(['Commission Request', 'Draft Survey'])
    expect(current[0]!.text()).toContain('Open')
    expect(current[0]!.text()).toContain('2 responses')
    expect(current[1]!.text()).toContain('Draft')
    const closed = byRole(wrapper, ['table', 'grid'])
    expect(closed.text()).toContain('Spring Orders')
    expect(closed.text()).toContain('12')
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })

  it('makes a form from its title alone, and opens it', async () => {
    const wrapper = await mountTab()
    await button(wrapper, 'New Form').trigger('click')
    const dialog = byRole(page(), 'dialog', { name: 'New form' })
    expect(button(dialog, 'Make Form').attributes('disabled')).toBeDefined()
    expect(await axeFindings(wrapper.element)).toEqual([])

    api.POST.mockResolvedValueOnce(
      ok(formDetail({ id: 9, title: 'Lantern Orders', status: 'draft' }), 201),
    )
    await byRole(dialog, 'textbox', { name: 'Title' }).setValue('Lantern Orders')
    await button(dialog, 'Make Form').trigger('click')
    await flushPromises()
    expect(api.POST).toHaveBeenCalledWith('/forms', { body: { title: 'Lantern Orders' } })
    expect(hasRole(page(), 'dialog')).toBe(false)
    expect(nameOf(pageHeading(wrapper, 'Lantern Orders'))).toContain('Lantern Orders')
    expect(showsBuilder(wrapper)).toBe(true)
    wrapper.unmount()
  })

  it('shows a form’s page: its status, responses and link, then its questions', async () => {
    const wrapper = await mountTab()
    await openFirst(wrapper)
    const header = nameOf(pageHeading(wrapper, 'Commission Request'))
    expect(header).toContain('Commission Request')
    expect(header).toContain('Open')
    // A line of the form's facts: a list item today, a description list's definition in the kit.
    expect(
      closestRole(wrapper, byText(wrapper, /\b2 responses\b/), ['listitem', 'definition']).text(),
    ).toContain('2 responses')
    expect((byRole(wrapper, 'textbox', { name: 'Link' }).element as HTMLInputElement).value).toBe(
      'https://apps.senpan.cafe/f/abc',
    )
    expect(button(wrapper, 'New Link').exists()).toBe(true)
    expect(currentView(wrapper).text()).toBe('Questions')
    expect(showsBuilder(wrapper)).toBe(true)
    expect(await axeFindings(wrapper.element)).toEqual([])

    const copy = vi.spyOn(useUiStore(), 'copyToClipboard').mockImplementation(() => undefined)
    await button(wrapper, 'Copy Link').trigger('click')
    expect(copy).toHaveBeenCalledWith('https://apps.senpan.cafe/f/abc', 'Link copied')
    wrapper.unmount()
  })

  it('offers to make a link for a form without one', async () => {
    detail = formDetail({ hasLink: false, link: null })
    const wrapper = await mountTab()
    await openFirst(wrapper)
    expect(hasRole(wrapper, 'textbox', { name: 'Link' })).toBe(false)
    expect(wrapper.text()).toContain('No link yet.')
    expect(button(wrapper, 'Make Link').exists()).toBe(true)
    expect(hasRole(wrapper, 'button', { name: /Remove Link/ })).toBe(false)
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })

  it('closes an open form, and reopens a closed one', async () => {
    const wrapper = await mountTab()
    await openFirst(wrapper)
    api.PATCH.mockResolvedValueOnce(ok(form({ status: 'closed', refusal: 'closed' })))
    await button(wrapper, 'Close').trigger('click')
    await flushPromises()
    expect(api.PATCH).toHaveBeenCalledWith('/forms/{id}', {
      params: { path: { id: 3 } },
      body: { status: 'closed' },
    })
    expect(nameOf(pageHeading(wrapper, 'Commission Request'))).toContain('Closed')
    expect(button(wrapper, 'Reopen').exists()).toBe(true)
    wrapper.unmount()
  })

  it('switches to its responses and its settings', async () => {
    const wrapper = await mountTab()
    await openFirst(wrapper)
    await view(wrapper, 'Responses (2)').trigger('click')
    await flushPromises()
    expect(api.GET).toHaveBeenCalledWith('/forms/{id}/responses', { params: { path: { id: 3 } } })
    expect(byRole(wrapper, ['table', 'grid']).text()).toContain('Yao Shi')
    expect(await axeFindings(wrapper.element)).toEqual([])

    await view(wrapper, 'Settings').trigger('click')
    expect(hasRole(wrapper, 'button', { name: 'Save Settings' })).toBe(true)
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })

  it('marks unsaved changes and asks before leaving them', async () => {
    const wrapper = await mountTab()
    await openFirst(wrapper)
    const forms = useFormsStore()
    forms.draft!.sections[0]!.title = 'Changed'
    await flushPromises()
    expect(nameOf(pageHeading(wrapper, 'Commission Request'))).toContain('Unsaved changes')
    expect(currentView(wrapper).text()).toBe('Questions * (unsaved changes)')

    const confirm = vi.spyOn(useUiStore(), 'confirm').mockResolvedValue(false)
    await button(wrapper, 'Back').trigger('click')
    await flushPromises()
    expect(confirm).toHaveBeenCalledOnce()
    expect(forms.selected?.id).toBe(3)
    expect(await leaveGuards[0]!()).toBe(false)

    confirm.mockResolvedValue(true)
    expect(await leaveGuards[0]!()).toBe(true)
    await button(wrapper, 'Back').trigger('click')
    await flushPromises()
    expect(forms.selected).toBeNull()
    expect(cards(wrapper).map(titleOf)).toContain('Commission Request')
    wrapper.unmount()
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
    await button(wrapper, 'Copy Spring Orders to a new form').trigger('click')
    await flushPromises()
    expect(api.POST).toHaveBeenCalledWith('/forms/{id}/duplicate', { params: { path: { id: 5 } } })
    expect(nameOf(pageHeading(wrapper, 'Spring Orders (Copy)'))).toContain('Spring Orders (Copy)')
    wrapper.unmount()
  })
})
