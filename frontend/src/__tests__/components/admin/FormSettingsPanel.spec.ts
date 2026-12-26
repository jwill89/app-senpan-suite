import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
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
import { typeNumber } from '@/__tests__/kitControls'
import { allByRole, byRole } from '@/__tests__/queries'

enableAutoUnmount(afterEach)

const MarkdownEditor = {
  props: ['modelValue'],
  emits: ['update:modelValue'],
  template:
    '<textarea aria-label="Markdown" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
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

const title = (w: VueWrapper) => byRole(w, 'textbox', { name: 'Title (required)' })
const most = (w: VueWrapper) => byRole(w, 'spinbutton', { name: 'Most Responses' })

async function save(w: VueWrapper): Promise<void> {
  await byRole(w, 'button', { name: 'Save Settings' }).trigger('click')
  await flushPromises()
}

describe('FormSettingsPanel', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('shows the settings as saved, with nothing to save yet', async () => {
    const wrapper = await mountPanel()
    expect(allByRole(wrapper, 'heading').map((h) => h.text())).toEqual([
      'Basics',
      'Taking Responses',
    ])
    expect((title(wrapper).element as HTMLInputElement).value).toBe('Commission Request')
    expect((most(wrapper).element as HTMLInputElement).value).toBe('50')
    expect(wrapper.text()).toContain('No changes yet.')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('saves what changed, marking it unsaved until then', async () => {
    const wrapper = await mountPanel()
    await typeNumber(most(wrapper), '10')
    expect(wrapper.text()).toContain('You have unsaved changes.')
    api.PUT.mockResolvedValueOnce(ok(form({ confirmation: 'Thanks!', maxResponses: 10 })))
    await save(wrapper)
    expect(api.PUT).toHaveBeenCalledWith('/forms/{id}', {
      params: { path: { id: 3 } },
      body: expect.objectContaining({ maxResponses: 10, confirmation: 'Thanks!' }),
    })
    expect(wrapper.text()).not.toContain('You have unsaved changes.')
  })

  it('puts the settings back on Discard', async () => {
    const wrapper = await mountPanel()
    await title(wrapper).setValue('Other')
    await byRole(wrapper, 'button', { name: 'Discard' }).trigger('click')
    expect((title(wrapper).element as HTMLInputElement).value).toBe('Commission Request')
    expect(api.PUT).not.toHaveBeenCalled()
  })

  it('shows each refused setting beside its field', async () => {
    const wrapper = await mountPanel()
    const settings = useFormsStore().settingsForm!
    settings.availableFrom = '2026-12-20T18:00:00Z'
    settings.availableTo = '2026-12-10T18:00:00Z'
    await flushPromises()
    api.PUT.mockResolvedValueOnce({
      error: {
        title: 'Unprocessable Entity',
        detail: 'validation failed',
        errors: [{ location: 'body.availableTo', message: 'It must close after it opens.' }],
      },
      response: new Response(null, { status: 422 }),
    })
    await save(wrapper)
    expect(wrapper.text()).toContain('It must close after it opens.')
    const closes = byRole(wrapper, 'group', { name: 'Closes' })
    expect(closes.find('[aria-invalid="true"]').exists()).toBe(true)
    expect(closes.element.contains(document.activeElement)).toBe(true)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('asks for a title before sending, and goes to it', async () => {
    const wrapper = await mountPanel()
    await title(wrapper).setValue('  ')
    await save(wrapper)
    expect(api.PUT).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Give the form a title.')
    expect(document.activeElement).toBe(title(wrapper).element)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })
})
