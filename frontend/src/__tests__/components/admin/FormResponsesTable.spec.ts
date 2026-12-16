import { describe, it, expect, beforeEach, vi } from 'vitest'
import { DOMWrapper, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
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
import { allByRole, byRole, hasRole, nameOf } from '@/__tests__/queries'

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

type Scope = VueWrapper | DOMWrapper<Element>

/** The page the table is in: the component kit draws a dialog outside it, in a portal. */
const page = () => new DOMWrapper(document.body)

const button = (w: Scope, name: string | RegExp) => byRole(w, 'button', { name })

/** The columns, as their headers are named. */
const headers = (w: Scope) => allByRole(w, 'columnheader').map(nameOf)

/** The rows of responses: the table's rows of cells, not its header row. */
const responseRows = (w: Scope) =>
  allByRole(w, 'row').filter((r) => hasRole(r, ['cell', 'gridcell']))

/** The response dialog. */
const responseDialog = () => byRole(page(), 'dialog', { name: 'A response' })

/**
 * A response's answers by section, as a screen reader reads down the dialog: each section's
 * heading, then the questions and answers (terms and definitions) under it.
 */
function answersBySection(dialog: DOMWrapper<Element>): Record<string, string> {
  const sections = allByRole(dialog, 'heading', { level: 4 }).map((h) => h.element)
  const headings = allByRole(dialog, 'heading').map((h) => h.element)
  const out: Record<string, string> = {}
  let current: string | undefined
  for (const el of allByRole(dialog, ['heading', 'term', 'definition'])) {
    if (sections.includes(el.element)) {
      current = nameOf(el)
      out[current] = ''
    } else if (current !== undefined && !headings.includes(el.element)) {
      out[current] = `${out[current] ?? ''} ${el.text()}`.trim()
    }
  }
  return out
}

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
    const rows = responseRows(wrapper)
    expect(rows).toHaveLength(2)
    expect(rows[0]!.text()).toContain('No')
    expect(rows[1]!.text()).toContain('Yao Shi')
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })

  it('shows a removed question’s column behind its switch', async () => {
    const wrapper = await mountTable()
    // A checkbox today; the component kit may draw it as a switch.
    await byRole(wrapper, ['checkbox', 'switch'], { name: 'Show removed questions' }).trigger(
      'click',
    )
    expect(headers(wrapper)).toContain('(removed) Budget')
    expect(responseRows(wrapper)[1]!.text()).toContain('500,000')
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })

  it('searches the answers', async () => {
    const wrapper = await mountTable()
    await byRole(wrapper, ['searchbox', 'textbox'], { name: 'Search responses' }).setValue('yao')
    expect(responseRows(wrapper)).toHaveLength(1)
    expect(responseRows(wrapper)[0]!.text()).toContain('Yao Shi')
    wrapper.unmount()
  })

  it('opens a whole response, by section, and deletes it', async () => {
    const wrapper = await mountTable()
    await allByRole(wrapper, 'button', { name: 'View this response' })[1]!.trigger('click')
    const dialog = responseDialog()
    expect(dialog.text()).toContain('Answered revision 1 of the questions.')
    const sections = answersBySection(dialog)
    expect(Object.keys(sections)).toEqual(['About You', 'Section 2'])
    expect(sections['About You']).toContain('Yao Shi')
    expect(sections['Section 2']).toContain('(removed) Budget')
    expect(await axeFindings(wrapper.element)).toEqual([])

    vi.spyOn(useUiStore(), 'confirm').mockResolvedValue(true)
    api.DELETE.mockResolvedValueOnce(ok(null, 204))
    responses = { ...responses, responses: responses.responses!.slice(0, 1) }
    await button(dialog, 'Delete Response').trigger('click')
    await flushPromises()
    expect(api.DELETE).toHaveBeenCalledWith('/forms/{id}/responses/{responseId}', {
      params: { path: { id: 3, responseId: 1 } },
    })
    expect(hasRole(page(), 'dialog')).toBe(false)
    expect(responseRows(wrapper)).toHaveLength(1)
    wrapper.unmount()
  })

  it('says when a response left a question unanswered', async () => {
    const wrapper = await mountTable()
    await allByRole(wrapper, 'button', { name: 'View this response' })[0]!.trigger('click')
    const dialog = responseDialog()
    expect(dialog.text()).toContain('No answer')
    // A removed question it never answered isn't listed.
    expect(dialog.text()).not.toContain('Budget')
    wrapper.unmount()
  })

  it('deletes the selected responses', async () => {
    const wrapper = await mountTable()
    const remove = button(wrapper, /^Delete Selected/)
    expect(remove.attributes('disabled')).toBeDefined()
    await byRole(responseRows(wrapper)[0]!, 'checkbox').trigger('click')
    expect(button(wrapper, /^Delete Selected/).text()).toContain('(1)')

    vi.spyOn(useUiStore(), 'confirm').mockResolvedValue(true)
    api.DELETE.mockResolvedValueOnce(ok(null, 204))
    responses = { ...responses, responses: responses.responses!.slice(1) }
    await button(wrapper, /^Delete Selected/).trigger('click')
    await flushPromises()
    expect(api.DELETE).toHaveBeenCalledWith('/forms/{id}/responses/{responseId}', {
      params: { path: { id: 3, responseId: 2 } },
    })
    expect(button(wrapper, /^Delete Selected/).attributes('disabled')).toBeDefined()
    wrapper.unmount()
  })

  it('exports both ways', async () => {
    const wrapper = await mountTable()
    const exportResponses = vi.spyOn(useFormsStore(), 'exportResponses').mockResolvedValue()
    await button(wrapper, 'Export CSV').trigger('click')
    await button(wrapper, 'Export Excel').trigger('click')
    expect(exportResponses.mock.calls).toEqual([['csv'], ['xlsx']])
    wrapper.unmount()
  })

  it('says when there are none yet, with nothing to export or delete', async () => {
    responses = { columns: formResponses().columns, responses: [] }
    const wrapper = await mountTable()
    expect(wrapper.text()).toContain('No responses yet.')
    expect(button(wrapper, 'Export CSV').attributes('disabled')).toBeDefined()
    expect(button(wrapper, 'Delete All').attributes('disabled')).toBeDefined()
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })
})
