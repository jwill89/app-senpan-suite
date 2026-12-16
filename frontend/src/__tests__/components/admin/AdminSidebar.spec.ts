import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { mount, type VueWrapper } from '@vue/test-utils'

// Mock the router so we can assert navigation happens only for item clicks.
const push = vi.fn()
vi.mock('vue-router', () => ({ useRouter: () => ({ push }) }))
vi.mock('@/router', () => ({ adminTabRouteName: (tab: string) => 'admin-' + tab }))

import AdminSidebar from '@/components/admin/AdminSidebar.vue'
import { useAuthStore } from '@/stores/auth'
import type { Account } from '@/api/client'
import { axeFindings } from '@/__tests__/axe'
import { allByRole, byRole, controlledBy, nameOf } from '@/__tests__/queries'

function makeUser(partial: Partial<Account>): Account {
  return {
    id: 1,
    username: 'u',
    isAdmin: false,
    permissions: [],
    hasPassword: true,
    owner: false,
    ...partial,
  }
}

/** Mounts the sidebar with the given logged-in account. The AppVersions footer
 * (which fetches GET /api/version on mount) is stubbed - it's covered by its own
 * test and irrelevant to the navigation assertions here. It mounts into the
 * document: jsdom (31 on), like a browser, computes no style for a detached
 * element, so `isVisible()` could not see a collapsed section's `display: none`. */
let mounted: VueWrapper | undefined
function mountAs(user: Account): VueWrapper {
  const auth = useAuthStore()
  auth.user = user
  auth.isAdmin = user.isAdmin
  mounted = mount(AdminSidebar, {
    attachTo: document.body,
    global: { stubs: { AppVersions: true } },
  })
  return mounted
}

/**
 * A section's folding heading, found by its name, as a screen reader reads the sidebar: a
 * button that says whether it is expanded.
 */
function header(wrapper: VueWrapper, label: string) {
  return byRole(wrapper, 'button', { name: label })
}

/** The section headings, in order: every control that folds a section of the navigation. */
function headers(wrapper: VueWrapper) {
  return allByRole(byRole(wrapper, 'navigation'), 'button').filter(
    (b) => b.attributes('aria-expanded') !== undefined,
  )
}

/**
 * A section's items, as their names read: what its heading controls. Each is a button today
 * and a link in the component kit's navigation list, so either counts.
 */
function items(wrapper: VueWrapper, label: string) {
  return allByRole(controlledBy(wrapper, header(wrapper, label)), ['button', 'link'])
}

/** Whether a section is expanded, as its heading tells assistive technology. */
function isExpanded(wrapper: VueWrapper, label: string): boolean {
  return header(wrapper, label).attributes('aria-expanded') === 'true'
}

/** Clicks a section's accordion header. */
async function clickHeader(wrapper: VueWrapper, label: string): Promise<void> {
  await header(wrapper, label).trigger('click')
}

describe('AdminSidebar', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    push.mockClear()
  })

  afterEach(() => {
    mounted?.unmount()
    mounted = undefined
  })

  it('shows every section for an admin, with the active section expanded', async () => {
    const wrapper = mountAs(makeUser({ isAdmin: true }))
    // Bingo, Senpan Tea House, Festival, Atelier Yao, System, User Options.
    expect(headers(wrapper)).toHaveLength(6)
    // admin.adminSection defaults to 'bingo', so Bingo starts expanded.
    expect(isExpanded(wrapper, 'Bingo')).toBe(true)
    expect(controlledBy(wrapper, header(wrapper, 'Bingo')).isVisible()).toBe(true)
    expect(isExpanded(wrapper, 'System')).toBe(false)
    expect(controlledBy(wrapper, header(wrapper, 'System')).isVisible()).toBe(false)
    // The Festival section carries Festival Map + Garapon + Stamp Rally + Ema Plaques
    // (which holds the artist's requests too) + Gpose Booth + Gil Lottery + Raffles.
    // A folded section's items may not be drawn at all, so it is opened to read them.
    await clickHeader(wrapper, 'Festival')
    const festivalText = items(wrapper, 'Festival').map(nameOf)
    expect(festivalText).toHaveLength(7)
    expect(festivalText.join(' ')).toContain('Festival Map')
    expect(festivalText.join(' ')).toContain('Garapon')
    expect(festivalText.join(' ')).toContain('Stamp Rally')
    expect(festivalText.join(' ')).toContain('Ema Plaques')
    expect(festivalText.join(' ')).not.toContain('Ema Requests')
    expect(festivalText.join(' ')).toContain('Raffles')
    expect(festivalText.join(' ')).toContain('Gpose Booth')
    expect(festivalText.join(' ')).toContain('Gil Lottery')
    // The always-present User Options section carries Access Token, Change
    // Password + Logout.
    await clickHeader(wrapper, 'User Options')
    const userText = items(wrapper, 'User Options').map(nameOf).join(' ')
    expect(userText).toContain('Access Token')
    expect(userText).toContain('Change Password')
    expect(userText).toContain('Logout')
  })

  it('header click expands a section independently (others stay open) WITHOUT navigating', async () => {
    const wrapper = mountAs(makeUser({ isAdmin: true }))
    expect(isExpanded(wrapper, 'Bingo')).toBe(true) // active section starts open

    await clickHeader(wrapper, 'System')

    // Independent accordion: System expands while the already-open Bingo stays
    // open, and no navigation happened - headers are pure toggles.
    expect(isExpanded(wrapper, 'System')).toBe(true)
    expect(isExpanded(wrapper, 'Bingo')).toBe(true)
    expect(push).not.toHaveBeenCalled()
  })

  it('clicking an open section header again collapses it (no navigation)', async () => {
    const wrapper = mountAs(makeUser({ isAdmin: true }))
    expect(isExpanded(wrapper, 'Bingo')).toBe(true)

    await clickHeader(wrapper, 'Bingo')

    expect(isExpanded(wrapper, 'Bingo')).toBe(false)
    expect(push).not.toHaveBeenCalled()
  })

  it('item click navigates via the router', async () => {
    const wrapper = mountAs(makeUser({ isAdmin: true }))
    await clickHeader(wrapper, 'System') // expand System to reveal its items
    const settingsBtn = items(wrapper, 'System').find((b) => nameOf(b) === 'Settings')!

    await settingsBtn.trigger('click')

    expect(push).toHaveBeenCalledWith({ name: 'admin-system-settings' })
  })

  it('accordion headers carry button semantics and toggle via the keyboard', async () => {
    const wrapper = mountAs(makeUser({ isAdmin: true }))
    const system = header(wrapper, 'System')
    expect(system.attributes('tabindex') ?? '0').toBe('0')
    expect(system.attributes('aria-expanded')).toBe('false')
    expect(controlledBy(wrapper, system).exists()).toBe(true)

    await system.trigger('keydown', { key: 'Enter' })
    expect(isExpanded(wrapper, 'System')).toBe(true)

    // Space collapses it again (no navigation from a header).
    await header(wrapper, 'System').trigger('keydown', { key: ' ' })
    expect(isExpanded(wrapper, 'System')).toBe(false)
    expect(push).not.toHaveBeenCalled()
  })

  it('hides sections the account cannot access any item in', () => {
    // A non-admin with only the Manage Cards permission sees just the Bingo
    // section (and only its Cards item) - no empty Tea House / Atelier / System -
    // plus the always-present User Options section.
    const wrapper = mountAs(makeUser({ permissions: ['bingo-cards'] }))
    expect(headers(wrapper).map(nameOf)).toEqual(['Bingo', 'User Options'])
    expect(items(wrapper, 'Bingo').map(nameOf)).toEqual([expect.stringContaining('Manage Cards')])
  })

  it('has nothing axe flags for an admin, or for an account with one page', async () => {
    const admin = mountAs(makeUser({ isAdmin: true }))
    expect(await axeFindings(admin.element)).toEqual([])
    admin.unmount()

    const staff = mountAs(makeUser({ permissions: ['bingo-cards'] }))
    expect(await axeFindings(staff.element)).toEqual([])
  })
})
