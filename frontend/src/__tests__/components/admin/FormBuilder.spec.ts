import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest'
import {
  DOMWrapper,
  enableAutoUnmount,
  flushPromises,
  mount,
  type VueWrapper,
} from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

// The builder saves through the API client; only its calls are faked (unwrap is the real one).
const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) })
const api = vi.hoisted(() => ({ GET: vi.fn(), PUT: vi.fn() }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))

import FormBuilderCanvas from '@/components/admin/FormBuilderCanvas.vue'
import { ORDER_ARROWS_KEY, useOrderArrows } from '@/composables/useOrderArrows'
import { useFormsStore } from '@/stores/forms'
import { useUiStore } from '@/stores/ui'
import { axeFindings } from '@/__tests__/axe'
import { formDetail } from '@/__tests__/formFixtures'
import { choose } from '@/__tests__/kitControls'
import { allByRole, allByText, byRole, controlledBy, hasRole, nameOf } from '@/__tests__/queries'

const MarkdownEditor = {
  props: ['modelValue', 'labelledBy'],
  emits: ['update:modelValue'],
  template:
    '<textarea :aria-labelledby="labelledBy" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
}

// Two builders at once would hold the same ids, so a label would name two controls.
enableAutoUnmount(afterEach)

async function mountBuilder(): Promise<VueWrapper> {
  api.GET.mockResolvedValueOnce(ok(formDetail()))
  await useFormsStore().openForm(3)
  const wrapper = mount(FormBuilderCanvas, {
    global: { stubs: { MarkdownEditor } },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

type Scope = VueWrapper | DOMWrapper<Element>

/** The page the builder is in: the component kit draws a dialog outside it, in a portal. */
const page = () => new DOMWrapper(document.body)

const button = (w: Scope, name: string) => byRole(w, 'button', { name })

/** The question cards, in order, each named by its number and its question. */
const questions = (w: Scope) => allByRole(w, 'article')

/** What opens and closes a question card's editor: the one control in it saying whether it is expanded. */
function toggleOf(question: DOMWrapper<Element>): DOMWrapper<Element> {
  const [toggle] = allByRole(question, 'button').filter(
    (b) => b.attributes('aria-expanded') !== undefined,
  )
  if (!toggle) {
    throw new Error(`${nameOf(question)} has no control opening it`)
  }
  return toggle
}

const isExpanded = (question: DOMWrapper<Element>) =>
  toggleOf(question).attributes('aria-expanded') === 'true'

/** Whether a question's editor, the part its toggle controls, is on the page. */
function editorShown(w: Scope, question: DOMWrapper<Element>): boolean {
  const id = toggleOf(question).attributes('aria-controls')
  if (!id) {
    throw new Error(`${nameOf(question)}'s toggle controls nothing (no aria-controls)`)
  }
  return w.find(`#${CSS.escape(id)}`).exists()
}

/** A question's open editor, as its toggle names it. */
const editorOf = (w: Scope, question: DOMWrapper<Element>) => controlledBy(w, toggleOf(question))

/** How many lines read `text` (whole, or matching a pattern): the save state, an alert. */
const shown = (w: Scope, text: string | RegExp) => allByText(w, text).length

describe('FormBuilderCanvas', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    useOrderArrows().value = true
  })

  it('shows each section and its questions, closed, with what marks them', async () => {
    const wrapper = await mountBuilder()
    expect(allByRole(wrapper, 'heading', { level: 3 }).map(nameOf)).toEqual([
      'Section 1: About You',
    ])
    const [first, second] = questions(wrapper)
    expect(first!.text()).toContain('1. Have you commissioned us before?')
    expect(first!.text()).toContain('Single choice')
    expect(first!.text()).toContain('Required')
    expect(second!.text()).toContain('2. Who drew it?')
    expect(second!.text()).toContain('Conditional')
    for (const q of questions(wrapper)) {
      expect(isExpanded(q)).toBe(false)
      expect(editorShown(wrapper, q)).toBe(false)
    }
    expect(shown(wrapper, 'Saved')).toBe(1)
    expect(button(wrapper, 'Save Questions').attributes('disabled')).toBeDefined()
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('opens a question and edits it in place', async () => {
    const wrapper = await mountBuilder()
    const first = questions(wrapper)[0]!
    await toggleOf(first).trigger('click')
    expect(toggleOf(first).attributes('aria-expanded')).toBe('true')
    const editor = editorOf(wrapper, first)
    const options = byRole(editor, 'group', { name: 'Options' })
    expect(allByRole(options, 'textbox').map((i) => (i.element as HTMLInputElement).value)).toEqual(
      ['Yes', 'No'],
    )
    expect(await axeFindings(wrapper.element)).toEqual([])

    await byRole(editor, 'textbox', { name: 'Question' }).setValue('Commissioned us before?')
    const forms = useFormsStore()
    expect(forms.draft?.sections[0]?.questions[0]?.label).toBe('Commissioned us before?')
    expect(shown(wrapper, 'Unsaved changes')).toBe(1)
    expect(button(wrapper, 'Save Questions').attributes('disabled')).toBeUndefined()

    await button(editor, 'Add Option').trigger('click')
    expect(forms.draft?.sections[0]?.questions[0]?.options?.map((o) => o.label)).toEqual([
      'Yes',
      'No',
      'Option 3',
    ])
  })

  it('adds a question of the picked type at the end of its section, open', async () => {
    const wrapper = await mountBuilder()
    await choose(byRole(wrapper, 'combobox', { name: 'Type of the new question' }), 'Dropdown')
    await button(wrapper, 'Add Question').trigger('click')
    const added = useFormsStore().draft!.sections[0]!.questions[2]!
    expect(added.type).toBe('dropdown')
    expect(added.options).toHaveLength(2)
    expect(isExpanded(questions(wrapper)[2]!)).toBe(true)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('changes the type of a question, fitting what it holds', async () => {
    const wrapper = await mountBuilder()
    await toggleOf(questions(wrapper)[1]!).trigger('click')
    const editor = editorOf(wrapper, questions(wrapper)[1]!)
    await choose(byRole(editor, 'combobox', { name: 'Type' }), 'Scale')
    const q = useFormsStore().draft!.sections[0]!.questions[1]!
    expect(q.type).toBe('scale')
    expect(q.settings).toMatchObject({ from: 1, to: 5 })
    expect(editorOf(wrapper, questions(wrapper)[1]!).text()).toContain('Low end')
  })

  it('shows a question’s condition and changes it', async () => {
    const wrapper = await mountBuilder()
    // Nothing is above the first question, so it can't be made conditional.
    await toggleOf(questions(wrapper)[0]!).trigger('click')
    const firstEditor = editorOf(wrapper, questions(wrapper)[0]!)
    expect(
      button(firstEditor, 'Show this question only when...').attributes('disabled'),
    ).toBeDefined()

    await toggleOf(questions(wrapper)[1]!).trigger('click')
    const second = questions(wrapper)[1]!
    const rules = byRole(second, 'group', { name: 'Show this question only when' })
    expect(nameOf(rules)).toBe('Show this question only when')
    const ruleControl = (name: string) => byRole(rules, 'combobox', { name })
    expect(ruleControl('Rule 1: question').text()).toBe('Have you commissioned us before?')
    expect(ruleControl('Rule 1: test').text()).toBe('is')
    expect(await axeFindings(wrapper.element)).toEqual([])

    const rule = () => useFormsStore().draft!.sections[0]!.questions[1]!.showIf?.rules[0]
    await choose(ruleControl('Rule 1: value'), 'No')
    expect(rule()).toEqual({ question: 'qbefore1', op: 'equals', value: 'ono00001' })
    await choose(ruleControl('Rule 1: test'), 'is answered')
    expect(rule()).toEqual({ question: 'qbefore1', op: 'answered' })
    expect(hasRole(rules, ['combobox', 'textbox', 'spinbutton'], { name: 'Rule 1: value' })).toBe(
      false,
    )

    await button(rules, 'Always Show').trigger('click')
    expect(useFormsStore().draft!.sections[0]!.questions[1]!.showIf).toBeUndefined()
    await button(second, 'Show this question only when...').trigger('click')
    expect(rule()).toEqual({ question: 'qbefore1', op: 'equals', value: 'oyes0001' })
  })

  it('asks before deleting a question a condition names, and takes the rule with it', async () => {
    const wrapper = await mountBuilder()
    const confirm = vi.spyOn(useUiStore(), 'confirm').mockResolvedValue(true)
    await button(wrapper, 'Delete question 1').trigger('click')
    await flushPromises()
    expect(confirm.mock.calls[0]?.[0]).toContain('A condition names this question.')
    const left = useFormsStore().draft!.sections[0]!.questions
    expect(left.map((q) => q.key)).toEqual(['qartist1'])
    expect(left[0]!.showIf).toBeUndefined()
  })

  it('asks before removing an option a condition tests', async () => {
    const wrapper = await mountBuilder()
    const confirm = vi.spyOn(useUiStore(), 'confirm').mockResolvedValue(false)
    await toggleOf(questions(wrapper)[0]!).trigger('click')
    await button(wrapper, 'Remove option 1').trigger('click')
    await flushPromises()
    expect(confirm.mock.calls[0]?.[0]).toContain('A condition tests this option.')
    const draft = useFormsStore().draft!.sections[0]!
    expect(draft.questions[0]!.options).toHaveLength(2)

    confirm.mockResolvedValue(true)
    await button(wrapper, 'Remove option 1').trigger('click')
    await flushPromises()
    expect(draft.questions[0]!.options?.map((o) => o.label)).toEqual(['No'])
    expect(draft.questions[1]!.showIf).toBeUndefined()
  })

  it('shows its arrows only while they are switched on, and keeps the choice', async () => {
    useOrderArrows().value = false
    const wrapper = await mountBuilder()
    expect(hasRole(wrapper, 'button', { name: 'Move question 2 up' })).toBe(false)

    await byRole(wrapper, 'switch', { name: 'Arrow buttons' }).trigger('click')
    expect(hasRole(wrapper, 'button', { name: 'Move question 2 up' })).toBe(true)
    expect(hasRole(wrapper, 'button', { name: 'Move section 1 down' })).toBe(true)
    expect(localStorage.getItem(ORDER_ARROWS_KEY)).toBe('1')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('moves a question into the next section at the end of its own', async () => {
    const wrapper = await mountBuilder()
    await button(wrapper, 'Add Section').trigger('click')
    expect(allByRole(wrapper, 'heading', { level: 3 }).map(nameOf)).toEqual([
      'Section 1: About You',
      'Section 2',
    ])
    expect(button(wrapper, 'Move question 1 up').attributes('disabled')).toBeDefined()
    await button(wrapper, 'Move question 2 down').trigger('click')
    const [s1, s2] = useFormsStore().draft!.sections
    expect(s1!.questions.map((q) => q.key)).toEqual(['qbefore1'])
    expect(s2!.questions.map((q) => q.key)).toEqual(['qartist1'])
    expect(await axeFindings(wrapper.element)).toEqual([])

    await button(wrapper, 'Move section 2 up').trigger('click')
    expect(useFormsStore().draft!.sections[0]!.questions[0]!.key).toBe('qartist1')
  })

  it('won’t save a condition naming a question below it, and marks it', async () => {
    const wrapper = await mountBuilder()
    vi.spyOn(useUiStore(), 'notify')
    await button(wrapper, 'Move question 1 down').trigger('click')
    await button(wrapper, 'Save Questions').trigger('click')
    await flushPromises()
    expect(api.PUT).not.toHaveBeenCalled()
    expect(shown(wrapper, /Some questions need another look/)).toBe(1)
    const flagged = questions(wrapper)[0]!
    // Marked as a screen reader hears it: in the name of the control that opens it.
    expect(nameOf(toggleOf(flagged))).toContain('Needs a look')
    expect(flagged.text()).toContain('Needs a look')
    expect(isExpanded(flagged)).toBe(true)
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('saves the questions', async () => {
    const wrapper = await mountBuilder()
    await byRole(wrapper, 'textbox', { name: 'Title' }).setValue('Who You Are')
    api.PUT.mockResolvedValueOnce(ok(formDetail({ revision: 3 })))
    await button(wrapper, 'Save Questions').trigger('click')
    await flushPromises()
    expect(api.PUT).toHaveBeenCalledOnce()
    expect(shown(wrapper, 'Saved')).toBe(1)
  })

  it('previews the form as a visitor answers it', async () => {
    const wrapper = await mountBuilder()
    await button(wrapper, 'Preview').trigger('click')
    const dialog = byRole(page(), 'dialog', { name: 'Preview: Commission Request' })
    expect(nameOf(byRole(dialog, 'heading', { level: 2 }))).toBe('Preview: Commission Request')
    expect(dialog.text()).not.toContain('Who drew it?')
    await byRole(dialog, 'radio', { name: 'Yes' }).trigger('click')
    expect(dialog.text()).toContain('Who drew it?')
    expect(await axeFindings(wrapper.element)).toEqual([])
    await button(dialog, 'Close').trigger('click')
    expect(hasRole(page(), 'dialog')).toBe(false)
  })

  it('says when the questions were saved from another page', async () => {
    const wrapper = await mountBuilder()
    useFormsStore().changedElsewhere = true
    await flushPromises()
    expect(shown(wrapper, /saved from another page/)).toBe(1)
    api.GET.mockResolvedValueOnce(ok(formDetail({ revision: 4 })))
    await button(wrapper, 'Read Them Again').trigger('click')
    await flushPromises()
    expect(useFormsStore().draftRevision).toBe(4)
    expect(shown(wrapper, /saved from another page/)).toBe(0)
  })
})
