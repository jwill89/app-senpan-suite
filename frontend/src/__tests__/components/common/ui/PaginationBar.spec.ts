import { describe, it, expect } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import PaginationBar from '@/components/common/ui/PaginationBar.vue'
import { axeFindings } from '@/__tests__/axe'
import { byRole, hasRole } from '@/__tests__/queries'

/** The pager's buttons by name: "Prev" here, "Previous" in the kit's pagination. */
function previous(wrapper: VueWrapper) {
  return byRole(wrapper, 'button', { name: /^Prev(ious)?$/ })
}

function next(wrapper: VueWrapper) {
  return byRole(wrapper, 'button', { name: 'Next' })
}

describe('PaginationBar', () => {
  it('renders nothing when there is a single page', () => {
    // In a host element, since the bar's own root is then a comment, which has no role to read.
    const page = mount({
      components: { PaginationBar },
      template: '<div><PaginationBar :page="1" :total-pages="1" /></div>',
    })
    expect(hasRole(page, 'button')).toBe(false)
    expect(page.text()).toBe('')
  })

  it('disables Prev on the first page', () => {
    const wrapper = mount(PaginationBar, { props: { page: 1, totalPages: 3 } })
    expect(previous(wrapper).attributes('disabled')).toBeDefined()
    expect(next(wrapper).attributes('disabled')).toBeUndefined()
  })

  it('disables Next on the last page', () => {
    const wrapper = mount(PaginationBar, { props: { page: 3, totalPages: 3 } })
    expect(previous(wrapper).attributes('disabled')).toBeUndefined()
    expect(next(wrapper).attributes('disabled')).toBeDefined()
  })

  it('emits go with the previous / next page number', async () => {
    const wrapper = mount(PaginationBar, { props: { page: 2, totalPages: 4 } })
    await previous(wrapper).trigger('click')
    await next(wrapper).trigger('click')
    expect(wrapper.emitted('go')?.[0]).toEqual([1])
    expect(wrapper.emitted('go')?.[1]).toEqual([3])
  })

  it('shows the current page indicator', () => {
    const wrapper = mount(PaginationBar, { props: { page: 2, totalPages: 4 } })
    expect(wrapper.text()).toContain('Page 2 / 4')
  })

  it('has nothing axe flags', async () => {
    const wrapper = mount(PaginationBar, { props: { page: 2, totalPages: 4 } })
    expect(await axeFindings(wrapper.element)).toEqual([])
  })
})
