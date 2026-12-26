/**
 * Forms store: the admin manager (the forms, one form's questions and settings, its
 * link and its responses) and the public page (a form opened from its link, and
 * sending a response).
 *
 * A form's questions are edited as a draft, a copy of the saved definition, and saved
 * together with the revision they were read at, so a save from another page in the
 * meantime is a 409 rather than lost. A live refresh never overwrites a draft with
 * changes in it: it flags that the questions changed elsewhere instead.
 */
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import {
  api,
  problemMessage,
  unwrap,
  type Form,
  type FormDefinition,
  type FormDetail,
  type FormInput,
  type FormResponses,
  type PublicForm,
} from '@/api/client'
import { ApiError, problemErrors } from '@/lib/api'
import { dispositionFileName, triggerDownload } from '@/lib/download'
import { conditionProblems, problemsByKey, problemTarget, type Answers } from '@/lib/formLogic'
import { useUiStore } from './ui'

/** The settings form's model: the window as UTC text, '' for an end left open. */
export interface FormSettingsModel {
  title: string
  description: string
  confirmation: string
  availableFrom: string
  availableTo: string
  maxResponses: number
}

/** What sending a response came to. */
export type SendOutcome =
  { sent: true; confirmation: string } | { sent: false; problems: Record<string, string> }

/** "3 responses", "1 response", "3 of 50 responses". */
export function responsesLabel(f: Pick<Form, 'responses' | 'maxResponses'>): string {
  const noun = f.responses === 1 && !f.maxResponses ? 'response' : 'responses'
  return f.maxResponses > 0
    ? `${String(f.responses)} of ${String(f.maxResponses)} ${noun}`
    : `${String(f.responses)} ${noun}`
}

function settingsOf(f: Form): FormSettingsModel {
  return {
    title: f.title,
    description: f.description,
    confirmation: f.confirmation,
    availableFrom: f.availableFrom ?? '',
    availableTo: f.availableTo ?? '',
    maxResponses: f.maxResponses,
  }
}

/** A file name for an export the server named nothing: the title, made safe. */
function fallbackFileName(title: string, format: 'csv' | 'xlsx'): string {
  const base = title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'responses'
  return `${base}.${format}`
}

export const useFormsStore = defineStore('forms', () => {
  const ui = useUiStore()

  // -- The admin manager ------------------------------------------------------------

  const forms = ref<Form[]>([])
  const formsLoading = ref(false)
  const creating = ref(false)
  const selected = ref<FormDetail | null>(null)
  const detailLoading = ref(false)
  // Guards loadForm against an earlier, slower read landing last.
  let detailSeq = 0

  async function loadForms(): Promise<void> {
    formsLoading.value = true
    try {
      forms.value = (await unwrap(api.GET('/forms'))).forms ?? []
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    } finally {
      formsLoading.value = false
    }
  }

  /** Puts a form the server answered in the list too, so its row agrees. */
  function takeIntoList(d: FormDetail): void {
    const { definition: _definition, link: _link, ...form } = d
    const at = forms.value.findIndex((f) => f.id === d.id)
    if (at >= 0) {
      forms.value[at] = form
    } else {
      forms.value = [form, ...forms.value]
    }
  }

  // -- The questions, as a draft --------------------------------------------------------

  const draft = ref<FormDefinition | null>(null)
  const draftBase = ref('')
  /** The revision the draft was read at, which saving names. */
  const draftRevision = ref(0)
  /** The saved questions moved on while this draft had changes in it. */
  const changedElsewhere = ref(false)
  const savingDefinition = ref(false)
  /** What stops a save, by the key of the section or question it is about. */
  const definitionProblems = ref<Record<string, string>>({})
  /** A problem with the questions as a whole, which no one question carries. */
  const definitionProblem = ref('')

  const questionsDirty = computed(
    () => draft.value !== null && JSON.stringify(draft.value) !== draftBase.value,
  )

  function resetDraft(d: FormDetail): void {
    draft.value = structuredClone(d.definition)
    draftBase.value = JSON.stringify(d.definition)
    draftRevision.value = d.revision
    changedElsewhere.value = false
    definitionProblems.value = {}
    definitionProblem.value = ''
  }

  // -- The settings ---------------------------------------------------------------------

  const settingsForm = ref<FormSettingsModel | null>(null)
  const settingsBase = ref('')
  const savingSettings = ref(false)
  /** A refused save's problems, by the field they are about (`availableTo`). */
  const settingsProblems = ref<Record<string, string>>({})

  const settingsDirty = computed(
    () => settingsForm.value !== null && JSON.stringify(settingsForm.value) !== settingsBase.value,
  )
  /** Anything on the form's page not saved yet. */
  const dirty = computed(() => questionsDirty.value || settingsDirty.value)

  function resetSettings(f: Form): void {
    settingsForm.value = settingsOf(f)
    settingsBase.value = JSON.stringify(settingsForm.value)
    settingsProblems.value = {}
  }

  /** Puts the settings back as they were saved. */
  function discardSettings(): void {
    if (selected.value) {
      resetSettings(selected.value)
    }
  }

  /**
   * Takes a form the server answered. The draft and the settings are replaced only when
   * they hold no changes, or when `force`; a draft with changes whose revision has moved
   * on is flagged instead.
   */
  function takeDetail(d: FormDetail, force = false): void {
    selected.value = d
    takeIntoList(d)
    if (force || !questionsDirty.value) {
      resetDraft(d)
    } else if (d.revision !== draftRevision.value) {
      changedElsewhere.value = true
    }
    if (force || !settingsDirty.value) {
      resetSettings(d)
    }
  }

  /** Reads a form again. An open form deleted on another page goes back to the list. */
  async function loadForm(id: number, force = false): Promise<void> {
    const seq = ++detailSeq
    detailLoading.value = true
    try {
      const d = await unwrap(api.GET('/forms/{id}', { params: { path: { id } } }))
      if (seq === detailSeq) {
        takeDetail(d, force)
      }
    } catch (e) {
      if (seq !== detailSeq) {
        return
      }
      const open = selected.value
      if (e instanceof ApiError && e.status === 404 && open?.id === id) {
        closeForm()
        ui.notify(`The form "${open.title}" was deleted`, 'info')
      } else {
        ui.notify((e as Error).message, 'error')
      }
    } finally {
      if (seq === detailSeq) {
        detailLoading.value = false
      }
    }
  }

  /** Opens a form's page. */
  async function openForm(id: number): Promise<void> {
    selected.value = null
    draft.value = null
    settingsForm.value = null
    responses.value = null
    responsesFor.value = null
    await loadForm(id, true)
  }

  /** Leaves a form's page for the list. */
  function closeForm(): void {
    ++detailSeq
    selected.value = null
    draft.value = null
    settingsForm.value = null
    responses.value = null
    responsesFor.value = null
    detailLoading.value = false
  }

  /** Reads the open form again after a live change: its counts, its link, its questions. */
  async function refreshSelected(): Promise<void> {
    const f = selected.value
    if (!f) {
      return
    }
    await loadForm(f.id)
    if (responsesFor.value === f.id) {
      await loadResponses(true)
    }
  }

  /** Throws away the unsaved questions and settings, reading the form as saved. */
  async function discardChanges(): Promise<void> {
    if (selected.value) {
      await loadForm(selected.value.id, true)
    }
  }

  /** Makes a draft form with one empty section and opens it. */
  async function createForm(title: string): Promise<boolean> {
    const t = title.trim()
    if (!t) {
      ui.notify('Give the form a title', 'error')
      return false
    }
    creating.value = true
    try {
      const d = await unwrap(api.POST('/forms', { body: { title: t } }))
      ++detailSeq
      takeDetail(d, true)
      responses.value = null
      responsesFor.value = null
      ui.notify('Form made', 'success')
      return true
    } catch (e) {
      ui.notify((e as Error).message, 'error')
      return false
    } finally {
      creating.value = false
    }
  }

  /** Saves the settings: title, wording, window and most responses. */
  async function saveSettings(): Promise<boolean> {
    const f = selected.value
    const s = settingsForm.value
    if (!f || !s) {
      return false
    }
    if (!s.title.trim()) {
      settingsProblems.value = { title: 'Give the form a title.' }
      return false
    }
    const body: FormInput = {
      title: s.title.trim(),
      description: s.description,
      confirmation: s.confirmation,
      availableFrom: s.availableFrom || null,
      availableTo: s.availableTo || null,
      maxResponses: Number.isFinite(s.maxResponses) ? Math.max(0, Math.floor(s.maxResponses)) : 0,
    }
    savingSettings.value = true
    settingsProblems.value = {}
    try {
      const saved = await unwrap(api.PUT('/forms/{id}', { params: { path: { id: f.id } }, body }))
      // The settings are saved; a draft of the questions with changes stays as it is.
      selected.value = { ...saved, definition: selected.value?.definition ?? saved.definition }
      takeIntoList(saved)
      resetSettings(saved)
      ui.notify('Settings saved', 'success')
      return true
    } catch (e) {
      const errors = problemErrors(e)
      for (const err of errors) {
        const field = err.location.replace(/^body\./, '')
        settingsProblems.value[field] ??= err.message
      }
      ui.notify(errors.length ? 'Some settings need another look.' : (e as Error).message, 'error')
      return false
    } finally {
      savingSettings.value = false
    }
  }

  /** Opens, closes or drafts a form. */
  async function setStatus(f: Form, status: Form['status']): Promise<void> {
    try {
      const d = await unwrap(
        api.PATCH('/forms/{id}', { params: { path: { id: f.id } }, body: { status } }),
      )
      if (selected.value?.id === f.id) {
        // The questions may be an unsaved draft: only the form's own fields are taken.
        selected.value = { ...d, definition: selected.value.definition }
      }
      takeIntoList(d)
      ui.notify(
        status === 'open' ? 'Form opened' : status === 'closed' ? 'Form closed' : 'Form drafted',
        'success',
      )
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    }
  }

  /** Closes a form after asking, or opens it again. */
  async function setFormClosed(f: Form, closed: boolean): Promise<void> {
    if (
      closed &&
      !(await ui.confirm(`Close "${f.title}"? It stops taking responses until it is reopened.`, {
        title: 'Close form',
        confirmText: 'Close',
      }))
    ) {
      return
    }
    await setStatus(f, closed ? 'closed' : 'open')
  }

  /** Saves the draft of the questions. Returns true when they were saved. */
  async function saveDefinition(): Promise<boolean> {
    const f = selected.value
    const def = draft.value
    if (!f || !def) {
      return false
    }
    definitionProblem.value = ''
    const local = conditionProblems(def)
    definitionProblems.value = local
    if (Object.keys(local).length) {
      ui.notify('Some questions need another look before saving.', 'error')
      return false
    }
    savingDefinition.value = true
    try {
      const saved = await unwrap(
        api.PUT('/forms/{id}/definition', {
          params: { path: { id: f.id } },
          body: { definition: def, revision: draftRevision.value },
        }),
      )
      takeDetail(saved, true)
      ui.notify('Questions saved', 'success')
      return true
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        changedElsewhere.value = true
      }
      const problems: Record<string, string> = {}
      for (const err of problemErrors(e)) {
        const key = problemTarget(def, err.location)
        if (key) {
          problems[key] ??= err.message
        } else {
          definitionProblem.value ||= err.message
        }
      }
      definitionProblems.value = problems
      ui.notify(
        Object.keys(problems).length ? 'Some questions need another look.' : (e as Error).message,
        'error',
      )
      return false
    } finally {
      savingDefinition.value = false
    }
  }

  /** Makes a copy of a form, a draft, and opens it. */
  async function duplicateForm(id: number): Promise<void> {
    try {
      const d = await unwrap(api.POST('/forms/{id}/duplicate', { params: { path: { id } } }))
      ++detailSeq
      takeDetail(d, true)
      responses.value = null
      responsesFor.value = null
      ui.notify('Form copied', 'success')
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    }
  }

  async function deleteForm(f: Pick<Form, 'id' | 'title' | 'responses'>): Promise<boolean> {
    const held =
      f.responses > 0
        ? ` Its ${f.responses === 1 ? 'response goes' : `${String(f.responses)} responses go`} with it.`
        : ''
    if (
      !(await ui.confirm(`Delete "${f.title}"?${held} Its link stops working.`, {
        title: 'Delete form',
        confirmText: 'Delete',
        danger: true,
      }))
    ) {
      return false
    }
    try {
      await unwrap(api.DELETE('/forms/{id}', { params: { path: { id: f.id } } }))
      forms.value = forms.value.filter((x) => x.id !== f.id)
      if (selected.value?.id === f.id) {
        closeForm()
      }
      ui.notify('Form deleted', 'info')
      return true
    } catch (e) {
      ui.notify((e as Error).message, 'error')
      return false
    }
  }

  // -- The link -------------------------------------------------------------------------

  /** Notes a form's link, or that it has none, on its page and in the list. */
  function takeLink(id: number, link: string | null): void {
    if (selected.value?.id === id) {
      selected.value = { ...selected.value, link, hasLink: !!link }
    }
    forms.value = forms.value.map((x) => (x.id === id ? { ...x, hasLink: !!link } : x))
  }

  /** Makes a form a new link and copies it; the old one stops working. */
  async function makeLink(f: Form): Promise<void> {
    if (
      f.hasLink &&
      !(await ui.confirm(
        'Make a new link? The old one stops working, and anyone who opened it can no longer answer.',
        { title: 'New link', confirmText: 'Make a new link' },
      ))
    ) {
      return
    }
    try {
      const { link } = await unwrap(
        api.POST('/forms/{id}/link', { params: { path: { id: f.id } } }),
      )
      takeLink(f.id, link)
      ui.copyToClipboard(link, 'New link copied')
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    }
  }

  /** Takes a form's link away. */
  async function deleteLink(f: Form): Promise<void> {
    if (
      !(await ui.confirm(
        'Take the link away? It stops working, and anyone who opened it can no longer answer.',
        { title: 'Remove link', confirmText: 'Remove' },
      ))
    ) {
      return
    }
    try {
      await unwrap(api.DELETE('/forms/{id}/link', { params: { path: { id: f.id } } }))
      takeLink(f.id, null)
      ui.notify('Link removed', 'info')
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    }
  }

  /** Copies a form's link, making its first where it has none. A list row carries no link, so it is read. */
  async function copyLink(f: Form): Promise<void> {
    if (!f.hasLink) {
      await makeLink(f)
      return
    }
    try {
      const link =
        selected.value?.id === f.id
          ? selected.value.link
          : (await unwrap(api.GET('/forms/{id}', { params: { path: { id: f.id } } }))).link
      if (link) {
        ui.copyToClipboard(link, 'Link copied')
      }
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    }
  }

  // -- The responses --------------------------------------------------------------------

  const responses = ref<FormResponses | null>(null)
  /** The form `responses` belong to. */
  const responsesFor = ref<number | null>(null)
  const responsesLoading = ref(false)
  const exporting = ref<'' | 'csv' | 'xlsx'>('')

  /** Reads the open form's responses. `quiet` re-reads without the loading state. */
  async function loadResponses(quiet = false): Promise<void> {
    const f = selected.value
    if (!f) {
      return
    }
    if (!quiet) {
      responsesLoading.value = true
    }
    try {
      const list = await unwrap(
        api.GET('/forms/{id}/responses', { params: { path: { id: f.id } } }),
      )
      if (selected.value?.id === f.id) {
        responses.value = list
        responsesFor.value = f.id
      }
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    } finally {
      responsesLoading.value = false
    }
  }

  /** Deletes responses by id, asking first; true when they were deleted. */
  async function deleteResponses(ids: number[]): Promise<boolean> {
    const f = selected.value
    if (!f || !ids.length) {
      return false
    }
    const what = ids.length === 1 ? 'this response' : `these ${String(ids.length)} responses`
    if (
      !(await ui.confirm(`Delete ${what}? This can't be undone.`, {
        title: ids.length === 1 ? 'Delete response' : 'Delete responses',
        confirmText: 'Delete',
      }))
    ) {
      return false
    }
    let deleted = 0
    try {
      for (const responseId of ids) {
        await unwrap(
          api.DELETE('/forms/{id}/responses/{responseId}', {
            params: { path: { id: f.id, responseId } },
          }),
        )
        deleted++
      }
      ui.notify(deleted === 1 ? 'Response deleted' : `${String(deleted)} responses deleted`, 'info')
      return true
    } catch (e) {
      ui.notify(
        deleted
          ? `Deleted ${String(deleted)}, then: ${(e as Error).message}`
          : (e as Error).message,
        'error',
      )
      return false
    } finally {
      await refreshSelected()
    }
  }

  /** Deletes every response to the open form, asking first. */
  async function deleteAllResponses(): Promise<boolean> {
    const f = selected.value
    if (
      !f ||
      !(await ui.confirm(`Delete every response to "${f.title}"? This can't be undone.`, {
        title: 'Delete all responses',
        confirmText: 'Delete All',
      }))
    ) {
      return false
    }
    try {
      const { deleted } = await unwrap(
        api.DELETE('/forms/{id}/responses/all', { params: { path: { id: f.id } } }),
      )
      ui.notify(`${String(deleted)} ${deleted === 1 ? 'response' : 'responses'} deleted`, 'info')
      return true
    } catch (e) {
      ui.notify((e as Error).message, 'error')
      return false
    } finally {
      await refreshSelected()
    }
  }

  /** Downloads the open form's responses as a CSV file or an Excel workbook. */
  async function exportResponses(format: 'csv' | 'xlsx'): Promise<void> {
    const f = selected.value
    if (!f || exporting.value) {
      return
    }
    exporting.value = format
    try {
      const { data, error, response } = await api.GET('/forms/{id}/responses/export', {
        params: { path: { id: f.id }, query: { format } },
        parseAs: 'blob',
      })
      if (!response.ok || !data) {
        throw new ApiError(problemMessage(error, response), response.status, error)
      }
      const name =
        dispositionFileName(response.headers.get('Content-Disposition')) ??
        fallbackFileName(f.title, format)
      triggerDownload(data, name)
    } catch (e) {
      ui.notify((e as Error).message, 'error')
    } finally {
      exporting.value = ''
    }
  }

  // -- The public page ------------------------------------------------------------------

  const publicForm = ref<PublicForm | null>(null)
  const publicLoading = ref(false)
  const publicNotFound = ref(false)
  const sending = ref(false)

  /** A form opened from its link. `quiet` re-reads without the loading state. */
  async function loadPublicForm(id: number, quiet = false): Promise<void> {
    if (!quiet) {
      publicLoading.value = true
      publicNotFound.value = false
    }
    try {
      publicForm.value = await unwrap(api.GET('/forms/{id}/public', { params: { path: { id } } }))
      publicNotFound.value = false
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) {
        publicForm.value = null
        publicNotFound.value = true
      } else if (!quiet) {
        publicForm.value = null
        publicNotFound.value = true
        ui.notify((e as Error).message, 'error')
      }
    } finally {
      publicLoading.value = false
    }
  }

  /**
   * Sends a response: the answers to the questions shown, nothing else. A problem with
   * an answer comes back by question key; a form that changed or stopped taking
   * responses is read again, the answers kept for another try.
   */
  async function sendResponse(
    id: number,
    revision: number,
    answers: Answers,
    turnstileToken: string,
  ): Promise<SendOutcome> {
    sending.value = true
    try {
      const sent = await unwrap(
        api.POST('/forms/{id}/responses', {
          params: { path: { id } },
          body: { revision, answers, turnstileToken: turnstileToken || undefined },
        }),
      )
      return { sent: true, confirmation: sent.confirmation }
    } catch (e) {
      const problems = problemsByKey(
        problemErrors(e).map((err) => ({ path: err.location, message: err.message })),
      )
      if (!Object.keys(problems).length) {
        ui.notify((e as Error).message, 'error')
      }
      if (e instanceof ApiError && (e.status === 409 || e.status === 404)) {
        await loadPublicForm(id, true)
      }
      return { sent: false, problems }
    } finally {
      sending.value = false
    }
  }

  return {
    forms,
    formsLoading,
    creating,
    selected,
    detailLoading,
    draft,
    draftRevision,
    changedElsewhere,
    savingDefinition,
    definitionProblems,
    definitionProblem,
    questionsDirty,
    settingsForm,
    savingSettings,
    settingsProblems,
    settingsDirty,
    dirty,
    responses,
    responsesFor,
    responsesLoading,
    exporting,
    loadForms,
    loadForm,
    openForm,
    closeForm,
    refreshSelected,
    discardChanges,
    createForm,
    saveSettings,
    discardSettings,
    setStatus,
    setFormClosed,
    saveDefinition,
    duplicateForm,
    deleteForm,
    makeLink,
    deleteLink,
    copyLink,
    loadResponses,
    deleteResponses,
    deleteAllResponses,
    exportResponses,
    publicForm,
    publicLoading,
    publicNotFound,
    sending,
    loadPublicForm,
    sendResponse,
  }
})
