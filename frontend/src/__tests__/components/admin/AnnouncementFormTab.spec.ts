import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) })
const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))

import AnnouncementFormTab from '@/components/admin/AnnouncementFormTab.vue'
import { useAnnouncementsStore } from '@/stores/announcements'
import { axeFindings } from '@/__tests__/axe'
import { choose } from '@/__tests__/kitControls'
import { allByRole, byRole, nameOf } from '@/__tests__/queries'

const TYPE = { id: 2, name: 'Events Channel', webhookUrl: '', sortOrder: 0, createdAt: null }

enableAutoUnmount(afterEach)

async function mountForm(): Promise<VueWrapper> {
  const wrapper = mount(AnnouncementFormTab, {
    global: {
      stubs: {
        EmojiPickerModal: {
          emits: ['select', 'close'],
          template: '<button type="button" @click="$emit(\'select\', \'🍵\')">Tea</button>',
        },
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

/** Fills in what every announcement needs. */
function fill(): void {
  const store = useAnnouncementsStore()
  store.form.title = 'Tea Social'
  store.form.typeId = TYPE.id
  store.form.details = 'Come by.'
  store.form.timezone = 'Asia/Tokyo'
}

function sent(): Record<string, unknown> {
  const call = api.POST.mock.calls.find((c) => c[0] === '/announcements')
  return (call![1] as { body: Record<string, unknown> }).body
}

beforeEach(async () => {
  setActivePinia(createPinia())
  Object.values(api).forEach((fn) => fn.mockReset())
  api.GET.mockImplementation(async (path: string) => {
    switch (path) {
      case '/announcement-types':
        return ok({ types: [TYPE] })
      case '/announcement-roles':
        return ok({ roles: [{ id: 5, name: 'Event Crew', roleId: '123' }] })
      default:
        return ok({ announcements: [] })
    }
  })
  api.POST.mockResolvedValue(ok({}, 201))
  await useAnnouncementsStore().loadTypes()
  await useAnnouncementsStore().loadRoles()
})

describe('AnnouncementFormTab', () => {
  it('keeps the groups every system’s form has, in their order', async () => {
    const wrapper = await mountForm()
    expect(allByRole(wrapper, 'heading').map(nameOf)).toEqual([
      'New Announcement',
      'Basics',
      'Event',
      'Schedule',
      'Discord Post',
      'Preview',
    ])
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('says what is missing beside each field, then saves the announcement', async () => {
    const wrapper = await mountForm()
    await press(wrapper, 'Save Announcement')
    expect(api.POST).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Give the announcement a title.')
    expect(wrapper.text()).toContain('Pick the type it is posted as.')
    expect(wrapper.text()).toContain('Say what it is about.')
    expect(await axeFindings(wrapper.element)).toEqual([])

    await byRole(wrapper, 'textbox', { name: /^Title/ }).setValue('Tea Social')
    await choose(byRole(wrapper, 'combobox', { name: /^Type/ }), 'Events Channel')
    useAnnouncementsStore().form.details = 'Come by.'
    await choose(byRole(wrapper, 'combobox', { name: 'Tag a Role' }), '@Event Crew')
    await press(wrapper, 'Save Announcement')
    expect(sent()).toMatchObject({
      title: 'Tea Social',
      typeId: 2,
      mention: 'role:5',
      scheduleKind: '',
    })
    expect(wrapper.emitted('saved')).toHaveLength(1)
  })

  it('asks for the days of a weekly post, and sends every one picked', async () => {
    fill()
    const wrapper = await mountForm()
    await press(wrapper, 'Weekly')
    await press(wrapper, 'Save Announcement')
    expect(wrapper.text()).toContain('Pick the day.')
    expect(await axeFindings(wrapper.element)).toEqual([])

    await press(wrapper, 'Sat')
    await press(wrapper, 'Fri')
    await press(wrapper, 'Save Announcement')
    expect(sent()).toMatchObject({
      scheduleKind: 'weekly',
      scheduleWeekdays: '5,6',
      scheduleMinutes: 19 * 60,
    })
  })

  it('posts a monthly one on a single day of one week', async () => {
    fill()
    const wrapper = await mountForm()
    await press(wrapper, 'Monthly')
    await choose(byRole(wrapper, 'combobox', { name: 'Week' }), 'Last')
    await choose(byRole(wrapper, 'combobox', { name: /^Weekday/ }), 'Sun')
    await press(wrapper, 'Save Announcement')
    expect(sent()).toMatchObject({
      scheduleKind: 'monthly',
      scheduleWeekOfMonth: -1,
      scheduleWeekdays: '0',
    })
  })

  it('asks when a one-time post goes out, on the clock of the zone it names', async () => {
    fill()
    const store = useAnnouncementsStore()
    const wrapper = await mountForm()
    await press(wrapper, 'Once')
    await press(wrapper, 'Save Announcement')
    expect(wrapper.text()).toContain('Set when it posts.')

    store.form.onceLocal = '2027-03-20T18:00'
    await flushPromises()
    const posts = byRole(wrapper, 'group', { name: /^Posts At/ })
    expect(posts.text()).toContain('GMT+9')
    // The time stays as typed when the zone changes.
    store.form.timezone = 'UTC'
    await flushPromises()
    await press(wrapper, 'Save Announcement')
    expect(sent()).toMatchObject({ onceLocal: '2027-03-20T18:00', timezone: 'UTC' })
  })

  it('moves an event’s dates only when it has a start', async () => {
    const store = useAnnouncementsStore()
    const wrapper = await mountForm()
    const moves = () => byRole(wrapper, 'switch', { name: 'Dynamic Dates' })
    expect(moves().attributes('disabled')).toBeDefined()
    store.form.startLocal = '2027-03-20T19:00'
    await flushPromises()
    expect(moves().attributes('disabled')).toBeUndefined()
  })

  it('flags a button its post couldn’t hold, instead of dropping it', async () => {
    fill()
    const wrapper = await mountForm()
    await press(wrapper, 'Add Button')
    // An empty row is no button, and saves as none.
    const row = byRole(wrapper, 'group', { name: 'Button 1' })
    await byRole(row, 'textbox', { name: 'Words' }).setValue('Sign up')
    await byRole(row, 'textbox', { name: 'Link' }).setValue('example.com')
    await press(wrapper, 'Save Announcement')
    expect(wrapper.text()).toContain('Give each one its words and a whole link')
    expect(api.POST).not.toHaveBeenCalled()
    expect(await axeFindings(wrapper.element)).toEqual([])

    await byRole(row, 'textbox', { name: 'Link' }).setValue('https://example.com')
    await byRole(row, 'button', { name: 'Pick an emoji' }).trigger('click')
    await press(wrapper, 'Tea')
    await press(wrapper, 'Save Announcement')
    expect(sent().buttons).toEqual([{ label: 'Sign up', emoji: '🍵', url: 'https://example.com' }])
  })

  it('holds as many buttons as a Discord post does', async () => {
    const wrapper = await mountForm()
    for (let i = 0; i < 5; i++) {
      await press(wrapper, 'Add Button')
    }
    const add = byRole(wrapper, 'button', { name: 'Add Button' })
    expect(add.attributes('disabled')).toBeDefined()
    await press(wrapper, 'Remove button 5')
    expect(useAnnouncementsStore().form.buttons).toHaveLength(4)
    expect(add.attributes('disabled')).toBeUndefined()
  })
})
