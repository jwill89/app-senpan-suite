import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { mount } from '@vue/test-utils'

const push = vi.fn()
vi.mock('vue-router', () => ({ useRouter: () => ({ push }) }))

import ToastNotification from '@/components/common/ToastNotification.vue'
import { useUiStore } from '@/stores/ui'
import { axeFindings } from '@/__tests__/axe'
import { allByRole, byRole } from '@/__tests__/queries'

beforeEach(() => {
  setActivePinia(createPinia())
  push.mockReset()
})

describe('ToastNotification alerts', () => {
  it('renders each alert with its message, above the toast', async () => {
    const ui = useUiStore()
    ui.alert({
      title: 'Tea room unlocked',
      message: 'Jasmine Room (Room #3) has been marked as unlocked.',
    })
    ui.notify('Saved', 'success')
    const w = mount(ToastNotification)
    await w.vm.$nextTick()
    // An alert says itself at once; the toast waits its turn, as a status.
    const toasts = allByRole(w, ['alert', 'status'])
    expect(toasts).toHaveLength(2)
    expect(toasts[0]!.element).toBe(byRole(w, 'alert').element)
    expect(toasts[0]!.text()).toContain('Jasmine Room (Room #3)')
  })

  it('clicking the card does not dismiss it; its close button does', async () => {
    const ui = useUiStore()
    ui.alert({ title: 'Tea room unlocked', message: 'check it' })
    const w = mount(ToastNotification)
    const alert = byRole(w, 'alert')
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
    const w = mount(ToastNotification)
    await byRole(byRole(w, 'alert'), 'button', { name: 'Open Tea Rooms' }).trigger('click')
    expect(push).toHaveBeenCalledWith('/admin/teahouse/tea-rooms')
    expect(ui.alerts).toHaveLength(0)
  })

  it('has nothing axe flags with an alert, its action and a toast', async () => {
    const ui = useUiStore()
    ui.alert({
      title: 'Tea room unlocked',
      message: 'check it',
      action: { label: 'Open Tea Rooms', to: '/admin/teahouse/tea-rooms' },
    })
    ui.notify('Saved', 'success')
    const w = mount(ToastNotification)
    await w.vm.$nextTick()
    expect(await axeFindings(w.element)).toEqual([])
  })
})
