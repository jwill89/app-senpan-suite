import { describe, it, expect } from 'vitest'
import { mount, type DOMWrapper, type VueWrapper } from '@vue/test-utils'
import { KitFormField, KitTextField } from '@jwill89/shared-components-vue'
import FormSection from '@/components/common/ui/FormSection.vue'
import { axeFindings } from '@/__tests__/axe'
import { allByRole, byRole, hasRole } from '@/__tests__/queries'

/**
 * What describes an element, as a screen reader follows its `aria-describedby` to the
 * line it reads after the name: the elements named there, in order.
 */
function describedBy(
  wrapper: VueWrapper,
  element: DOMWrapper<Element>,
): Omit<DOMWrapper<Element>, 'exists'>[] {
  const ids = element.attributes('aria-describedby')?.split(/\s+/).filter(Boolean) ?? []
  return ids.map((id) => wrapper.get(`#${CSS.escape(id)}`))
}

describe('FormSection', () => {
  it('is a fieldset named by its heading', () => {
    const wrapper = mount(FormSection, {
      props: { title: 'Signing Up' },
      slots: { default: '<input aria-label="Probe" />' },
    })
    const group = byRole(wrapper, 'group', { name: 'Signing Up' })
    const heading = byRole(wrapper, 'heading', { name: 'Signing Up', level: 3 })
    expect(heading.text()).toBe('Signing Up')
    expect(heading.attributes('id')).toBeTruthy()
    expect(group.attributes('aria-labelledby')).toBe(heading.attributes('id'))
    expect(hasRole(group, 'textbox', { name: 'Probe' })).toBe(true)
  })

  it('renders the heading at the level it is given', () => {
    const wrapper = mount(FormSection, { props: { title: 'Days', level: 4 } })
    expect(byRole(wrapper, 'heading', { level: 4 }).text()).toBe('Days')
    expect(hasRole(wrapper, 'heading', { level: 3 })).toBe(false)
  })

  it('has no description, and points at none, unless given one', () => {
    const wrapper = mount(FormSection, { props: { title: 'Booth' } })
    const group = byRole(wrapper, 'group', { name: 'Booth' })
    // Nothing is said in the group beyond its heading.
    expect(group.text()).toBe('Booth')
    expect(group.attributes('aria-describedby')).toBeUndefined()
  })

  it('describes the group with the description prop', () => {
    const wrapper = mount(FormSection, {
      props: { title: 'Days', description: 'Days cannot overlap.' },
    })
    const description = describedBy(wrapper, byRole(wrapper, 'group', { name: 'Days' }))
    expect(description.map((d) => d.text())).toEqual(['Days cannot overlap.'])
  })

  it('takes the description slot over the prop, markup and all', () => {
    const wrapper = mount(FormSection, {
      props: { title: 'Find Your Card', description: 'plain' },
      slots: { description: 'Open <strong>the card link</strong>.' },
    })
    const [description] = describedBy(wrapper, byRole(wrapper, 'group', { name: 'Find Your Card' }))
    expect(description!.find('strong').text()).toBe('the card link')
    expect(description!.text()).not.toContain('plain')
  })

  it('gives two sections on one page ids of their own', () => {
    const wrapper = mount({
      components: { FormSection },
      template: '<div><FormSection title="One" /><FormSection title="Two" /></div>',
    })
    const groups = allByRole(wrapper, 'group')
    expect(groups.map((g) => g.text())).toEqual(['One', 'Two'])
    const ids = groups.map((g) => g.attributes('aria-labelledby'))
    expect(ids).toHaveLength(2)
    expect(new Set(ids).size).toBe(2)
  })

  it('passes axe with fields and a description inside', async () => {
    const wrapper = mount(
      {
        components: { FormSection, KitFormField, KitTextField },
        data: () => ({ title: 'Portraits', gposer: '' }),
        template: `
          <form>
            <FormSection title="Booth" description="Where it stands at the festival.">
              <KitFormField label="Title" v-slot="field">
                <KitTextField v-bind="field" v-model="title" />
              </KitFormField>
              <KitFormField label="Gposer Name" hint="Who takes the gposes." v-slot="field">
                <KitTextField v-bind="field" v-model="gposer" />
              </KitFormField>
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
