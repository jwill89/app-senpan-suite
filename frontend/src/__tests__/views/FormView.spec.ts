import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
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
import { soon } from '../../../../shared/test/web/wait.js'

const TurnstileWidget = {
  name: 'TurnstileWidget',
  template: '<div class="turnstile-stub" />',
  methods: { reset: vi.fn() },
}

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
    expect(wrapper.find('h2').text()).toBe('Form')
    expect(wrapper.text()).toContain('This form opens from its link.')
    expect(wrapper.find('form').exists()).toBe(false)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('shows the form under its title, with its description', async () => {
    const wrapper = await mountView()
    expect(wrapper.find('h2').text()).toBe('Commission Request')
    await soon(() => expect(wrapper.find('.form-page strong').text()).toBe('what'))
    expect(wrapper.text()).toContain('Have you commissioned us before?')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('checks the answers before sending, and marks what needs another look', async () => {
    const wrapper = await mountView()
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(api.POST).not.toHaveBeenCalled()
    expect(wrapper.find('.form-alert-danger').text()).toBe('One answer needs another look.')
    const first = wrapper.find('[data-question="qbefore1"]')
    expect(first.classes()).toContain('is-invalid')
    expect(document.activeElement).toBe(first.find('input').element)
    expect(await axeFindings(wrapper.element)).toEqual([])

    // Answering takes the problem away.
    await first.find('input[value="ono00001"]').setValue(true)
    expect(wrapper.find('.form-alert-danger').exists()).toBe(false)
    wrapper.unmount()
  })

  it('sends only the answers to the questions shown, then confirms', async () => {
    shown = publicForm()
    const wrapper = await mountView()
    await wrapper.find('input[value="oyes0001"]').setValue(true)
    await wrapper.find('[data-question="qartist1"] input').setValue('Yao Shi')
    await wrapper.find('input[value="ono00001"]').setValue(true)

    api.POST.mockResolvedValueOnce(
      ok({ confirmation: 'Thanks! We’ll be in touch on **Discord**.' }, 201),
    )
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(api.POST).toHaveBeenCalledWith('/forms/{id}/responses', {
      params: { path: { id: 3 } },
      body: { revision: 2, answers: { qbefore1: 'ono00001' }, turnstileToken: undefined },
    })
    expect(wrapper.find('h3').text()).toContain('Response Sent')
    await soon(() => expect(wrapper.find('.form-page strong').text()).toBe('Discord'))
    expect(await axeFindings(wrapper.element)).toEqual([])

    await wrapper.find('.form-page button').trigger('click')
    await flushPromises()
    expect(wrapper.find('form').exists()).toBe(true)
    expect((wrapper.find('input[value="ono00001"]').element as HTMLInputElement).checked).toBe(
      false,
    )
    wrapper.unmount()
  })

  it('thanks the visitor plainly when the form has no confirmation of its own', async () => {
    const wrapper = await mountView()
    await wrapper.find('input[value="ono00001"]').setValue(true)
    api.POST.mockResolvedValueOnce(ok({ confirmation: '' }, 201))
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(wrapper.text()).toContain('Thank you, your response was sent.')
  })

  it('shows a problem the server finds beside its question', async () => {
    const wrapper = await mountView()
    await wrapper.find('input[value="ono00001"]').setValue(true)
    api.POST.mockResolvedValueOnce(
      refused(422, 'validation failed', [
        { location: 'body.answers.qbefore1', message: 'Pick one of its options.' },
      ]),
    )
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(wrapper.find('[data-question="qbefore1"] .form-question-problem').text()).toBe(
      'Pick one of its options.',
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
    expect(wrapper.find('.form-alert-warning').text()).toBe(
      'This form has all the responses it can take.',
    )
    expect(wrapper.find('form').exists()).toBe(false)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('waits for the bot check, sends its token, and resets it', async () => {
    siteKey = 'site-key'
    const wrapper = await mountView()
    const send = wrapper.find('button[type="submit"]')
    expect(send.attributes('disabled')).toBeDefined()

    await wrapper.findComponent({ name: 'TurnstileWidget' }).vm.$emit('verified', 'tok')
    expect(send.attributes('disabled')).toBeUndefined()
    await wrapper.find('input[value="ono00001"]').setValue(true)
    api.POST.mockResolvedValueOnce(ok({ confirmation: '' }, 201))
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(api.POST).toHaveBeenCalledWith('/forms/{id}/responses', {
      params: { path: { id: 3 } },
      body: { revision: 2, answers: { qbefore1: 'ono00001' }, turnstileToken: 'tok' },
    })
    expect(TurnstileWidget.methods.reset).toHaveBeenCalled()
  })
})
