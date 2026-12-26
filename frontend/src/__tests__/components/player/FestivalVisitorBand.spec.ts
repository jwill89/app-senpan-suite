import { describe, it, expect, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import FestivalVisitorBand from '@/components/player/FestivalVisitorBand.vue'
import { axeFindings } from '@/__tests__/axe'
import { choose } from '@/__tests__/kitControls'
import { byRole } from '@/__tests__/queries'

function mountBand(props: { name: string; world: string; locked?: boolean }, ok = true) {
  const save = vi.fn(async () => ok)
  const wrapper = mount(FestivalVisitorBand, {
    props: { ...props, save },
    slots: { default: 'Who is visiting?', actions: '<button type="button">Forget</button>' },
    attachTo: document.body,
  })
  return { wrapper, save }
}

describe('FestivalVisitorBand', () => {
  it('asks who is visiting when nobody has said, and keeps the answer', async () => {
    const { wrapper, save } = mountBand({ name: '', world: '' })
    expect(wrapper.text()).toContain('Who is visiting?')
    expect(await axeFindings(wrapper.element)).toEqual([])
    await wrapper.get('input').setValue('Aria')
    await choose(byRole(wrapper, 'combobox', { name: 'World' }), 'Gilgamesh')
    await wrapper.get('form').trigger('submit')
    expect(save).toHaveBeenCalledWith('Aria', 'Gilgamesh')
  })

  it('names the visitor, with Change and the page’s own actions', async () => {
    const { wrapper, save } = mountBand({ name: 'Aria', world: 'Gilgamesh' })
    expect(wrapper.text()).toContain('Visiting as Aria @ Gilgamesh')
    expect(wrapper.text()).toContain('Forget')
    expect(await axeFindings(wrapper.element)).toEqual([])

    await wrapper
      .findAll('button')
      .find((b) => b.text() === 'Change')!
      .trigger('click')
    expect((wrapper.get('input').element as HTMLInputElement).value).toBe('Aria')
    await wrapper.get('input').setValue('Tara')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(save).toHaveBeenCalledWith('Tara', 'Gilgamesh')
    expect(wrapper.find('form').exists()).toBe(false)
  })

  it('keeps the form open when the answer is refused, and offers no Change when locked', async () => {
    const refused = mountBand({ name: 'Aria', world: 'Gilgamesh' }, false)
    await refused.wrapper
      .findAll('button')
      .find((b) => b.text() === 'Change')!
      .trigger('click')
    await refused.wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(refused.wrapper.find('form').exists()).toBe(true)

    const locked = mountBand({ name: 'Aria', world: 'Gilgamesh', locked: true })
    expect(locked.wrapper.findAll('button').some((b) => b.text() === 'Change')).toBe(false)
  })
})
