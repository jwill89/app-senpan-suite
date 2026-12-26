import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

const api = vi.hoisted(() => ({ GET: vi.fn(), PUT: vi.fn() }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))

import SettingsTab from '@/components/admin/SettingsTab.vue'
import { useAppStore } from '@/stores/app'
import { byRole } from '@/__tests__/queries'

enableAutoUnmount(afterEach)

describe('SettingsTab', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    api.GET.mockResolvedValue({
      data: { fonts: [] },
      response: new Response(null, { status: 200 }),
    })
  })

  it.each([
    ['Hide Bingo', 'hideBingo'],
    ['Hide Custom Cards', 'hideCustomCards'],
    ['Disable Bingo Hints', 'disableBingoHints'],
  ] as const)('says whether %s is on in words, and turns it on', async (label, setting) => {
    const app = useAppStore()
    const wrapper = mount(SettingsTab, {
      global: { stubs: { MarkdownEditor: true } },
      attachTo: document.body,
    })
    await flushPromises()
    const option = byRole(wrapper, 'switch', { name: label })
    expect(option.element.closest('.option-row')?.textContent).toMatch(/Off$/)

    await option.trigger('click')
    expect(app.settings[setting]).toBe(true)
    expect(option.element.closest('.option-row')?.textContent).toMatch(/On$/)
  })
})
