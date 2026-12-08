import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

// The panel saves through the API client; only its calls are faked (unwrap is the real one).
const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) })
const api = vi.hoisted(() => ({ GET: vi.fn(), PUT: vi.fn() }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))

import FormSettingsPanel from '@/components/admin/FormSettingsPanel.vue'
import { useFormsStore } from '@/stores/forms'
import { axeFindings } from '@/__tests__/axe'
import { form, formDetail } from '@/__tests__/formFixtures'

const MarkdownEditor = {
  props: ['modelValue'],
  emits: ['update:modelValue'],
  template:
    '<textarea :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
}

async function mountPanel(): Promise<VueWrapper> {
  api.GET.mockResolvedValueOnce(ok(formDetail({ confirmation: 'Thanks!', maxResponses: 50 })))
  await useFormsStore().openForm(3)
  const wrapper = mount(FormSettingsPanel, {
    global: { stubs: { MarkdownEditor } },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

const save = (w: VueWrapper) => w.find('button[type="submit"]')

describe('FormSettingsPanel', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('shows the settings as saved, with nothing to save yet', async () => {
    const wrapper = await mountPanel()
    expect(wrapper.findAll('h4').map((h) => h.text())).toEqual(['Wording', 'Taking Responses'])
    expect((wrapper.find('input[type="text"]').element as HTMLInputElement).value).toBe(
      'Commission Request',
    )
    expect((wrapper.find('input[type="number"]').element as HTMLInputElement).value).toBe('50')
    expect(save(wrapper).attributes('disabled')).toBeDefined()
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })

  it('saves what changed, marking it unsaved until then', async () => {
    const wrapper = await mountPanel()
    await wrapper.find('input[type="number"]').setValue(10)
    expect(wrapper.text()).toContain('Unsaved changes')
    api.PUT.mockResolvedValueOnce(ok(form({ confirmation: 'Thanks!', maxResponses: 10 })))
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(api.PUT).toHaveBeenCalledWith('/forms/{id}', {
      params: { path: { id: 3 } },
      body: expect.objectContaining({ maxResponses: 10, confirmation: 'Thanks!' }),
    })
    expect(wrapper.text()).not.toContain('Unsaved changes')
    wrapper.unmount()
  })

  it('shows each refused setting beside its field', async () => {
    const wrapper = await mountPanel()
    const [opens, closes] = wrapper.findAll('input[type="datetime-local"]')
    await opens!.setValue('2026-12-20T18:00')
    await closes!.setValue('2026-12-10T18:00')
    api.PUT.mockResolvedValueOnce({
      error: {
        title: 'Unprocessable Entity',
        detail: 'validation failed',
        errors: [{ location: 'body.availableTo', message: 'It must close after it opens.' }],
      },
      response: new Response(null, { status: 422 }),
    })
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    const problem = wrapper.find('#form-settings-availableTo-problem')
    expect(problem.text()).toBe('It must close after it opens.')
    expect(closes!.attributes('aria-invalid')).toBe('true')
    expect(closes!.attributes('aria-describedby')).toBe('form-settings-availableTo-problem')
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })

  it('asks for a title before sending', async () => {
    const wrapper = await mountPanel()
    await wrapper.find('input[type="text"]').setValue('  ')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(api.PUT).not.toHaveBeenCalled()
    expect(wrapper.find('#form-settings-title-problem').text()).toBe('Give the form a title.')
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })
})
