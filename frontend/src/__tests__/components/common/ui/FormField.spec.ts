import { describe, it, expect } from 'vitest'
import { nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import FormField from '@/components/common/ui/FormField.vue'
import { axeFindings } from '@/__tests__/axe'
import { controlLabeled } from '@/__tests__/labels'
import { allByRole, allByText, byRole, byText, hasRole, nameOf } from '@/__tests__/queries'

describe('FormField', () => {
  it('renders the label and the control slot', async () => {
    const wrapper = mount(FormField, {
      props: { label: 'Title' },
      slots: { default: '<input />' },
    })
    await nextTick()
    expect(byText(wrapper, 'Title').text()).toBe('Title')
    expect(byRole(wrapper, 'textbox', { name: 'Title' }).exists()).toBe(true)
  })

  it('appends a required marker when required', () => {
    const wrapper = mount(FormField, { props: { label: 'Title', required: true } })
    // The label reads "Title*", the marker hidden from assistive technology, which hears
    // the control's own `required` instead.
    const label = byText(wrapper, 'Title*')
    const marker = byText(label, '*')
    expect(marker.element).not.toBe(label.element)
    expect(marker.attributes('aria-hidden')).toBe('true')
  })

  it('omits the required marker by default', () => {
    const wrapper = mount(FormField, { props: { label: 'Title' } })
    expect(allByText(wrapper, /\*/)).toEqual([])
  })

  it('renders help text from the help prop', () => {
    const wrapper = mount(FormField, { props: { label: 'X', help: 'Be careful' } })
    expect(byText(wrapper, 'Be careful').text()).toBe('Be careful')
  })

  it('renders the #help slot over the help prop when both are given', () => {
    const wrapper = mount(FormField, {
      props: { label: 'X', help: 'plain' },
      slots: { help: '<a href="#">link</a>' },
    })
    expect(byRole(wrapper, 'link', { name: 'link' }).exists()).toBe(true)
    expect(allByText(wrapper, 'plain')).toEqual([])
  })

  it('renders no label element when neither label prop nor slot is given', async () => {
    const wrapper = mount(FormField, { slots: { default: '<input />' } })
    await nextTick()
    expect(wrapper.find('label').exists()).toBe(false)
    expect(nameOf(byRole(wrapper, 'textbox'))).toBe('')
  })

  it('wires htmlFor to the label for attribute', () => {
    const wrapper = mount(FormField, {
      props: { label: 'X', htmlFor: 'my-input' },
      slots: { default: '<input id="my-input" /><input id="other" />' },
    })
    expect(controlLabeled(wrapper, 'X').attributes('id')).toBe('my-input')
  })

  it('ties the label to its only control when no htmlFor is given', async () => {
    const wrapper = mount(FormField, {
      props: { label: 'Title' },
      slots: { default: '<input />' },
    })
    await nextTick()
    const id = byRole(wrapper, 'textbox').attributes('id')
    expect(id).toBeTruthy()
    expect(controlLabeled(wrapper, 'Title').attributes('id')).toBe(id)
  })

  it('keeps an id the control already has when tying the label to it', async () => {
    const wrapper = mount(FormField, {
      props: { label: 'Kind' },
      slots: { default: '<select id="kind"><option>a</option></select>' },
    })
    await nextTick()
    expect(controlLabeled(wrapper, 'Kind').attributes('id')).toBe('kind')
    expect(hasRole(wrapper, 'combobox', { name: 'Kind' })).toBe(true)
  })

  it('leaves a field holding several controls untied', async () => {
    const wrapper = mount(FormField, {
      props: { label: 'Days' },
      slots: { default: '<input type="checkbox" /><input type="checkbox" />' },
    })
    await nextTick()
    expect(() => controlLabeled(wrapper, 'Days')).toThrow('names no control')
    const boxes = allByRole(wrapper, 'checkbox')
    expect(boxes).toHaveLength(2)
    expect(boxes.every((box) => !box.attributes('id'))).toBe(true)
  })

  it('has nothing axe flags with the label tied by itself', async () => {
    const wrapper = mount(FormField, {
      props: { label: 'Title', help: 'Shown on the card' },
      slots: { default: '<input />' },
    })
    await nextTick()
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('has nothing axe flags', async () => {
    const wrapper = mount(FormField, {
      props: { label: 'Title', htmlFor: 'title', required: true, help: 'Shown on the card' },
      slots: { default: '<input id="title" required />' },
    })
    expect(await axeFindings(wrapper.element)).toEqual([])
  })
})
