import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import PageBar from '@/components/common/ui/PageBar.vue'
import { axeFindings } from '@/__tests__/axe'
import { byRole, hasRole, nameOf } from '@/__tests__/queries'

describe('PageBar', () => {
  it('titles the page with its one h1, and goes back by the place it names', async () => {
    const w = mount(PageBar, { props: { title: 'Raffles', back: 'Home' } })
    expect(nameOf(byRole(w, 'heading', { level: 1 }))).toBe('Raffles')
    await byRole(w, 'button', { name: 'Home' }).trigger('click')
    expect(w.emitted('back')).toHaveLength(1)
    expect(await axeFindings(w.element)).toEqual([])
  })

  it('has no way back unless it is given one, and holds what the page adds', () => {
    const w = mount(PageBar, {
      props: { title: 'Board ABC123', description: 'Tara' },
      slots: { actions: '<span>Live</span>' },
    })
    expect(hasRole(w, 'button')).toBe(false)
    expect(w.text()).toContain('Tara')
    expect(w.text()).toContain('Live')
  })
})
