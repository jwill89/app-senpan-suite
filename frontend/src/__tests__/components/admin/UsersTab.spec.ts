import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest'
import {
  DOMWrapper,
  enableAutoUnmount,
  flushPromises,
  mount,
  type VueWrapper,
} from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { User } from '@/api/client'

// The tab reads through the API client; only its calls are faked (unwrap is the real one).
const ok = (data: unknown) => ({ data, response: new Response(null, { status: 200 }) })
const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), DELETE: vi.fn() }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))

import UsersTab from '@/components/admin/UsersTab.vue'
import { useAuthStore } from '@/stores/auth'
import { axeFindings } from '@/__tests__/axe'
import { allByRole, byRole, byText, closestRole, nameOf } from '@/__tests__/queries'

enableAutoUnmount(afterEach)

function user(overrides: Partial<User>): User {
  return {
    id: 1,
    username: 'someone',
    isAdmin: false,
    isActive: true,
    permissions: [],
    createdAt: '2026-11-09T10:00:00Z',
    lastLoginAt: null,
    hasPassword: true,
    owner: false,
    discord: null,
    ...overrides,
  }
}

const owner = user({ id: 1, username: 'mochi', isAdmin: true, owner: true })
const otherAdmin = user({ id: 2, username: 'kiri', isAdmin: true })
const staff = user({ id: 3, username: 'sora', permissions: ['bingo-cards'] })

/** Mounts the tab signed in as `me`, with the three accounts listed. */
async function mountAs(me: User): Promise<VueWrapper> {
  useAuthStore().user = me
  const wrapper = mount(UsersTab, { attachTo: document.body })
  await flushPromises()
  return wrapper
}

/** The table row naming username. */
const row = (wrapper: VueWrapper, username: string) =>
  closestRole(wrapper, byText(wrapper, username), 'row')

/** The names of the buttons in a row, as a screen reader announces them. */
const buttons = (tr: DOMWrapper<Element>) => allByRole(tr, 'button').map(nameOf)

/** The account editor, found in the page: the component kit draws a dialog in a portal. */
const editor = () => byRole(new DOMWrapper(document.body), 'dialog', { name: 'Edit user' })

/** Whether the editor's Account active and Administrator boxes can be changed. */
function accountBoxesDisabled(): boolean[] {
  return ['Account active', /^Administrator/].map((name) => {
    // A checkbox today; the component kit may draw it as a switch.
    const box = byRole(editor(), ['checkbox', 'switch'], { name })
    return box.attributes('disabled') !== undefined || box.attributes('aria-disabled') === 'true'
  })
}

beforeEach(() => {
  setActivePinia(createPinia())
  Object.values(api).forEach((fn) => fn.mockReset())
  api.GET.mockImplementation(async (path: string) =>
    ok(path === '/config' ? { discordSignIn: true } : { users: [owner, otherAdmin, staff] }),
  )
})

describe('the Users tab', () => {
  it("offers no way to change or delete an owner, nor another admin a link to the owner's Discord", async () => {
    const wrapper = await mountAs(otherAdmin)
    const tr = row(wrapper, 'mochi')
    expect(tr.text()).toContain('Owner account')
    expect(tr.text()).toContain('Owner')
    expect(buttons(tr)).toEqual([])
    expect(buttons(row(wrapper, 'sora'))).toEqual(['Discord', 'Edit', 'Delete'])
  })

  it('lets an owner link its own Discord account', async () => {
    const wrapper = await mountAs(owner)
    expect(buttons(row(wrapper, 'mochi'))).toEqual(['Discord'])
  })

  it("doesn't offer an admin to delete, deactivate or demote its own account", async () => {
    const wrapper = await mountAs(otherAdmin)
    const tr = row(wrapper, 'kiri')
    expect(buttons(tr)).toEqual(['Discord', 'Edit'])

    await byRole(tr, 'button', { name: 'Edit' }).trigger('click')
    await flushPromises()
    expect(accountBoxesDisabled()).toEqual([true, true])
    expect(editor().text()).toContain("another admin can deactivate or demote it, but you can't")
  })

  it("leaves another admin's account open to change", async () => {
    const wrapper = await mountAs(owner)
    const tr = row(wrapper, 'kiri')
    expect(buttons(tr)).toEqual(['Discord', 'Edit', 'Delete'])
    await byRole(tr, 'button', { name: 'Edit' }).trigger('click')
    await flushPromises()
    expect(accountBoxesDisabled()).toEqual([false, false])
  })

  it('has nothing axe flags', async () => {
    const wrapper = await mountAs(otherAdmin)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })
})
