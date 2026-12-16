import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'

vi.mock('vue-router', () => ({
  useRoute: () => ({ query: {} }),
  useRouter: () => ({ push: vi.fn() }),
}))
const config = vi.fn()
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api: { GET: async () => ({ data: await config(), response: new Response(null) }) },
}))

import AdminLoginView from '@/views/AdminLoginView.vue'
import { useAuthStore } from '@/stores/auth'
import { axeFindings } from '@/__tests__/axe'
import { byRole, hasRole } from '@/__tests__/queries'

// Stub the real Turnstile widget so its script-loading onMounted never runs.
const stubs = {
  TurnstileWidget: { name: 'TurnstileWidget', template: '<div />' },
  LoadingSpinner: true,
  FormField: { template: '<div class="ff"><slot /></div>' },
}

/** The form's submit button, by the name it reads. */
function loginButton(wrapper: VueWrapper) {
  return byRole(wrapper, 'button', { name: 'Login' })
}

/** Whether the bot check is drawn: the widget itself, since Cloudflare's frame has no role here. */
function hasChallenge(wrapper: VueWrapper): boolean {
  return wrapper.findComponent({ name: 'TurnstileWidget' }).exists()
}

describe('AdminLoginView Turnstile', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    config.mockReset()
  })

  it('renders the challenge and disables login until verified when a site key is set', async () => {
    config.mockResolvedValue({ turnstileSiteKey: 'site-123' })
    const wrapper = mount(AdminLoginView, { global: { stubs } })
    await flushPromises()

    expect(hasChallenge(wrapper)).toBe(true)
    // Login stays disabled until a token arrives.
    expect(loginButton(wrapper).attributes('disabled')).toBeDefined()

    // Simulate a completed challenge -> login enables.
    await wrapper.findComponent({ name: 'TurnstileWidget' }).vm.$emit('verified', 'tok')
    expect(loginButton(wrapper).attributes('disabled')).toBeUndefined()
  })

  it('shows no challenge and leaves login enabled when Turnstile is disabled', async () => {
    config.mockResolvedValue({ turnstileSiteKey: '' })
    const wrapper = mount(AdminLoginView, { global: { stubs } })
    await flushPromises()

    expect(hasChallenge(wrapper)).toBe(false)
    expect(loginButton(wrapper).attributes('disabled')).toBeUndefined()
  })

  it('has nothing axe flags, with the Discord sign-in and an error shown', async () => {
    config.mockResolvedValue({ turnstileSiteKey: 'site-123', discordSignIn: true })
    // The real FormField, whose label names each field.
    const wrapper = mount(AdminLoginView, {
      global: { stubs: { TurnstileWidget: stubs.TurnstileWidget, LoadingSpinner: true } },
    })
    await flushPromises()
    useAuthStore().authError = 'Invalid username or password.'
    await flushPromises()

    expect(hasRole(wrapper, 'alert')).toBe(true)
    expect(byRole(wrapper, 'alert').text()).toBe('Invalid username or password.')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })
})
