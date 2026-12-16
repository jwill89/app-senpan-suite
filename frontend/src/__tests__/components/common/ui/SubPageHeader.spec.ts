import { describe, it, expect } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import SubPageHeader from '@/components/common/ui/SubPageHeader.vue'
import { axeFindings } from '@/__tests__/axe'
import { byRole, byText } from '@/__tests__/queries'

/** The way back: a button here, a link in the kit's page header. */
function back(wrapper: VueWrapper) {
  return byRole(wrapper, ['button', 'link'], { name: 'Back' })
}

describe('SubPageHeader', () => {
  it('renders the title and a Back button', () => {
    const wrapper = mount(SubPageHeader, { props: { title: 'New Pattern' } })
    expect(byRole(wrapper, 'heading', { name: 'New Pattern', level: 3 }).text()).toBe('New Pattern')
    expect(back(wrapper).text()).toContain('Back')
  })

  it('emits back when the Back button is clicked', async () => {
    const wrapper = mount(SubPageHeader, { props: { title: 'X' } })
    await back(wrapper).trigger('click')
    expect(wrapper.emitted('back')).toHaveLength(1)
  })

  it('renders a custom title via the default slot', () => {
    const wrapper = mount(SubPageHeader, { slots: { default: '<span>Edit</span>' } })
    const heading = byRole(wrapper, 'heading', { name: 'Edit', level: 3 })
    // The slot's own markup, inside the heading.
    expect(byText(heading, 'Edit').element.tagName).toBe('SPAN')
  })

  it('has nothing axe flags', async () => {
    const wrapper = mount(SubPageHeader, { props: { title: 'New Pattern', icon: ['fad', 'grid'] } })
    expect(await axeFindings(wrapper.element)).toEqual([])
  })
})
