import { describe, it, expect, vi, beforeEach } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import CopyLinkButton from '@/components/common/ui/CopyLinkButton.vue'
import { useUiStore } from '@/stores/ui'
import { axeFindings } from '@/__tests__/axe'

function router() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { template: '<div />' } },
      { path: '/raffles/:id', name: 'raffle-detail', component: { template: '<div />' } },
    ],
  })
}

describe('CopyLinkButton', () => {
  const writeText = vi.fn(async (_text: string) => undefined)

  beforeEach(() => {
    setActivePinia(createPinia())
    writeText.mockClear()
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  })

  it("copies the public page's full address, whatever its state", async () => {
    const wrapper = mount(CopyLinkButton, {
      props: { to: { name: 'raffle-detail', params: { id: 12 } }, title: 'Copy the raffle link' },
      global: { plugins: [router()] },
    })
    expect(wrapper.text()).toBe('Copy Link')
    expect(wrapper.attributes('title')).toBe('Copy the raffle link')
    expect(await axeFindings(wrapper.element)).toEqual([])

    await wrapper.trigger('click')
    await flushPromises()
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/raffles/12`)
    expect(useUiStore().toast.message).toBe('Link copied')
  })
})
