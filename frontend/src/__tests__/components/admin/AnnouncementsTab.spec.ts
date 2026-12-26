import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { Announcement } from '@/api/client'

const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) })
const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))

import AnnouncementsTab from '@/components/admin/AnnouncementsTab.vue'
import { useAnnouncementsStore } from '@/stores/announcements'
import { axeFindings } from '@/__tests__/axe'
import { byRole, hasRole } from '@/__tests__/queries'

const announcement = (over: Partial<Announcement> = {}): Announcement =>
  ({
    id: 1,
    typeId: 2,
    title: 'Tea Social',
    details: 'Come by.',
    image: '',
    thumbnail: '',
    color: '#ff3131',
    location: '',
    mention: '',
    buttons: [],
    timezone: 'Asia/Tokyo',
    startLocal: '2027-03-20T19:00',
    endLocal: '2027-03-20T22:30',
    startAt: '2027-03-20T10:00:00Z',
    endAt: '2027-03-20T13:30:00Z',
    startFormat: 'F',
    endFormat: 't',
    dynamicDates: false,
    scheduleKind: 'weekly',
    onceLocal: '',
    scheduleMinutes: 1140,
    scheduleWeekdays: '6',
    scheduleWeekOfMonth: 0,
    nextPostAt: '2027-03-20T10:00:00Z',
    ...over,
  }) as Announcement

enableAutoUnmount(afterEach)

async function open(): Promise<VueWrapper> {
  const wrapper = mount(AnnouncementsTab, {
    global: {
      stubs: {
        AnnouncementFormTab: {
          emits: ['saved', 'cancel'],
          template: '<button type="button" @click="$emit(\'cancel\')">Leave the form</button>',
        },
      },
    },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

async function press(wrapper: VueWrapper, name: string): Promise<void> {
  await byRole(wrapper, 'button', { name }).trigger('click')
  await flushPromises()
}

beforeEach(async () => {
  setActivePinia(createPinia())
  Object.values(api).forEach((fn) => fn.mockReset())
  api.GET.mockImplementation(async (path: string) => {
    switch (path) {
      case '/announcement-types':
        return ok({ types: [{ id: 2, name: 'Events Channel', webhookUrl: '' }] })
      case '/announcement-roles':
        return ok({ roles: [] })
      default:
        return ok({ announcements: [announcement()] })
    }
  })
  api.POST.mockResolvedValue(ok({}, 201))
  const store = useAnnouncementsStore()
  await Promise.all([store.loadAnnouncements(), store.loadTypes(), store.loadRoles()])
})

describe('AnnouncementsTab', () => {
  it('shows an announcement’s times on its own zone’s clock, and when it posts next', async () => {
    const wrapper = await open()
    const text = wrapper.text().replace(/\s+/g, ' ')
    expect(text).toMatch(/Mar 20, 2027, 7:00 PM - Mar 20, 2027, 10:30 PM \(Asia\/Tokyo\)/)
    expect(text).toMatch(/Weekly - next Mar 20, 2027, 7:00 PM/)
  })

  it('opens the form for an announcement, and comes back to the list', async () => {
    const wrapper = await open()
    await press(wrapper, 'Edit Tea Social')
    expect(useAnnouncementsStore().form.title).toBe('Tea Social')
    await press(wrapper, 'Leave the form')
    expect(hasRole(wrapper, 'button', { name: 'New Announcement' })).toBe(true)
  })

  it('adds a type from its own form, then goes back to the types', async () => {
    const wrapper = await open()
    await press(wrapper, 'Manage Types')
    await press(wrapper, 'New Type')
    await press(wrapper, 'Save Type')
    expect(wrapper.text()).toContain('Give the type a name.')
    expect(await axeFindings(wrapper.element)).toEqual([])
    await byRole(wrapper, 'textbox', { name: /^Name/ }).setValue('Lantern Channel')
    await press(wrapper, 'Save Type')
    const call = api.POST.mock.calls.find((c) => c[0] === '/announcement-types')
    expect(call![1]).toMatchObject({ body: { name: 'Lantern Channel', webhookUrl: '' } })
    expect(hasRole(wrapper, 'button', { name: 'New Type' })).toBe(true)
  })

  it('takes only a number for a role’s Discord ID', async () => {
    const wrapper = await open()
    await press(wrapper, 'Manage Roles')
    await press(wrapper, 'New Role')
    await byRole(wrapper, 'textbox', { name: /^Name/ }).setValue('Event Crew')
    await byRole(wrapper, 'textbox', { name: /^Discord Role ID/ }).setValue('@crew')
    await press(wrapper, 'Save Role')
    expect(wrapper.text()).toContain('Give its Discord ID, digits only.')
    expect(api.POST).not.toHaveBeenCalled()
    await byRole(wrapper, 'textbox', { name: /^Discord Role ID/ }).setValue('123456')
    await press(wrapper, 'Save Role')
    const call = api.POST.mock.calls.find((c) => c[0] === '/announcement-roles')
    expect(call![1]).toMatchObject({ body: { name: 'Event Crew', roleId: '123456' } })
  })
})
