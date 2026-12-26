import { describe, it, expect, afterEach } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import OptionRow from '@/components/common/ui/OptionRow.vue'
import { axeFindings } from '@/__tests__/axe'
import { byRole } from '@/__tests__/queries'

enableAutoUnmount(afterEach)

describe('OptionRow', () => {
  it('is a switch named by its label, that says what it does and whether it is on', async () => {
    const wrapper = mount(OptionRow, {
      props: {
        label: 'Paused',
        hint: 'It can’t be collected for now.',
        modelValue: false,
        'onUpdate:modelValue': (on: boolean) => wrapper.setProps({ modelValue: on }),
      },
      attachTo: document.body,
    })
    const toggle = byRole(wrapper, 'switch', { name: 'Paused' })
    const hint = document.getElementById(toggle.attributes('aria-describedby') ?? '')
    expect(hint?.textContent).toBe('It can’t be collected for now.')
    expect(wrapper.text()).toContain('Off')
    expect(await axeFindings(wrapper.element)).toEqual([])

    await toggle.trigger('click')
    expect(wrapper.props('modelValue')).toBe(true)
    expect(toggle.attributes('aria-checked')).toBe('true')
    expect(wrapper.text()).toContain('On')
  })

  it('ties its words to the switch, so pressing them flips it', () => {
    const wrapper = mount(OptionRow, { props: { label: 'Paused', modelValue: false } })
    expect(wrapper.get('label').attributes('for')).toBe(byRole(wrapper, 'switch').attributes('id'))
  })
})
