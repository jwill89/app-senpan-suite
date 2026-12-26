import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import RecordActions from '@/components/common/ui/RecordActions.vue'
import RecordList from '@/components/common/ui/RecordList.vue'
import { standingOf, type AdminRecord } from '@/lib/records'
import { useUiStore } from '@/stores/ui'
import { axeFindings } from '@/__tests__/axe'
import { memoryRouter } from '@/__tests__/memoryRouter'
import { allByRole, byRole, hasRole, nameOf } from '@/__tests__/queries'

enableAutoUnmount(afterEach)
beforeEach(() => {
  setActivePinia(createPinia())
})

const record = (over: Partial<AdminRecord> = {}): AdminRecord => ({
  id: 1,
  title: 'Lantern Walk',
  status: 'open',
  availableFrom: null,
  availableTo: null,
  ...over,
})

const router = memoryRouter('walks')

function mountList(records: AdminRecord[], props: Record<string, unknown> = {}) {
  return mount(RecordList, {
    props: {
      title: 'Walks',
      icon: ['fad', 'ticket'],
      noun: 'walks',
      newLabel: 'New Walk',
      records,
      ...props,
    },
    slots: { actions: '<button type="button">Act on it</button>' },
    global: { plugins: [router] },
    attachTo: document.body,
  })
}

describe('where an item stands', () => {
  it.each([
    ['open', {}],
    ['closed', { status: 'closed', availableTo: '2020-01-01T00:00:00Z' }],
    ['scheduled', { availableFrom: '2999-01-01T00:00:00Z' }],
    ['passed', { availableTo: '2020-01-01T00:00:00Z' }],
    ['draft', { status: 'draft', refusal: 'draft' }],
    ['full', { refusal: 'full' }],
    ['published', { status: 'published', availableTo: '2020-01-01T00:00:00Z' }],
  ])('is %s', (standing, over) => {
    expect(standingOf(record(over))).toBe(standing)
  })
})

describe('RecordList', () => {
  it('parts the current items from the closed ones, and searches both at once', async () => {
    const wrapper = mountList([
      record(),
      record({ id: 2, title: 'Moon Walk' }),
      record({ id: 3, title: 'Lantern Walk, last year', status: 'closed' }),
    ])
    const current = byRole(wrapper, 'table', { name: 'Current walks' })
    const closed = byRole(wrapper, 'table', { name: 'Closed walks' })
    expect(current.text()).toContain('Moon Walk')
    expect(closed.text()).toContain('last year')
    expect(await axeFindings(wrapper.element)).toEqual([])

    await byRole(wrapper, 'searchbox', { name: 'Search walks' }).setValue('moon')
    expect(current.text()).toContain('Moon Walk')
    expect(current.text()).not.toContain('Lantern Walk')
    expect(closed.text()).toContain('No closed walks match the search')
  })

  it('opens an item by its title, and starts a new one', async () => {
    const wrapper = mountList([record()])
    await byRole(wrapper, 'button', { name: 'Lantern Walk' }).trigger('click')
    expect(wrapper.emitted('open')?.[0]).toEqual([record()])
    await byRole(wrapper, 'button', { name: 'New Walk' }).trigger('click')
    expect(wrapper.emitted('new')).toHaveLength(1)
  })

  it('says so where there is nothing, and offers no search of it', async () => {
    const wrapper = mountList([])
    expect(wrapper.text()).toContain('No current walks')
    expect(wrapper.text()).toContain('No closed walks yet')
    expect(hasRole(wrapper, 'searchbox')).toBe(false)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('shows when an item runs, each day and time whole', () => {
    const wrapper = mountList([
      record({ availableFrom: '2027-02-01T12:00:00', availableTo: '2027-02-14T12:00:00' }),
      record({ id: 2, title: 'Moon Walk' }),
    ])
    const text = byRole(wrapper, 'table', { name: 'Current walks' }).text()
    expect(text).toMatch(/Feb 1, 2027, \d+:00 [AP]M - Feb 14, 2027, \d+:00 [AP]M/)
    expect(text).toContain('Always open')
  })

  it('shows when an item was made, where its system has no dates', () => {
    const made = record({ createdAt: '2027-02-01T12:00:00Z' })
    const current = byRole(mountList([made], { undated: true }), 'table', { name: 'Current walks' })
    expect(allByRole(current, 'columnheader').map(nameOf)).toContain('Created')
    expect(allByRole(current, 'columnheader').map(nameOf)).not.toContain('Dates')
    expect(current.text()).toContain('Feb 1, 2027')
  })

  it('copies the link to the public list, where there is one', async () => {
    const copy = vi.spyOn(useUiStore(), 'copyToClipboard').mockImplementation(() => undefined)
    expect(hasRole(mountList([]), 'button', { name: 'Copy Link' })).toBe(false)
    const wrapper = mountList([], { page: { name: 'walks' } })
    await byRole(wrapper, 'button', { name: 'Copy Link' }).trigger('click')
    expect(copy).toHaveBeenCalledWith(`${window.location.origin}/walks`, 'Link copied')
  })
})

describe('RecordActions', () => {
  function mountActions(props: Record<string, unknown> = {}) {
    return mount(RecordActions, {
      props: { record: record(), ...props },
      slots: { default: '<button type="button">Its own</button>' },
      global: { plugins: [router] },
      attachTo: document.body,
    })
  }

  it('keeps one order, the system’s own first', () => {
    expect(allByRole(mountActions({ page: { name: 'walks' } }), 'button').map(nameOf)).toEqual([
      'Its own',
      'Edit',
      'Duplicate',
      'Copy Link',
      'Close',
      'Delete',
    ])
  })

  it('leaves out Edit on a closed item, and offers to reopen it', async () => {
    const wrapper = mountActions({ record: record({ status: 'closed' }) })
    expect(allByRole(wrapper, 'button').map(nameOf)).toEqual([
      'Its own',
      'Duplicate',
      'Reopen',
      'Delete',
    ])
    await byRole(wrapper, 'button', { name: 'Reopen' }).trigger('click')
    expect(wrapper.emitted('setClosed')).toEqual([[false]])
  })

  it('leaves out Edit where the page is the one it is edited on, its link the server’s', async () => {
    const wrapper = mountActions({ editedHere: true, linkLabel: 'Make Link' })
    expect(allByRole(wrapper, 'button').map(nameOf)).toEqual([
      'Its own',
      'Duplicate',
      'Make Link',
      'Close',
      'Delete',
    ])
    await byRole(wrapper, 'button', { name: 'Make Link' }).trigger('click')
    expect(wrapper.emitted('link')).toHaveLength(1)
  })

  it('names the item on each button of a row, and passes each press on', async () => {
    const wrapper = mountActions({ row: true })
    for (const [name, event] of [
      ['Edit Lantern Walk', 'edit'],
      ['Duplicate Lantern Walk', 'duplicate'],
      ['Close Lantern Walk', 'setClosed'],
      ['Delete Lantern Walk', 'delete'],
    ] as const) {
      const button = byRole(wrapper, 'button', { name })
      // A pointer reads what the icon means too.
      expect(button.attributes('title')).toBe(name)
      await button.trigger('click')
      expect(wrapper.emitted(event)).toHaveLength(1)
    }
    expect(await axeFindings(wrapper.element)).toEqual([])
  })
})
