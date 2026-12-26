import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

// The store calls the API client; only its calls are faked (unwrap is the real one).
const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) })
const refused = (
  status: number,
  detail: string,
  errors?: { location: string; message: string }[],
) => ({
  error: { title: 'Refused', detail, ...(errors ? { errors } : {}) },
  response: new Response(null, { status }),
})
const api = vi.hoisted(() => ({
  GET: vi.fn(),
  POST: vi.fn(),
  PUT: vi.fn(),
  PATCH: vi.fn(),
  DELETE: vi.fn(),
}))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))
// Saving a file is the browser's; the store only names it.
const triggerDownload = vi.hoisted(() => vi.fn())
vi.mock('@/lib/download', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  triggerDownload,
}))

import { responsesLabel, useFormsStore } from '@/stores/forms'
import { useUiStore } from '@/stores/ui'
import { form, formDetail, formResponses, publicForm } from '@/__tests__/formFixtures'

describe('form wording', () => {
  it('counts responses, against the most when there is one', () => {
    expect(responsesLabel({ responses: 1, maxResponses: 0 })).toBe('1 response')
    expect(responsesLabel({ responses: 3, maxResponses: 0 })).toBe('3 responses')
    expect(responsesLabel({ responses: 3, maxResponses: 50 })).toBe('3 of 50 responses')
  })
})

describe('forms store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  async function opened(over = {}) {
    const store = useFormsStore()
    api.GET.mockResolvedValueOnce(ok(formDetail(over)))
    await store.openForm(3)
    return store
  }

  it('opens a form with its questions as a draft and its settings', async () => {
    const store = await opened({ availableTo: '2026-12-20T18:00:00Z', maxResponses: 50 })
    expect(api.GET).toHaveBeenCalledWith('/forms/{id}', { params: { path: { id: 3 } } })
    expect(store.draft?.sections[0]?.questions).toHaveLength(2)
    expect(store.draftRevision).toBe(2)
    expect(store.settingsForm?.maxResponses).toBe(50)
    expect(store.settingsForm?.availableTo).toBe('2026-12-20T18:00:00Z')
    expect(store.dirty).toBe(false)

    store.draft!.sections[0]!.title = 'Who You Are'
    expect(store.questionsDirty).toBe(true)
    expect(store.dirty).toBe(true)
  })

  it('keeps a draft with changes when the form is read again, flagging a newer revision', async () => {
    const store = await opened()
    store.draft!.sections[0]!.title = 'Mine'

    api.GET.mockResolvedValueOnce(ok(formDetail({ revision: 3, responses: 5 })))
    await store.refreshSelected()
    expect(store.selected?.responses).toBe(5)
    expect(store.draft?.sections[0]?.title).toBe('Mine')
    expect(store.changedElsewhere).toBe(true)

    api.GET.mockResolvedValueOnce(ok(formDetail({ revision: 3 })))
    await store.discardChanges()
    expect(store.draft?.sections[0]?.title).toBe('About You')
    expect(store.draftRevision).toBe(3)
    expect(store.changedElsewhere).toBe(false)
  })

  it('goes back to the list when the open form is deleted on another page', async () => {
    const store = await opened()
    const notify = vi.spyOn(useUiStore(), 'notify')
    api.GET.mockResolvedValueOnce(refused(404, 'There is no such form.'))
    await store.refreshSelected()
    expect(store.selected).toBeNull()
    expect(store.draft).toBeNull()
    expect(store.detailLoading).toBe(false)
    expect(notify).toHaveBeenCalledWith('The form "Commission Request" was deleted', 'info')
    expect(api.GET).toHaveBeenCalledTimes(2)
  })

  it('makes a form and opens it, refusing an empty title', async () => {
    const store = useFormsStore()
    expect(await store.createForm('  ')).toBe(false)
    expect(api.POST).not.toHaveBeenCalled()

    api.POST.mockResolvedValueOnce(ok(formDetail({ id: 9, title: 'New', status: 'draft' }), 201))
    expect(await store.createForm(' New ')).toBe(true)
    expect(api.POST).toHaveBeenCalledWith('/forms', { body: { title: 'New' } })
    expect(store.selected?.id).toBe(9)
    expect(store.forms.map((f) => f.id)).toEqual([9])
  })

  it('saves the questions with the revision they were read at', async () => {
    const store = await opened()
    store.draft!.sections[0]!.title = 'Who You Are'
    api.PUT.mockResolvedValueOnce(ok(formDetail({ revision: 3 })))
    expect(await store.saveDefinition()).toBe(true)
    expect(api.PUT).toHaveBeenCalledWith('/forms/{id}/definition', {
      params: { path: { id: 3 } },
      body: { definition: expect.objectContaining({ v: 1 }), revision: 2 },
    })
    expect(store.draftRevision).toBe(3)
    expect(store.questionsDirty).toBe(false)
  })

  it('refuses to send questions whose condition names one below them', async () => {
    const store = await opened()
    store.draft!.sections[0]!.questions.reverse()
    expect(await store.saveDefinition()).toBe(false)
    expect(api.PUT).not.toHaveBeenCalled()
    expect(Object.keys(store.definitionProblems)).toEqual(['qartist1'])
  })

  it('marks the question a refused save names, and a stale revision', async () => {
    const store = await opened()
    store.draft!.sections[0]!.questions[1]!.label = ''
    api.PUT.mockResolvedValueOnce(
      refused(422, 'validation failed', [
        {
          location: 'body.definition.sections[0].questions[1].label',
          message: 'Give it a question.',
        },
        { location: 'body.definition', message: 'Too many questions.' },
      ]),
    )
    expect(await store.saveDefinition()).toBe(false)
    expect(store.definitionProblems).toEqual({ qartist1: 'Give it a question.' })
    expect(store.definitionProblem).toBe('Too many questions.')

    api.PUT.mockResolvedValueOnce(refused(409, 'Another page saved these questions.'))
    const notify = vi.spyOn(useUiStore(), 'notify')
    expect(await store.saveDefinition()).toBe(false)
    expect(store.changedElsewhere).toBe(true)
    expect(notify).toHaveBeenCalledWith('Another page saved these questions.', 'error')
  })

  it('saves the settings with the window in UTC, and shows each refused field', async () => {
    const store = await opened()
    store.settingsForm!.availableFrom = '2026-12-10T18:00:00Z'
    store.settingsForm!.maxResponses = 25.7
    api.PUT.mockResolvedValueOnce(ok(form({ maxResponses: 25 })))
    expect(await store.saveSettings()).toBe(true)
    expect(api.PUT).toHaveBeenCalledWith('/forms/{id}', {
      params: { path: { id: 3 } },
      body: {
        title: 'Commission Request',
        description: '',
        confirmation: '',
        availableFrom: '2026-12-10T18:00:00Z',
        availableTo: null,
        maxResponses: 25,
      },
    })
    // The questions are kept as they were.
    expect(store.selected?.definition.sections).toHaveLength(1)

    store.settingsForm!.availableTo = '2026-12-01T00:00:00Z'
    api.PUT.mockResolvedValueOnce(
      refused(422, 'validation failed', [
        { location: 'body.availableTo', message: 'It must close after it opens.' },
      ]),
    )
    expect(await store.saveSettings()).toBe(false)
    expect(store.settingsProblems).toEqual({ availableTo: 'It must close after it opens.' })

    store.settingsForm!.title = ' '
    expect(await store.saveSettings()).toBe(false)
    expect(store.settingsProblems).toEqual({ title: 'Give the form a title.' })
  })

  it('opens and closes the form', async () => {
    const store = await opened({ status: 'draft' })
    api.PATCH.mockResolvedValueOnce(ok(form({ status: 'open' })))
    await store.setStatus(form({ status: 'draft' }), 'open')
    expect(api.PATCH).toHaveBeenCalledWith('/forms/{id}', {
      params: { path: { id: 3 } },
      body: { status: 'open' },
    })
    expect(store.selected?.status).toBe('open')
    expect(store.selected?.definition.sections).toHaveLength(1)
  })

  it('opens a form from the list without opening its page', async () => {
    const store = useFormsStore()
    api.GET.mockResolvedValueOnce(ok({ forms: [form({ status: 'draft' })] }))
    await store.loadForms()
    api.PATCH.mockResolvedValueOnce(ok(formDetail({ status: 'open' })))
    await store.setStatus(store.forms[0]!, 'open')
    expect(store.forms[0]?.status).toBe('open')
    expect(store.selected).toBeNull()
  })

  it('asks before closing a form, and not before reopening it', async () => {
    const store = await opened()
    const confirm = vi.spyOn(useUiStore(), 'confirm').mockResolvedValue(false)
    await store.setFormClosed(form(), true)
    expect(api.PATCH).not.toHaveBeenCalled()

    confirm.mockResolvedValue(true)
    api.PATCH.mockResolvedValueOnce(ok(formDetail({ status: 'closed' })))
    await store.setFormClosed(form(), true)
    expect(store.selected?.status).toBe('closed')

    confirm.mockClear()
    api.PATCH.mockResolvedValueOnce(ok(formDetail({ status: 'open' })))
    await store.setFormClosed(form({ status: 'closed' }), false)
    expect(confirm).not.toHaveBeenCalled()
    expect(store.selected?.status).toBe('open')
  })

  it('puts the settings back as they were saved', async () => {
    const store = await opened()
    store.settingsForm!.title = 'Other'
    store.draft!.sections[0]!.title = 'Mine'
    store.discardSettings()
    expect(store.settingsForm?.title).toBe('Commission Request')
    expect(store.settingsDirty).toBe(false)
    // The questions' own changes stay.
    expect(store.questionsDirty).toBe(true)
  })

  it('copies a link from the list, reading it first, and makes one for a form without', async () => {
    const store = useFormsStore()
    api.GET.mockResolvedValueOnce(ok({ forms: [form({ hasLink: false })] }))
    await store.loadForms()
    const copy = vi.spyOn(useUiStore(), 'copyToClipboard').mockImplementation(() => undefined)
    api.POST.mockResolvedValueOnce(ok({ link: 'https://apps.senpan.cafe/f/one' }, 201))
    await store.copyLink(store.forms[0]!)
    expect(copy).toHaveBeenLastCalledWith('https://apps.senpan.cafe/f/one', 'New link copied')
    expect(store.forms[0]?.hasLink).toBe(true)

    api.GET.mockResolvedValueOnce(ok(formDetail({ link: 'https://apps.senpan.cafe/f/one' })))
    await store.copyLink(store.forms[0]!)
    expect(copy).toHaveBeenLastCalledWith('https://apps.senpan.cafe/f/one', 'Link copied')
    expect(store.selected).toBeNull()
  })

  it('asks before replacing a link, then copies the new one', async () => {
    const store = await opened()
    const ui = useUiStore()
    const confirm = vi.spyOn(ui, 'confirm').mockResolvedValue(false)
    const copy = vi.spyOn(ui, 'copyToClipboard').mockImplementation(() => undefined)
    await store.makeLink(store.selected!)
    expect(api.POST).not.toHaveBeenCalled()

    confirm.mockResolvedValue(true)
    api.POST.mockResolvedValueOnce(ok({ link: 'https://apps.senpan.cafe/f/new' }, 201))
    await store.makeLink(store.selected!)
    expect(store.selected?.link).toBe('https://apps.senpan.cafe/f/new')
    expect(copy).toHaveBeenCalledWith('https://apps.senpan.cafe/f/new', 'New link copied')
  })

  it('makes a first link without asking', async () => {
    const store = await opened({ hasLink: false, link: null })
    const confirm = vi.spyOn(useUiStore(), 'confirm')
    vi.spyOn(useUiStore(), 'copyToClipboard').mockImplementation(() => undefined)
    api.POST.mockResolvedValueOnce(ok({ link: 'https://apps.senpan.cafe/f/one' }, 201))
    await store.makeLink(store.selected!)
    expect(confirm).not.toHaveBeenCalled()
    expect(store.selected?.hasLink).toBe(true)
  })

  it('takes the link away once confirmed', async () => {
    const store = await opened()
    vi.spyOn(useUiStore(), 'confirm').mockResolvedValue(true)
    api.DELETE.mockResolvedValueOnce(ok(null, 204))
    await store.deleteLink(store.selected!)
    expect(api.DELETE).toHaveBeenCalledWith('/forms/{id}/link', { params: { path: { id: 3 } } })
    expect(store.selected?.link).toBeNull()
    expect(store.selected?.hasLink).toBe(false)
  })

  it('deletes a form once confirmed, naming its responses', async () => {
    const store = await opened()
    const confirm = vi.spyOn(useUiStore(), 'confirm').mockResolvedValue(true)
    api.DELETE.mockResolvedValueOnce(ok(null, 204))
    expect(await store.deleteForm(form())).toBe(true)
    expect(confirm.mock.calls[0]?.[0]).toContain('Its 2 responses go with it.')
    expect(store.selected).toBeNull()
    expect(store.forms).toEqual([])
  })

  it('reads the responses and deletes some, then reads them again', async () => {
    const store = await opened()
    api.GET.mockResolvedValueOnce(ok(formResponses()))
    await store.loadResponses()
    expect(store.responsesFor).toBe(3)
    expect(store.responses?.responses).toHaveLength(2)

    vi.spyOn(useUiStore(), 'confirm').mockResolvedValue(true)
    api.DELETE.mockResolvedValue(ok(null, 204))
    api.GET.mockResolvedValueOnce(ok(formDetail({ responses: 0 }))).mockResolvedValueOnce(
      ok({ columns: [], responses: [] }),
    )
    expect(await store.deleteResponses([1, 2])).toBe(true)
    expect(api.DELETE).toHaveBeenCalledWith('/forms/{id}/responses/{responseId}', {
      params: { path: { id: 3, responseId: 1 } },
    })
    expect(api.DELETE).toHaveBeenCalledWith('/forms/{id}/responses/{responseId}', {
      params: { path: { id: 3, responseId: 2 } },
    })
    expect(store.selected?.responses).toBe(0)
    expect(store.responses?.responses).toEqual([])
  })

  it('downloads an export under the name the server gives, else one from the title', async () => {
    const store = await opened()
    const blob = new Blob(['Submitted\r\n'], { type: 'text/csv' })
    api.GET.mockResolvedValueOnce({
      data: blob,
      response: new Response(null, {
        status: 200,
        headers: {
          'Content-Disposition': `attachment; filename="x.csv"; filename*=UTF-8''Commission%20Request.csv`,
        },
      }),
    })
    await store.exportResponses('csv')
    expect(api.GET).toHaveBeenLastCalledWith('/forms/{id}/responses/export', {
      params: { path: { id: 3 }, query: { format: 'csv' } },
      parseAs: 'blob',
    })
    expect(triggerDownload).toHaveBeenCalledWith(blob, 'Commission Request.csv')

    api.GET.mockResolvedValueOnce({ data: blob, response: new Response(null, { status: 200 }) })
    await store.exportResponses('xlsx')
    expect(triggerDownload).toHaveBeenLastCalledWith(blob, 'Commission-Request.xlsx')
    expect(store.exporting).toBe('')
  })

  it('says why an export was refused', async () => {
    const store = await opened()
    const notify = vi.spyOn(useUiStore(), 'notify')
    api.GET.mockResolvedValueOnce(refused(500, 'The export could not be written.'))
    await store.exportResponses('xlsx')
    expect(triggerDownload).not.toHaveBeenCalled()
    expect(notify).toHaveBeenCalledWith('The export could not be written.', 'error')
  })
})

describe('forms store, the public page', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('reads a form opened from its link, and finds none without one', async () => {
    const store = useFormsStore()
    api.GET.mockResolvedValueOnce(ok(publicForm()))
    await store.loadPublicForm(3)
    expect(store.publicForm?.title).toBe('Commission Request')
    expect(store.publicNotFound).toBe(false)

    api.GET.mockResolvedValueOnce(refused(404, 'No such form.'))
    await store.loadPublicForm(3)
    expect(store.publicForm).toBeNull()
    expect(store.publicNotFound).toBe(true)
  })

  it('sends the answers and hands back the confirmation', async () => {
    const store = useFormsStore()
    api.POST.mockResolvedValueOnce(ok({ confirmation: 'Thanks!' }, 201))
    const out = await store.sendResponse(3, 2, { qbefore1: 'ono00001' }, '')
    expect(out).toEqual({ sent: true, confirmation: 'Thanks!' })
    expect(api.POST).toHaveBeenCalledWith('/forms/{id}/responses', {
      params: { path: { id: 3 } },
      body: { revision: 2, answers: { qbefore1: 'ono00001' }, turnstileToken: undefined },
    })
  })

  it('hands back each refused answer by its question', async () => {
    const store = useFormsStore()
    api.POST.mockResolvedValueOnce(
      refused(422, 'validation failed', [
        { location: 'body.answers.qartist1', message: 'Answer this question.' },
      ]),
    )
    const out = await store.sendResponse(3, 2, { qbefore1: 'oyes0001' }, 'token')
    expect(out).toEqual({ sent: false, problems: { qartist1: 'Answer this question.' } })
  })

  it('reads a form that changed or stopped taking responses again', async () => {
    const store = useFormsStore()
    const notify = vi.spyOn(useUiStore(), 'notify')
    api.POST.mockResolvedValueOnce(refused(409, 'This form has all the responses it can take.'))
    api.GET.mockResolvedValueOnce(ok(publicForm({ refusal: 'full', definition: undefined })))
    const out = await store.sendResponse(3, 2, {}, '')
    expect(out).toEqual({ sent: false, problems: {} })
    expect(notify).toHaveBeenCalledWith('This form has all the responses it can take.', 'error')
    expect(store.publicForm?.refusal).toBe('full')
  })
})
