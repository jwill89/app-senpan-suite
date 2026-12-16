import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'

vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
const config = vi.fn()
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api: { GET: async () => ({ data: await config(), response: new Response(null) }) },
}))

import RegisterView from '@/views/RegisterView.vue'
import { axeFindings } from '@/__tests__/axe'
import { byRole, byText } from '@/__tests__/queries'

// Stub the real Turnstile widget so its script-loading onMounted never runs.
const stubs = {
  TurnstileWidget: { name: 'TurnstileWidget', template: '<div />' },
  LoadingSpinner: true,
  FormField: { template: '<div class="ff"><slot /></div>' },
}

/** The form's submit button, by the name it reads. */
function createButton(wrapper: VueWrapper) {
  return byRole(wrapper, 'button', { name: 'Create Account' })
}

/** Whether the bot check is drawn: the widget itself, since Cloudflare's frame has no role here. */
function hasChallenge(wrapper: VueWrapper): boolean {
  return wrapper.findComponent({ name: 'TurnstileWidget' }).exists()
}

describe('RegisterView Turnstile', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    config.mockReset()
  })

  it('renders the challenge and disables submit until verified when a site key is set', async () => {
    config.mockResolvedValue({ turnstileSiteKey: 'site-123' })
    const wrapper = mount(RegisterView, { global: { stubs } })
    await flushPromises()

    expect(hasChallenge(wrapper)).toBe(true)
    expect(createButton(wrapper).attributes('disabled')).toBeDefined()

    await wrapper.findComponent({ name: 'TurnstileWidget' }).vm.$emit('verified', 'tok')
    expect(createButton(wrapper).attributes('disabled')).toBeUndefined()
  })

  it('shows no challenge and leaves submit enabled when Turnstile is disabled', async () => {
    config.mockResolvedValue({ turnstileSiteKey: '' })
    const wrapper = mount(RegisterView, { global: { stubs } })
    await flushPromises()

    expect(hasChallenge(wrapper)).toBe(false)
    expect(createButton(wrapper).attributes('disabled')).toBeUndefined()
  })

  it('has nothing axe flags, before and after a refused submit', async () => {
    config.mockResolvedValue({ turnstileSiteKey: '' })
    // The real FormField, whose label names each field.
    const wrapper = mount(RegisterView, {
      global: { stubs: { TurnstileWidget: stubs.TurnstileWidget, LoadingSpinner: true } },
    })
    await flushPromises()
    expect(await axeFindings(wrapper.element)).toEqual([])

    await wrapper.find('form').trigger('submit')
    // The refusal is a line of text (no alert role: RegisterView.vue doesn't announce it).
    expect(byText(wrapper, 'Username is required.').exists()).toBe(true)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })
})
