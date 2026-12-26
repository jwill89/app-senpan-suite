import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { TeaRoom } from '@/api/client'

const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) })
const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))

import TeaRoomFormTab from '@/components/admin/TeaRoomFormTab.vue'
import { useTeaRoomsStore } from '@/stores/teaRooms'
import { axeFindings } from '@/__tests__/axe'
import { typeNumber } from '@/__tests__/kitControls'
import { allByRole, byRole, hasRole, nameOf } from '@/__tests__/queries'

const ROOM: TeaRoom = {
  id: 7,
  name: 'Jasmine Room',
  subtitle: '',
  roomOwner: 'Yao Shi',
  roomNumber: '12',
  costPerHalfHour: 100000,
  hashtags: '#cozy',
  description: '',
  seasonal: false,
  open: true,
  lockable: true,
  discounted: false,
  locked: false,
  lockedUntil: null,
  image: '',
  color: '#ff3131',
  sortOrder: 0,
  createdAt: null,
}

enableAutoUnmount(afterEach)

async function mountForm(): Promise<VueWrapper> {
  const wrapper = mount(TeaRoomFormTab, {
    global: {
      stubs: {
        ImagePicker: true,
        MarkdownEditor: { props: ['modelValue'], template: '<textarea :value="modelValue" />' },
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

beforeEach(() => {
  setActivePinia(createPinia())
  Object.values(api).forEach((fn) => fn.mockReset())
  api.GET.mockImplementation(async (path: string) =>
    path === '/tea-rooms/webhook' ? ok({ webhookUrl: '' }) : ok({ teaRooms: [] }),
  )
  api.POST.mockResolvedValue(ok(ROOM, 201))
  api.PUT.mockResolvedValue(ok(ROOM))
})

describe('TeaRoomFormTab', () => {
  it('keeps the groups every system’s form has, in their order', async () => {
    useTeaRoomsStore().newTeaRoomForm()
    const wrapper = await mountForm()
    expect(allByRole(wrapper, 'heading').map(nameOf)).toEqual([
      'New Tea Room',
      'Basics',
      'Price',
      'Status',
      'Lock',
      'Discord Post',
      'Preview',
    ])
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('says what is missing beside each field, then saves the room', async () => {
    useTeaRoomsStore().newTeaRoomForm()
    const wrapper = await mountForm()
    await press(wrapper, 'Save Tea Room')
    expect(api.POST).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Give the room a name.')
    expect(wrapper.text()).toContain('Give the room its number.')
    expect(await axeFindings(wrapper.element)).toEqual([])

    await byRole(wrapper, 'textbox', { name: /^Name/ }).setValue('Plum Room')
    await byRole(wrapper, 'textbox', { name: /^Room Number/ }).setValue('4')
    await typeNumber(byRole(wrapper, 'spinbutton', { name: 'Cost per Half Hour' }), '1500000')
    await press(wrapper, 'Save Tea Room')
    const [, init] = api.POST.mock.calls[0] as [string, { body: Record<string, unknown> }]
    expect(init.body).toMatchObject({
      name: 'Plum Room',
      roomNumber: '4',
      costPerHalfHour: 1500000,
      open: true,
      lockedUntil: null,
    })
    expect(wrapper.emitted('saved')).toHaveLength(1)
  })

  it('says what the discount comes to', async () => {
    useTeaRoomsStore().editTeaRoom(ROOM)
    const wrapper = await mountForm()
    expect(wrapper.text()).toContain(`Half price: ${(50000).toLocaleString()} gil per half hour.`)
  })

  it('asks when a locked room unlocks, and keeps the moment it had', async () => {
    const until = '2027-01-14T18:00:00Z'
    useTeaRoomsStore().editTeaRoom({ ...ROOM, locked: true, lockedUntil: until })
    const wrapper = await mountForm()
    expect(hasRole(wrapper, 'group', { name: 'Unlock At' })).toBe(true)
    await press(wrapper, 'Save Tea Room')
    const [, init] = api.PUT.mock.calls[0] as [string, { body: Record<string, unknown> }]
    expect(init.body).toMatchObject({ locked: true, lockedUntil: until })
  })

  it('has no unlock time to set for a room that isn’t locked', async () => {
    useTeaRoomsStore().editTeaRoom(ROOM)
    const wrapper = await mountForm()
    expect(hasRole(wrapper, 'group', { name: 'Unlock At' })).toBe(false)
    await byRole(wrapper, 'switch', { name: 'Locked' }).trigger('click')
    expect(hasRole(wrapper, 'group', { name: 'Unlock At' })).toBe(true)
  })

  it('goes back without saving', async () => {
    const store = useTeaRoomsStore()
    store.editTeaRoom(ROOM)
    const wrapper = await mountForm()
    await press(wrapper, 'Cancel')
    expect(wrapper.emitted('cancel')).toHaveLength(1)
    expect(store.teaRoomForm).toBeNull()
  })
})
