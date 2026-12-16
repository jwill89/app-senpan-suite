import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { PublicForm } from '@/api/client'

// The page reads through the API client; only its calls are faked (unwrap is the real one).
const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) })
const refused = (
  status: number,
  detail: string,
  errors?: { location: string; message: string }[],
) => ({
  error: { title: 'Refused', detail, ...(errors ? { errors } : {}) },
  response: new Response(null, { status }),
})
const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn() }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))

import FormView from '@/views/FormView.vue'
import { axeFindings } from '@/__tests__/axe'
import { publicForm } from '@/__tests__/formFixtures'
import { allByRole, allByText, byRole, byText, hasRole, nameOf } from '@/__tests__/queries'
import { soon } from '../../../../shared/test/web/wait.js'

const TurnstileWidget = {
  name: 'TurnstileWidget',
  template: '<div class="turnstile-stub" />',
  methods: { reset: vi.fn() },
}

// Each test's page leaves the document after it: two pages at once would hold the same ids,
// so a label would name two controls and their names read twice.
enableAutoUnmount(afterEach)

let shown: PublicForm | null = publicForm()
let siteKey = ''

function serve(): void {
  api.GET.mockImplementation((path: string) => {
    switch (path) {
      case '/forms/{id}/public':
        return Promise.resolve(shown ? ok(shown) : refused(404, 'No such form.'))
      case '/config':
        return Promise.resolve(ok({ turnstileSiteKey: siteKey }))
      default:
        return Promise.reject(new Error(`unexpected GET ${path}`))
    }
  })
}

async function mountView(): Promise<VueWrapper> {
  const wrapper = mount(FormView, {
    props: { id: '3' },
    global: { stubs: { TurnstileWidget } },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

const button = (w: VueWrapper, name: string) => byRole(w, 'button', { name })

/** Whether the page offers the form to answer: its Send button. */
const offersForm = (w: VueWrapper) => hasRole(w, 'button', { name: 'Send' })

/** Sends the form the way a visitor does: with its Send button. */
const send = (w: VueWrapper) => button(w, 'Send').trigger('click')

/** The first question: a group of choices named by its question. */
const firstQuestion = (w: VueWrapper) =>
  byRole(w, 'group', { name: /^Have you commissioned us before\?/ })

/** The one line set in bold (strong emphasis) in the Markdown shown: the text inside `**`. */
function bold(w: VueWrapper, text: string): string {
  const found = byText(w, text)
  return found.element.tagName === 'STRONG' ? found.text() : ''
}

describe('FormView', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    shown = publicForm()
    siteKey = ''
    serve()
    Element.prototype.scrollIntoView = vi.fn()
  })

  it('says the form opens from its link when this browser has none', async () => {
    shown = null
    const wrapper = await mountView()
    expect(nameOf(byRole(wrapper, 'heading', { level: 2 }))).toBe('Form')
    expect(wrapper.text()).toContain('This form opens from its link.')
    expect(offersForm(wrapper)).toBe(false)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('shows the form under its title, with its description', async () => {
    const wrapper = await mountView()
    expect(nameOf(byRole(wrapper, 'heading', { level: 2 }))).toBe('Commission Request')
    await soon(() => expect(bold(wrapper, 'what')).toBe('what'))
    expect(wrapper.text()).toContain('Have you commissioned us before?')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('checks the answers before sending, and marks what needs another look', async () => {
    const wrapper = await mountView()
    await send(wrapper)
    await flushPromises()
    expect(api.POST).not.toHaveBeenCalled()
    expect(allByText(wrapper, 'One answer needs another look.')).toHaveLength(1)
    const first = firstQuestion(wrapper)
    // Marked as assistive technology reads it: each of its choices is invalid.
    const choices = allByRole(first, 'radio')
    expect(choices.map((c) => c.attributes('aria-invalid'))).toEqual(['true', 'true'])
    expect(document.activeElement).toBe(choices[0]!.element)
    expect(await axeFindings(wrapper.element)).toEqual([])

    // Answering takes the problem away.
    await byRole(first, 'radio', { name: 'No' }).setValue(true)
    expect(allByText(wrapper, /another look/)).toHaveLength(0)
    wrapper.unmount()
  })

  it('sends only the answers to the questions shown, then confirms', async () => {
    shown = publicForm()
    const wrapper = await mountView()
    await byRole(firstQuestion(wrapper), 'radio', { name: 'Yes' }).setValue(true)
    await byRole(wrapper, 'textbox', { name: 'Who drew it?' }).setValue('Yao Shi')
    await byRole(firstQuestion(wrapper), 'radio', { name: 'No' }).setValue(true)

    api.POST.mockResolvedValueOnce(
      ok({ confirmation: 'Thanks! We’ll be in touch on **Discord**.' }, 201),
    )
    await send(wrapper)
    await flushPromises()
    expect(api.POST).toHaveBeenCalledWith('/forms/{id}/responses', {
      params: { path: { id: 3 } },
      body: { revision: 2, answers: { qbefore1: 'ono00001' }, turnstileToken: undefined },
    })
    expect(nameOf(byRole(wrapper, 'heading', { level: 3 }))).toContain('Response Sent')
    await soon(() => expect(bold(wrapper, 'Discord')).toBe('Discord'))
    expect(await axeFindings(wrapper.element)).toEqual([])

    await button(wrapper, 'Send another response').trigger('click')
    await flushPromises()
    expect(offersForm(wrapper)).toBe(true)
    expect(
      (byRole(firstQuestion(wrapper), 'radio', { name: 'No' }).element as HTMLInputElement).checked,
    ).toBe(false)
    wrapper.unmount()
  })

  it('thanks the visitor plainly when the form has no confirmation of its own', async () => {
    const wrapper = await mountView()
    await byRole(firstQuestion(wrapper), 'radio', { name: 'No' }).setValue(true)
    api.POST.mockResolvedValueOnce(ok({ confirmation: '' }, 201))
    await send(wrapper)
    await flushPromises()
    expect(wrapper.text()).toContain('Thank you, your response was sent.')
  })

  it('shows a problem the server finds beside its question', async () => {
    const wrapper = await mountView()
    await byRole(firstQuestion(wrapper), 'radio', { name: 'No' }).setValue(true)
    api.POST.mockResolvedValueOnce(
      refused(422, 'validation failed', [
        { location: 'body.answers.qbefore1', message: 'Pick one of its options.' },
      ]),
    )
    await send(wrapper)
    await flushPromises()
    // Beside its question, as assistive technology finds it: in the question's description.
    const problem = byText(wrapper, 'Pick one of its options.')
    expect(firstQuestion(wrapper).attributes('aria-describedby')).toContain(
      problem.attributes('id'),
    )
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })

  it('says why a form takes no responses, and offers none of its questions', async () => {
    shown = publicForm({
      refusal: 'full',
      refusalMessage: 'This form has all the responses it can take.',
      definition: undefined,
    })
    const wrapper = await mountView()
    expect(allByText(wrapper, 'This form has all the responses it can take.')).toHaveLength(1)
    expect(offersForm(wrapper)).toBe(false)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('waits for the bot check, sends its token, and resets it', async () => {
    siteKey = 'site-key'
    const wrapper = await mountView()
    const sendButton = button(wrapper, 'Send')
    expect(sendButton.attributes('disabled')).toBeDefined()

    await wrapper.findComponent({ name: 'TurnstileWidget' }).vm.$emit('verified', 'tok')
    expect(sendButton.attributes('disabled')).toBeUndefined()
    await byRole(firstQuestion(wrapper), 'radio', { name: 'No' }).setValue(true)
    api.POST.mockResolvedValueOnce(ok({ confirmation: '' }, 201))
    await send(wrapper)
    await flushPromises()
    expect(api.POST).toHaveBeenCalledWith('/forms/{id}/responses', {
      params: { path: { id: 3 } },
      body: { revision: 2, answers: { qbefore1: 'ono00001' }, turnstileToken: 'tok' },
    })
    expect(TurnstileWidget.methods.reset).toHaveBeenCalled()
  })
})
