import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { mount } from '@vue/test-utils'

const push = vi.fn()
vi.mock('vue-router', () => ({ useRouter: () => ({ push }) }))

import StickyAlerts from '@/components/common/StickyAlerts.vue'
import { useUiStore } from '@/stores/ui'
import { axeFindings } from '@/__tests__/axe'
import { allByRole, byRole } from '@/__tests__/queries'

beforeEach(() => {
  setActivePinia(createPinia())
  push.mockReset()
})

describe('StickyAlerts', () => {
  it('shows each alert with its title and message, the oldest first', () => {
    const ui = useUiStore()
    ui.alert({
      title: 'Tea room unlocked',
      message: 'Jasmine Room (Room #3) has been marked as unlocked.',
    })
    ui.alert({ title: 'Gpose slot', message: 'Starts in five minutes.' })
    const w = mount(StickyAlerts)
    const alerts = allByRole(w, 'status')
    expect(alerts).toHaveLength(2)
    expect(alerts[0]!.text()).toContain('Tea room unlocked')
    expect(alerts[0]!.text()).toContain('Jasmine Room (Room #3)')
    expect(alerts[1]!.text()).toContain('Gpose slot')
  })

  it('clicking the card does not dismiss it; its close button does', async () => {
    const ui = useUiStore()
    ui.alert({ title: 'Tea room unlocked', message: 'check it' })
    const w = mount(StickyAlerts)
    const alert = byRole(w, 'status')
    await alert.trigger('click')
    expect(ui.alerts).toHaveLength(1)
    await byRole(alert, 'button', { name: 'Dismiss' }).trigger('click')
    expect(ui.alerts).toHaveLength(0)
  })

  it('the action button navigates and dismisses', async () => {
    const ui = useUiStore()
    ui.alert({
      title: 'Tea room unlocked',
      message: 'check it',
      action: { label: 'Open Tea Rooms', to: '/admin/teahouse/tea-rooms' },
    })
    const w = mount(StickyAlerts)
    await byRole(byRole(w, 'status'), 'button', { name: 'Open Tea Rooms' }).trigger('click')
    expect(push).toHaveBeenCalledWith('/admin/teahouse/tea-rooms')
    expect(ui.alerts).toHaveLength(0)
  })

  it('has nothing axe flags with an alert and its action', async () => {
    const ui = useUiStore()
    ui.alert({
      title: 'Tea room unlocked',
      message: 'check it',
      action: { label: 'Open Tea Rooms', to: '/admin/teahouse/tea-rooms' },
    })
    const w = mount(StickyAlerts)
    await w.vm.$nextTick()
    expect(await axeFindings(w.element)).toEqual([])
  })
})
