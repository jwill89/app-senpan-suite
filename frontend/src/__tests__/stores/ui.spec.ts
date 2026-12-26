import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { DOMWrapper, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { KitConfirmHost } from '@jwill89/shared-components-vue'
import { useUiStore } from '@/stores/ui'
import { byRole, hasRole } from '@/__tests__/queries'
import { lastToast, toastsRaised } from '@/__tests__/toasts'

beforeEach(() => {
  setActivePinia(createPinia())
})

describe('alerts', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('stack and stay until dismissed', () => {
    const ui = useUiStore()
    const a = ui.alert({ title: 'One', message: 'first' })
    const b = ui.alert({ title: 'Two', message: 'second' })
    vi.advanceTimersByTime(60 * 60 * 1000)
    expect(ui.alerts.map((x) => x.title)).toEqual(['One', 'Two'])
    ui.dismissAlert(a)
    expect(ui.alerts.map((x) => x.id)).toEqual([b])
  })

  it('survive a toast landing on top of them', () => {
    const ui = useUiStore()
    ui.alert({ title: 'Room unlocked', message: 'go check' })
    ui.notify('Saved', 'success', 1000)
    vi.advanceTimersByTime(1000)
    expect(ui.alerts).toHaveLength(1)
  })
})

describe('toasts', () => {
  it('notify raises a toast of its kind, which the kit times', () => {
    const ui = useUiStore()
    ui.notify('saved', 'success')
    expect(lastToast()).toMatchObject({ title: 'saved', tone: 'success' })
    ui.notify('no room', 'error')
    expect(lastToast()).toMatchObject({ title: 'no room', tone: 'error' })
    ui.notify('by the way')
    expect(lastToast()).toMatchObject({ title: 'by the way', tone: 'info' })
    expect(toastsRaised()).toHaveLength(3)
  })
})

describe('the question before an action', () => {
  /** The whole page: the kit draws a dialog at its end. */
  const page = () => new DOMWrapper(document.body)

  /** Presses one of the open question's buttons, as the kit's host draws them. */
  async function press(name: string): Promise<void> {
    await flushPromises()
    await byRole(page(), 'button', { name }).trigger('click')
    await flushPromises()
  }

  let host: VueWrapper
  beforeEach(() => {
    host = mount(KitConfirmHost, { attachTo: document.body })
  })
  afterEach(() => host.unmount())

  it('says what it is asked with the words given, and resolves true on going ahead', async () => {
    const ui = useUiStore()
    const answer = ui.confirm('Delete this?', { title: 'Delete Card', confirmText: 'Yes' })
    await flushPromises()
    const question = byRole(page(), 'alertdialog', { name: 'Delete Card' })
    expect(question.text()).toContain('Delete this?')
    await press('Yes')
    await expect(answer).resolves.toBe(true)
  })

  it('has words of its own, and resolves false on backing out', async () => {
    const ui = useUiStore()
    const answer = ui.confirm('Sure?')
    await flushPromises()
    expect(hasRole(page(), 'alertdialog', { name: 'Are you sure?' })).toBe(true)
    expect(hasRole(page(), 'button', { name: 'Confirm' })).toBe(true)
    await press('Cancel')
    await expect(answer).resolves.toBe(false)
  })
})

describe('routeLoading', () => {
  it('setRouteLoading toggles the flag', () => {
    const ui = useUiStore()
    expect(ui.routeLoading).toBe(false)
    ui.setRouteLoading(true)
    expect(ui.routeLoading).toBe(true)
  })
})

describe('feedStatus', () => {
  it('defaults to closed and follows setFeedStatus', () => {
    const ui = useUiStore()
    expect(ui.feedStatus).toBe('closed')
    ui.setFeedStatus('connecting')
    expect(ui.feedStatus).toBe('connecting')
    ui.setFeedStatus('open')
    expect(ui.feedStatus).toBe('open')
  })
})
