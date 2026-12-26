import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import StatusText from '@/components/common/ui/StatusText.vue'
import { axeFindings } from '@/__tests__/axe'

describe('StatusText', () => {
  it('says where a thing stands in words, its icon only beside them', async () => {
    const wrapper = mount(StatusText, {
      props: { tone: 'success', icon: ['fad', 'circle-check'] },
      slots: { default: 'Open' },
    })
    expect(wrapper.text()).toBe('Open')
    expect(wrapper.classes()).toContain('status-text--success')
    expect(wrapper.element.children).toHaveLength(2)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('is plain words with neither', () => {
    const wrapper = mount(StatusText, { slots: { default: 'Seasonal' } })
    expect(wrapper.classes()).toContain('status-text--neutral')
    expect(wrapper.element.children).toHaveLength(1)
  })
})
