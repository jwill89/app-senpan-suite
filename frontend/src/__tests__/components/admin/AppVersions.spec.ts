import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

// Stub the API client so the component doesn't hit the network on mount.
const versionFn = vi.fn()
vi.mock('@/api/client', () => ({ api: { GET: () => versionFn() } }))

import AppVersions from '@/components/admin/AppVersions.vue'
import { axeFindings } from '@/__tests__/axe'
import { APP_VERSION } from '@/lib/version'
import { allByText, byText } from '@/__tests__/queries'

/** The flag telling a tab the server runs another version than the one it loaded. */
const FLAG = /server runs v/

describe('AppVersions', () => {
  beforeEach(() => versionFn.mockReset())

  it("shows the app's version, with no flag while the server runs it", async () => {
    versionFn.mockResolvedValue({ data: { version: APP_VERSION } })
    const wrapper = mount(AppVersions)
    await flushPromises()

    expect(wrapper.text()).toContain(`v${APP_VERSION}`)
    expect(wrapper.text()).toContain('App')
    expect(wrapper.text()).not.toContain('Backend')
    expect(allByText(wrapper, FLAG)).toHaveLength(0)
  })

  it('tells a tab opened before a deploy that the server runs another version', async () => {
    versionFn.mockResolvedValue({ data: { version: '999.0.0' } })
    const wrapper = mount(AppVersions)
    await flushPromises()

    const flag = byText(wrapper, FLAG)
    expect(flag.text()).toContain('v999.0.0')
    // The warning color has no role, state or text of its own to find it by, so its class does.
    expect(wrapper.classes()).toContain('app-versions--warn')
  })

  it("marks the server's version unknown when the call fails", async () => {
    versionFn.mockResolvedValue({ data: undefined, error: { title: 'Bad Gateway', status: 502 } })
    const wrapper = mount(AppVersions)
    await flushPromises()

    expect(allByText(wrapper, FLAG)).toHaveLength(0)
    // A failed check shows only as the warning color: no text, role or state says so.
    expect(wrapper.classes()).toContain('app-versions--warn')
  })

  it('has nothing axe flags, with the version flag shown', async () => {
    versionFn.mockResolvedValue({ data: { version: '999.0.0' } })
    const wrapper = mount(AppVersions)
    await flushPromises()
    expect(await axeFindings(wrapper.element)).toEqual([])
  })
})
