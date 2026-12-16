import { describe, it, expect } from 'vitest'
import { mount, type DOMWrapper, type VueWrapper } from '@vue/test-utils'
import FoldSection from '@/components/common/ui/FoldSection.vue'
import { axeFindings } from '@/__tests__/axe'
import { byRole, controlledBy } from '@/__tests__/queries'

function mountSection(collapsed = false) {
  return mount(FoldSection, {
    props: {
      id: 'festival-stamps',
      title: 'Obon Matsuri Stamp Rally',
      icon: ['fad', 'stamp'],
      summary: '2 of 4',
      collapsed,
    },
    slots: { default: '<p>The stamp card</p>' },
    attachTo: document.body,
  })
}

/** The button that folds the section, found by the title it reads. */
function toggle(wrapper: VueWrapper, title = /Obon Matsuri Stamp Rally/) {
  return byRole(wrapper, 'button', { name: title })
}

/** The elements drawn with nothing in them (an icon apart): no text, no element inside. */
function emptyBoxes(wrapper: VueWrapper): DOMWrapper<Element>[] {
  return wrapper
    .findAll('*')
    .filter(
      ({ element }) =>
        element.childElementCount === 0 &&
        !element.textContent.trim() &&
        !element.hasAttribute('data-icon'),
    )
}

describe('FoldSection', () => {
  it('heads its section with a button naming it and its tally', async () => {
    const wrapper = mountSection()
    const section = byRole(wrapper, 'region', { name: 'Obon Matsuri Stamp Rally, 2 of 4' })
    expect(section.attributes('id')).toBe('festival-stamps')
    expect(section.attributes('aria-labelledby')).toBe('festival-stamps-title')

    const button = toggle(wrapper)
    const heading = byRole(wrapper, 'heading', { name: /Obon Matsuri Stamp Rally/, level: 3 })
    expect(heading.element.contains(button.element)).toBe(true)
    expect(heading.attributes('id')).toBe('festival-stamps-title')
    expect(button.text()).toContain('Obon Matsuri Stamp Rally')
    expect(button.text()).toContain('2 of 4')
    expect(button.attributes('aria-expanded')).toBe('true')
    expect(button.attributes('aria-controls')).toBe('festival-stamps-body')
    expect(controlledBy(wrapper, button).isVisible()).toBe(true)
    // No actions slot, no wrapper for it.
    expect(emptyBoxes(wrapper)).toEqual([])
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })

  it('asks to be folded from its heading', async () => {
    const wrapper = mountSection()
    await toggle(wrapper).trigger('click')
    expect(wrapper.emitted('toggle')).toHaveLength(1)
    wrapper.unmount()
  })

  it('folded, hides its body but keeps it, and keeps its tally in view', async () => {
    const wrapper = mountSection(true)
    const button = toggle(wrapper)
    // Folded, as its heading's button tells assistive technology (the section's own
    // `is-collapsed` class only styles it).
    expect(button.attributes('aria-expanded')).toBe('false')
    expect(button.text()).toContain('2 of 4')
    // Hidden, not unmounted: the plan keeps its zoom and the drum its spin.
    const body = controlledBy(wrapper, button)
    expect(body.attributes('id')).toBe('festival-stamps-body')
    expect(body.isVisible()).toBe(false)
    expect(body.text()).toBe('The stamp card')
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })

  it('puts its actions beside the heading, outside its button, at the level asked', async () => {
    const wrapper = mount(FoldSection, {
      props: { id: 'mcdf-folder-3', title: 'Tara', collapsed: false, level: 4 },
      slots: { default: '<p>Files</p>', actions: '<button type="button">Rename</button>' },
      attachTo: document.body,
    })
    const heading = byRole(wrapper, 'heading', { name: 'Tara', level: 4 })
    expect(heading.attributes('id')).toBe('mcdf-folder-3-title')
    expect(heading.text()).toBe('Tara')
    const rename = byRole(wrapper, 'button', { name: 'Rename' })
    expect(rename.text()).toBe('Rename')
    expect(heading.element.contains(rename.element)).toBe(false)
    expect(toggle(wrapper, /Tara/).text()).not.toContain('Rename')
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })
})
