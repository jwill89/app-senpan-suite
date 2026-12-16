import { describe, it, expect } from 'vitest'
import { mount, type DOMWrapper } from '@vue/test-utils'
import UploadProgress from '@/components/common/ui/UploadProgress.vue'
import { axeFindings } from '@/__tests__/axe'
import { byRole, byText } from '@/__tests__/queries'

/**
 * The bar drawn across the track: the one element in the progress bar sized by its
 * share. How wide it paints is for the eye alone; assistive technology reads the value.
 */
function drawnBar(progress: DOMWrapper<Element>): Omit<DOMWrapper<Element>, 'exists'> {
  return progress.get('[style]')
}

describe('UploadProgress', () => {
  it('shows the share sent as a bar and says it', async () => {
    const wrapper = mount(UploadProgress, {
      props: { percent: 42.4, label: 'Uploading 42%' },
      attachTo: document.body,
    })
    const bar = byRole(wrapper, 'progressbar', { name: 'Upload progress' })
    expect(bar.attributes('aria-valuenow')).toBe('42')
    expect(bar.attributes('aria-valuetext')).toBe('Uploading 42%')
    expect(drawnBar(bar).attributes('style')).toContain('width: 42.4%')
    expect(byText(wrapper, 'Uploading 42%').exists()).toBe(true)
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })

  it('leaves the value out while the share isn’t known, and pulses once all is sent', async () => {
    const wrapper = mount(UploadProgress, {
      props: { percent: -1, label: 'Starting...', ariaLabel: 'MCDF upload' },
      attachTo: document.body,
    })
    const bar = byRole(wrapper, 'progressbar', { name: 'MCDF upload' })
    expect(bar.attributes('aria-valuenow')).toBeUndefined()
    expect(drawnBar(bar).attributes('style')).toContain('width: 0%')
    expect(await axeFindings(wrapper.element)).toEqual([])

    await wrapper.setProps({ percent: 100, label: 'Saving...', processing: true })
    expect(bar.attributes('aria-valuetext')).toBe('Saving...')
    // The pulse is for the eye alone: no ARIA state says "still saving", the label does.
    expect(drawnBar(bar).classes()).toContain('is-processing')
    wrapper.unmount()
  })
})
