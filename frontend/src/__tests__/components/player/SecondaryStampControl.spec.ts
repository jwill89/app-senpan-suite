import { beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import SecondaryStampControl from '@/components/player/SecondaryStampControl.vue'
import { usePlayerStore } from '@/stores/player'
import { axeFindings } from '@/__tests__/axe'
import { byRole } from '@/__tests__/queries'

describe('SecondaryStampControl', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('names its switch by the words beside it, and lets its color be picked once it is on', async () => {
    const wrapper = mount(SecondaryStampControl, { attachTo: document.body })
    const color = wrapper.get('[aria-haspopup="dialog"]')
    expect(color.attributes('disabled')).toBeDefined()
    expect(await axeFindings(wrapper.element)).toEqual([])

    await byRole(wrapper, 'switch', { name: '2nd stamp' }).trigger('click')
    expect(usePlayerStore().secondaryStampEnabled).toBe(true)
    expect(color.attributes('disabled')).toBeUndefined()
    wrapper.unmount()
  })
})
