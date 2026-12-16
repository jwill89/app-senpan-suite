import { describe, it, expect } from 'vitest'
import { mount, type DOMWrapper, type VueWrapper } from '@vue/test-utils'
import ManagerView from '@/components/common/ui/ManagerView.vue'
import { axeFindings } from '@/__tests__/axe'
import { byRole, byText } from '@/__tests__/queries'

/** Whether each element comes before the next in the page, as a screen reader reads them. */
function inReadingOrder(...elements: DOMWrapper<Element>[]): boolean {
  return elements.every(
    (element, i) =>
      i === 0 ||
      Boolean(
        elements[i - 1]!.element.compareDocumentPosition(element.element) &
        Node.DOCUMENT_POSITION_FOLLOWING,
      ),
  )
}

/** The elements drawn with nothing in them: no text, no element inside. */
function emptyBoxes(wrapper: VueWrapper): DOMWrapper<Element>[] {
  return wrapper
    .findAll('*')
    .filter(({ element }) => element.childElementCount === 0 && !element.textContent.trim())
}

describe('ManagerView', () => {
  it('renders title + icon in the header', () => {
    const wrapper = mount(ManagerView, { props: { title: 'Patterns', icon: ['fad', 'grid'] } })
    const heading = byRole(wrapper, 'heading', { name: 'Patterns', level: 3 })
    expect(heading.text()).toBe('Patterns')
    // <font-awesome-icon> is globally stubbed, its icon's name as `data-icon` (see vitest.setup.ts).
    expect(heading.find('[data-icon="grid"]').exists()).toBe(true)
  })

  it('renders the default slot (list body)', () => {
    const wrapper = mount(ManagerView, {
      props: { title: 'X' },
      slots: { default: '<div>items</div>' },
    })
    expect(byText(wrapper, 'items').exists()).toBe(true)
  })

  it('renders actions, toolbar, and pagination slots when provided', () => {
    const wrapper = mount(ManagerView, {
      props: { title: 'X' },
      slots: {
        actions: '<button type="button">New</button>',
        toolbar: '<input type="search" aria-label="Search" />',
        default: '<p>items</p>',
        pagination: '<nav aria-label="Pages">pages</nav>',
      },
    })
    // The header's heading and its actions, then the toolbar, the list and its pager.
    expect(
      inReadingOrder(
        byRole(wrapper, 'heading', { name: 'X' }),
        byRole(wrapper, 'button', { name: 'New' }),
        byRole(wrapper, 'searchbox', { name: 'Search' }),
        byText(wrapper, 'items'),
        byRole(wrapper, 'navigation', { name: 'Pages' }),
      ),
    ).toBe(true)
  })

  it('omits the actions/toolbar wrappers when those slots are absent', () => {
    const wrapper = mount(ManagerView, { props: { title: 'X' } })
    expect(wrapper.text()).toBe('X')
    expect(emptyBoxes(wrapper)).toEqual([])
  })

  it('has nothing axe flags', async () => {
    const wrapper = mount(ManagerView, {
      props: { title: 'Patterns', icon: ['fad', 'grid'] },
      slots: {
        actions: '<button type="button">New</button>',
        toolbar: '<input type="search" aria-label="Search" />',
        default: '<ul><li>Item</li></ul>',
      },
    })
    expect(await axeFindings(wrapper.element)).toEqual([])
  })
})
