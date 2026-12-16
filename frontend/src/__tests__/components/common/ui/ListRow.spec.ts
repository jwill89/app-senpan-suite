import { describe, it, expect } from 'vitest'
import { mount, type DOMWrapper, type VueWrapper } from '@vue/test-utils'
import ListRow from '@/components/common/ui/ListRow.vue'
import { axeFindings } from '@/__tests__/axe'
import { byRole, byText } from '@/__tests__/queries'

/** Whether `a` comes before `b` in the page, as a screen reader reads them. */
function readsBefore(a: DOMWrapper<Element>, b: DOMWrapper<Element>): boolean {
  return Boolean(a.element.compareDocumentPosition(b.element) & Node.DOCUMENT_POSITION_FOLLOWING)
}

/** The elements drawn with nothing in them: no text, no element inside. */
function emptyBoxes(wrapper: VueWrapper): DOMWrapper<Element>[] {
  return wrapper
    .findAll('*')
    .filter(({ element }) => element.childElementCount === 0 && !element.textContent.trim())
}

describe('ListRow', () => {
  it('renders the body (default slot)', () => {
    const wrapper = mount(ListRow, { slots: { default: '<h4>Title</h4>' } })
    expect(byRole(wrapper, 'heading', { name: 'Title', level: 4 }).text()).toBe('Title')
  })

  it('renders media and actions slots, with actions pinned in their own region', () => {
    const wrapper = mount(ListRow, {
      slots: {
        media: '<img src="cover.png" alt="Cover" />',
        default: 'body',
        actions: '<button type="button">Delete</button>',
      },
    })
    const body = byText(wrapper, 'body')
    const cover = byRole(wrapper, 'img', { name: 'Cover' })
    const remove = byRole(wrapper, 'button', { name: 'Delete' })
    // The media leads the row and the actions close it, each outside the body.
    expect(body.element.contains(cover.element)).toBe(false)
    expect(body.element.contains(remove.element)).toBe(false)
    expect(readsBefore(cover, body)).toBe(true)
    expect(readsBefore(body, remove)).toBe(true)
  })

  it('omits media/actions wrappers when those slots are absent', () => {
    const wrapper = mount(ListRow, { slots: { default: 'body' } })
    expect(wrapper.text()).toBe('body')
    expect(emptyBoxes(wrapper)).toEqual([])
  })

  it('has nothing axe flags', async () => {
    const wrapper = mount(ListRow, {
      slots: {
        media: '<img class="cover" src="cover.png" alt="Cover" />',
        default: '<h4>Title</h4>',
        actions: '<button type="button">Delete</button>',
      },
    })
    expect(await axeFindings(wrapper.element)).toEqual([])
  })
})
