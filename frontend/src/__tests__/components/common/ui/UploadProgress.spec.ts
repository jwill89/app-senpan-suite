import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import UploadProgress from '@/components/common/ui/UploadProgress.vue'
import { axeFindings } from '@/__tests__/axe'

describe('UploadProgress', () => {
  it('shows the share sent as a bar and says it', async () => {
    const wrapper = mount(UploadProgress, {
      props: { percent: 42.4, label: 'Uploading 42%' },
      attachTo: document.body,
    })
    const bar = wrapper.get('[role="progressbar"]')
    expect(bar.attributes('aria-label')).toBe('Upload progress')
    expect(bar.attributes('aria-valuenow')).toBe('42')
    expect(bar.attributes('aria-valuetext')).toBe('Uploading 42%')
    expect(wrapper.get('.upload-progress__bar').attributes('style')).toContain('width: 42.4%')
    expect(wrapper.get('.upload-progress__label').text()).toBe('Uploading 42%')
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })

  it('leaves the value out while the share isn’t known, and pulses once all is sent', async () => {
    const wrapper = mount(UploadProgress, {
      props: { percent: -1, label: 'Starting...', ariaLabel: 'MCDF upload' },
      attachTo: document.body,
    })
    const bar = wrapper.get('[role="progressbar"]')
    expect(bar.attributes('aria-valuenow')).toBeUndefined()
    expect(bar.attributes('aria-label')).toBe('MCDF upload')
    expect(wrapper.get('.upload-progress__bar').attributes('style')).toContain('width: 0%')
    expect(await axeFindings(wrapper.element)).toEqual([])

    await wrapper.setProps({ percent: 100, label: 'Saving...', processing: true })
    expect(wrapper.get('.upload-progress__bar').classes()).toContain('is-processing')
    wrapper.unmount()
  })
})
