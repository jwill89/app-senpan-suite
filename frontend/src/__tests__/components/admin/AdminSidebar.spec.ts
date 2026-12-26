import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'

vi.mock('@/router', () => ({ adminTabRouteName: (tab: string) => 'admin-' + tab }))

import AdminSidebar from '@/components/admin/AdminSidebar.vue'
import { useAuthStore } from '@/stores/auth'
import { useCardsStore } from '@/stores/cards'
import { useGameStore } from '@/stores/game'
import type { Account } from '@/api/client'
import { axeFindings } from '@/__tests__/axe'
import { allByRole, byRole, controlledBy, nameOf } from '@/__tests__/queries'

const TABS = [
  ...['game', 'cards', 'patterns', 'presets', 'winners-log'].map((tab) => `bingo-${tab}`),
  ...['affiliates', 'announcements', 'tea-rooms', 'raffles'].map((tab) => `teahouse-${tab}`),
  ...['yaoi', 'yuri'].map((tab) => `bookclub-${tab}`),
  ...['map', 'garapon', 'stamp-rally', 'ema', 'gpose', 'gil-lottery'].map((t) => `festival-${t}`),
  ...['carrd', 'fonts', 'forms', 'mcdf'].map((tab) => `atelier-${tab}`),
  ...['images', 'themes', 'users', 'settings', 'history', 'logs'].map((tab) => `system-${tab}`),
]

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
let router: Router
async function mountAs(user: Account): Promise<VueWrapper> {
  router = createRouter({
    history: createMemoryHistory(),
    routes: TABS.map((tab) => ({
      path: `/admin/${tab.replace('-', '/')}`,
      name: `admin-${tab}`,
      component: { template: '<p />' },
    })),
  })
  await router.push('/admin/bingo/game')
  const auth = useAuthStore()
  auth.user = user
  auth.isAdmin = user.isAdmin
  mounted = mount(AdminSidebar, {
    attachTo: document.body,
    global: { plugins: [router], stubs: { AppVersions: true } },
  })
  await flushPromises()
  return mounted
}

/**
 * A section's folding heading, found by its name, as a screen reader reads the sidebar: a
 * button that says whether it is expanded.
 */
function header(wrapper: VueWrapper, label: string) {
  return byRole(wrapper, 'button', { name: label })
}

/**
 * The section headings, in order: every control that folds a section of the sidebar, less the
 * navigation's own button for a phone, which the kit's stylesheet hides here.
 */
function headers(wrapper: VueWrapper) {
  return allByRole(wrapper, 'button').filter(
    (b) => b.attributes('aria-expanded') !== undefined && !nameOf(b).startsWith('Admin pages'),
  )
}

/** A section's items: the links, or the account's buttons, its heading controls. */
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
    localStorage.clear()
  })

  afterEach(() => {
    mounted?.unmount()
    mounted = undefined
  })

  it('shows every section for an admin, with the active section expanded', async () => {
    const wrapper = await mountAs(makeUser({ isAdmin: true }))
    // Bingo, Senpan Tea House, Festival, Atelier Yao, System, User Options.
    expect(headers(wrapper)).toHaveLength(6)
    // The page on screen is Bingo's game, so Bingo starts expanded.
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
    const wrapper = await mountAs(makeUser({ isAdmin: true }))
    expect(isExpanded(wrapper, 'Bingo')).toBe(true) // active section starts open

    await clickHeader(wrapper, 'System')

    // Independent accordion: System expands while the already-open Bingo stays
    // open, and no navigation happened - headers are pure toggles.
    expect(isExpanded(wrapper, 'System')).toBe(true)
    expect(isExpanded(wrapper, 'Bingo')).toBe(true)
    expect(router.currentRoute.value.path).toBe('/admin/bingo/game')
  })

  it('clicking an open section header again collapses it (no navigation)', async () => {
    const wrapper = await mountAs(makeUser({ isAdmin: true }))
    expect(isExpanded(wrapper, 'Bingo')).toBe(true)

    await clickHeader(wrapper, 'Bingo')

    expect(isExpanded(wrapper, 'Bingo')).toBe(false)
    expect(router.currentRoute.value.path).toBe('/admin/bingo/game')
  })

  it('leads to each page by a link, and marks the one on screen', async () => {
    const wrapper = await mountAs(makeUser({ isAdmin: true }))
    expect(
      items(wrapper, 'Bingo')
        .filter((link) => link.attributes('aria-current') === 'page')
        .map(nameOf),
    ).toEqual(['New Game'])

    await clickHeader(wrapper, 'System')
    const settings = items(wrapper, 'System').find((link) => nameOf(link) === 'Settings')!
    expect(settings.attributes('href')).toBe('/admin/system/settings')
    await settings.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('admin-system-settings')
    expect(settings.attributes('aria-current')).toBe('page')
  })

  it('opens the heading of a page reached some other way', async () => {
    const wrapper = await mountAs(makeUser({ isAdmin: true }))
    expect(isExpanded(wrapper, 'Festival')).toBe(false)
    await router.push('/admin/teahouse/raffles')
    await flushPromises()
    expect(isExpanded(wrapper, 'Festival')).toBe(true)
  })

  it('says when a game is running, and how many cards there are', async () => {
    const wrapper = await mountAs(makeUser({ isAdmin: true }))
    useGameStore().currentGame = { id: 1 } as never
    useCardsStore().cards = [{}, {}] as never
    await flushPromises()
    const names = items(wrapper, 'Bingo').map(nameOf)
    expect(names.slice(0, 2)).toEqual(['Current Game', 'Manage Cards (2)'])
  })

  it('asks the shell for the account’s dialogs, and to sign out', async () => {
    const wrapper = await mountAs(makeUser({}))
    await clickHeader(wrapper, 'User Options')
    for (const button of items(wrapper, 'User Options')) {
      await button.trigger('click')
    }
    expect(Object.keys(wrapper.emitted()).filter((name) => name !== 'click')).toEqual([
      'access-token',
      'change-password',
      'manage-passkeys',
      'logout',
    ])
  })

  it('hides sections the account cannot access any item in', async () => {
    // A non-admin with only the Manage Cards permission sees just the Bingo
    // section (and only its Cards item) - no empty Tea House / Atelier / System -
    // plus the always-present User Options section.
    const wrapper = await mountAs(makeUser({ permissions: ['bingo-cards'] }))
    expect(headers(wrapper).map(nameOf)).toEqual(['Bingo', 'User Options'])
    if (!isExpanded(wrapper, 'Bingo')) {
      await clickHeader(wrapper, 'Bingo')
    }
    expect(items(wrapper, 'Bingo').map(nameOf)).toEqual([expect.stringContaining('Manage Cards')])
  })

  it('has nothing axe flags for an admin, or for an account with one page', async () => {
    const admin = await mountAs(makeUser({ isAdmin: true }))
    expect(await axeFindings(admin.element)).toEqual([])
    admin.unmount()

    const staff = await mountAs(makeUser({ permissions: ['bingo-cards'] }))
    expect(await axeFindings(staff.element)).toEqual([])
  })
})
