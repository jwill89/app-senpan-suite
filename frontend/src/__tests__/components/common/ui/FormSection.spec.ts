import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import FormSection from '@/components/common/ui/FormSection.vue'
import FormField from '@/components/common/ui/FormField.vue'
import { axeFindings } from '@/__tests__/axe'

describe('FormSection', () => {
  it('is a fieldset named by its heading', () => {
    const wrapper = mount(FormSection, {
      props: { title: 'Signing Up' },
      slots: { default: '<input aria-label="Probe" />' },
    })
    const fieldset = wrapper.find('fieldset.form-section')
    expect(fieldset.exists()).toBe(true)
    const heading = wrapper.find('h4.section-heading')
    expect(heading.text()).toBe('Signing Up')
    expect(heading.attributes('id')).toBeTruthy()
    expect(fieldset.attributes('aria-labelledby')).toBe(heading.attributes('id'))
    expect(wrapper.find('input').exists()).toBe(true)
  })

  it('renders the heading at the level it is given', () => {
    const wrapper = mount(FormSection, { props: { title: 'Days', level: 5 } })
    expect(wrapper.find('h5').text()).toBe('Days')
    expect(wrapper.find('h4').exists()).toBe(false)
  })

  it('has no description, and points at none, unless given one', () => {
    const wrapper = mount(FormSection, { props: { title: 'Booth' } })
    expect(wrapper.find('.form-section__description').exists()).toBe(false)
    expect(wrapper.find('fieldset').attributes('aria-describedby')).toBeUndefined()
  })

  it('describes the group with the description prop', () => {
    const wrapper = mount(FormSection, {
      props: { title: 'Days', description: 'Days cannot overlap.' },
    })
    const description = wrapper.find('.form-section__description')
    expect(description.text()).toBe('Days cannot overlap.')
    expect(wrapper.find('fieldset').attributes('aria-describedby')).toBe(
      description.attributes('id'),
    )
  })

  it('takes the description slot over the prop, markup and all', () => {
    const wrapper = mount(FormSection, {
      props: { title: 'Find Your Card', description: 'plain' },
      slots: { description: 'Open <strong>the card link</strong>.' },
    })
    const description = wrapper.find('.form-section__description')
    expect(description.find('strong').text()).toBe('the card link')
    expect(description.text()).not.toContain('plain')
    expect(wrapper.find('fieldset').attributes('aria-describedby')).toBe(
      description.attributes('id'),
    )
  })

  it('gives two sections on one page ids of their own', () => {
    const wrapper = mount({
      components: { FormSection },
      template: '<div><FormSection title="One" /><FormSection title="Two" /></div>',
    })
    const ids = wrapper.findAll('fieldset').map((f) => f.attributes('aria-labelledby'))
    expect(ids).toHaveLength(2)
    expect(new Set(ids).size).toBe(2)
  })

  it('passes axe with fields and a description inside', async () => {
    const wrapper = mount(
      {
        components: { FormSection, FormField },
        template: `
          <form>
            <FormSection title="Booth" description="Where it stands at the festival.">
              <FormField label="Title"><input /></FormField>
              <FormField label="Gposer Name" help="Who takes the gposes."><input /></FormField>
            </FormSection>
          </form>`,
      },
      { attachTo: document.body },
    )
    await wrapper.vm.$nextTick()
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })
})
