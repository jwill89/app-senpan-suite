import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { FormResponses } from '@/api/client'

// The table reads through the API client; only its calls are faked (unwrap is the real one).
const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) })
const api = vi.hoisted(() => ({ GET: vi.fn(), DELETE: vi.fn() }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))

import FormResponsesTable from '@/components/admin/FormResponsesTable.vue'
import { useFormsStore } from '@/stores/forms'
import { useUiStore } from '@/stores/ui'
import { axeFindings } from '@/__tests__/axe'
import { formDetail, formResponses } from '@/__tests__/formFixtures'

let responses: FormResponses = formResponses()

function serve(): void {
  api.GET.mockImplementation((path: string) => {
    switch (path) {
      case '/forms/{id}':
        return Promise.resolve(ok(formDetail({ responses: responses.responses?.length ?? 0 })))
      case '/forms/{id}/responses':
        return Promise.resolve(ok(responses))
      default:
        return Promise.reject(new Error(`unexpected GET ${path}`))
    }
  })
}

async function mountTable(): Promise<VueWrapper> {
  await useFormsStore().openForm(3)
  const wrapper = mount(FormResponsesTable, { attachTo: document.body })
  await flushPromises()
  return wrapper
}

const byText = (w: VueWrapper, text: string) => {
  const found = w.findAll('button').find((b) => b.text().includes(text))
  if (!found) {
    throw new Error(`no button "${text}"`)
  }
  return found
}
const headers = (w: VueWrapper) => w.findAll('th').map((th) => th.text())

describe('FormResponsesTable', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    responses = formResponses()
    serve()
  })

  it('lists the responses newest first, a column per question', async () => {
    const wrapper = await mountTable()
    expect(headers(wrapper)).toEqual(
      expect.arrayContaining(['Submitted', 'Have you commissioned us before?', 'Who drew it?']),
    )
    expect(headers(wrapper).some((h) => h.includes('Budget'))).toBe(false)
    const rows = wrapper.findAll('tbody tr')
    expect(rows).toHaveLength(2)
    expect(rows[0]!.text()).toContain('No')
    expect(rows[1]!.text()).toContain('Yao Shi')
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })

  it('shows a removed question’s column behind its switch', async () => {
    const wrapper = await mountTable()
    await wrapper.find('.data-table-toolbar input[type="checkbox"]').setValue(true)
    expect(headers(wrapper)).toContain('(removed) Budget')
    expect(wrapper.findAll('tbody tr')[1]!.text()).toContain('500,000')
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })

  it('searches the answers', async () => {
    const wrapper = await mountTable()
    await wrapper.find('input[type="search"], input[aria-label="Search responses"]').setValue('yao')
    expect(wrapper.findAll('tbody tr')).toHaveLength(1)
    expect(wrapper.find('tbody').text()).toContain('Yao Shi')
    wrapper.unmount()
  })

  it('opens a whole response, by section, and deletes it', async () => {
    const wrapper = await mountTable()
    await wrapper.findAll('button[aria-label="View this response"]')[1]!.trigger('click')
    const dialog = wrapper.find('[role="dialog"]')
    expect(dialog.text()).toContain('Answered revision 1 of the questions.')
    const sections = dialog.findAll('.form-response-section')
    expect(sections.map((s) => s.find('h4').text())).toEqual(['About You', 'Section 2'])
    expect(sections[0]!.find('dl').text()).toContain('Yao Shi')
    expect(sections[1]!.find('dl').text()).toContain('(removed) Budget')
    expect(await axeFindings(wrapper.element)).toEqual([])

    vi.spyOn(useUiStore(), 'confirm').mockResolvedValue(true)
    api.DELETE.mockResolvedValueOnce(ok(null, 204))
    responses = { ...responses, responses: responses.responses!.slice(0, 1) }
    await byText(wrapper, 'Delete Response').trigger('click')
    await flushPromises()
    expect(api.DELETE).toHaveBeenCalledWith('/forms/{id}/responses/{responseId}', {
      params: { path: { id: 3, responseId: 1 } },
    })
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    expect(wrapper.findAll('tbody tr')).toHaveLength(1)
    wrapper.unmount()
  })

  it('says when a response left a question unanswered', async () => {
    const wrapper = await mountTable()
    await wrapper.findAll('button[aria-label="View this response"]')[0]!.trigger('click')
    const dialog = wrapper.find('[role="dialog"]')
    expect(dialog.text()).toContain('No answer')
    // A removed question it never answered isn't listed.
    expect(dialog.text()).not.toContain('Budget')
    wrapper.unmount()
  })

  it('deletes the selected responses', async () => {
    const wrapper = await mountTable()
    const remove = byText(wrapper, 'Delete Selected')
    expect(remove.attributes('disabled')).toBeDefined()
    await wrapper.findAll('tbody input[type="checkbox"]')[0]!.setValue(true)
    expect(byText(wrapper, 'Delete Selected').text()).toContain('(1)')

    vi.spyOn(useUiStore(), 'confirm').mockResolvedValue(true)
    api.DELETE.mockResolvedValueOnce(ok(null, 204))
    responses = { ...responses, responses: responses.responses!.slice(1) }
    await byText(wrapper, 'Delete Selected').trigger('click')
    await flushPromises()
    expect(api.DELETE).toHaveBeenCalledWith('/forms/{id}/responses/{responseId}', {
      params: { path: { id: 3, responseId: 2 } },
    })
    expect(byText(wrapper, 'Delete Selected').attributes('disabled')).toBeDefined()
    wrapper.unmount()
  })

  it('exports both ways', async () => {
    const wrapper = await mountTable()
    const exportResponses = vi.spyOn(useFormsStore(), 'exportResponses').mockResolvedValue()
    await byText(wrapper, 'Export CSV').trigger('click')
    await byText(wrapper, 'Export Excel').trigger('click')
    expect(exportResponses.mock.calls).toEqual([['csv'], ['xlsx']])
    wrapper.unmount()
  })

  it('says when there are none yet, with nothing to export or delete', async () => {
    responses = { columns: formResponses().columns, responses: [] }
    const wrapper = await mountTable()
    expect(wrapper.text()).toContain('No responses yet.')
    expect(byText(wrapper, 'Export CSV').attributes('disabled')).toBeDefined()
    expect(byText(wrapper, 'Delete All').attributes('disabled')).toBeDefined()
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })
})
