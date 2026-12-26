import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { HistoryEntry } from '@/api/client'

const ok = (data: unknown) => ({ data, response: new Response(null) })
const api = vi.hoisted(() => ({ GET: vi.fn() }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))

import HistoryTab from '@/components/admin/HistoryTab.vue'
import { useHistoryStore } from '@/stores/history'

const entry = (over: Partial<HistoryEntry>): HistoryEntry => ({
  id: 1,
  at: '2026-12-24T18:00:00Z',
  by: 'mai',
  byToken: false,
  action: 'account-changed',
  subject: 'aria',
  changes: [],
  ...over,
})

const page = (entries: HistoryEntry[], number = 1, total = entries.length) => ({
  entries,
  total,
  page: number,
  perPage: 50,
})

beforeEach(() => {
  setActivePinia(createPinia())
  api.GET.mockReset()
})

describe('history', () => {
  it('reads the page asked for, and the open one again', async () => {
    const history = useHistoryStore()
    api.GET.mockResolvedValue(ok(page([entry({})], 2, 120)))
    await history.load(2)
    expect([history.page, history.total]).toEqual([2, 120])
    await history.load()
    expect(api.GET.mock.calls.map(([, init]) => init.params.query.page)).toEqual([2, 2])
  })

  it('says who changed what, and what it was', async () => {
    api.GET.mockResolvedValue(
      ok(
        page([
          entry({
            id: 3,
            byToken: true,
            changes: [{ field: 'isAdmin', before: 'no', after: 'yes' }],
          }),
          entry({
            id: 2,
            action: 'settings-changed',
            subject: '',
            changes: [{ field: 'bingoJoinPrompt', before: '', after: 'Hello' }],
          }),
          entry({ id: 1, by: '', action: 'account-made' }),
        ]),
      ),
    )
    await useHistoryStore().load()
    const rows = mount(HistoryTab, { global: { stubs: { 'font-awesome-icon': true } } })
      .findAll('tbody tr')
      .map((row) => row.text().replace(/\s+/g, ' '))
    expect(rows[0]).toContain('mai with an access token')
    expect(rows[0]).toContain('Changed an account: aria')
    expect(rows[0]).toContain('Admin: no to yes')
    expect(rows[1]).toContain('Bingo join prompt: nothing to Hello')
    expect(rows[2]).toContain('Server command line')
  })
})
