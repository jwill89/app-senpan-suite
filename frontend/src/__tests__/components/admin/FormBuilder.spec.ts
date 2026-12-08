import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises, mount, type DOMWrapper, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

// The builder saves through the API client; only its calls are faked (unwrap is the real one).
const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) })
const api = vi.hoisted(() => ({ GET: vi.fn(), PUT: vi.fn() }))
vi.mock('@/api/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api,
}))

import FormBuilderCanvas from '@/components/admin/FormBuilderCanvas.vue'
import { useFormsStore } from '@/stores/forms'
import { useUiStore } from '@/stores/ui'
import { axeFindings } from '@/__tests__/axe'
import { formDetail } from '@/__tests__/formFixtures'

const MarkdownEditor = {
  props: ['modelValue'],
  emits: ['update:modelValue'],
  template:
    '<textarea :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
}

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

const button = (w: VueWrapper | DOMWrapper<Element>, label: string) =>
  w.find(`button[aria-label="${label}"]`)
const byText = (w: VueWrapper | DOMWrapper<Element>, text: string) => {
  const found = w.findAll('button').find((b) => b.text().includes(text))
  if (!found) {
    throw new Error(`no button "${text}"`)
  }
  return found
}
const questions = (w: VueWrapper) => w.findAll('.form-builder-question')

describe('FormBuilderCanvas', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('shows each section and its questions, closed, with what marks them', async () => {
    const wrapper = await mountBuilder()
    expect(wrapper.find('h4').text()).toBe('Section 1: About You')
    const [first, second] = questions(wrapper)
    expect(first!.text()).toContain('1. Have you commissioned us before?')
    expect(first!.text()).toContain('Single choice')
    expect(first!.text()).toContain('Required')
    expect(second!.text()).toContain('2. Who drew it?')
    expect(second!.text()).toContain('Conditional')
    expect(wrapper.find('.form-builder-question-editor').exists()).toBe(false)
    expect(wrapper.find('.form-builder-bar').text()).toContain('Saved')
    expect(byText(wrapper, 'Save Questions').attributes('disabled')).toBeDefined()
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })

  it('opens a question and edits it in place', async () => {
    const wrapper = await mountBuilder()
    const toggle = wrapper.find('.form-builder-question-toggle')
    await toggle.trigger('click')
    expect(toggle.attributes('aria-expanded')).toBe('true')
    const editor = wrapper.find('.form-builder-question-editor')
    expect(
      editor
        .findAll('.form-builder-option input')
        .map((i) => (i.element as HTMLInputElement).value),
    ).toEqual(['Yes', 'No'])
    expect(await axeFindings(wrapper.element)).toEqual([])

    await editor.find('input[type="text"]').setValue('Commissioned us before?')
    const forms = useFormsStore()
    expect(forms.draft?.sections[0]?.questions[0]?.label).toBe('Commissioned us before?')
    expect(wrapper.find('.form-builder-bar').text()).toContain('Unsaved changes')
    expect(byText(wrapper, 'Save Questions').attributes('disabled')).toBeUndefined()

    await byText(editor, 'Add Option').trigger('click')
    expect(forms.draft?.sections[0]?.questions[0]?.options?.map((o) => o.label)).toEqual([
      'Yes',
      'No',
      'Option 3',
    ])
    wrapper.unmount()
  })

  it('adds a question of the picked type at the end of its section, open', async () => {
    const wrapper = await mountBuilder()
    await wrapper.find('#form-section-sabout01-new-type').setValue('dropdown')
    await byText(wrapper, 'Add Question').trigger('click')
    const added = useFormsStore().draft!.sections[0]!.questions[2]!
    expect(added.type).toBe('dropdown')
    expect(added.options).toHaveLength(2)
    expect(questions(wrapper)[2]!.classes()).toContain('is-expanded')
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })

  it('changes the type of a question, fitting what it holds', async () => {
    const wrapper = await mountBuilder()
    await questions(wrapper)[1]!.find('.form-builder-question-toggle').trigger('click')
    await wrapper.find('.form-builder-question-editor select').setValue('scale')
    const q = useFormsStore().draft!.sections[0]!.questions[1]!
    expect(q.type).toBe('scale')
    expect(q.settings).toMatchObject({ from: 1, to: 5 })
    expect(wrapper.find('.form-builder-question-editor').text()).toContain('Low end')
    wrapper.unmount()
  })

  it('shows a question’s condition and changes it', async () => {
    const wrapper = await mountBuilder()
    // Nothing is above the first question, so it can't be made conditional.
    await wrapper.find('.form-builder-question-toggle').trigger('click')
    const firstEditor = questions(wrapper)[0]!.find('.form-builder-question-editor')
    expect(byText(firstEditor, 'Show this question only when').attributes('disabled')).toBeDefined()

    await questions(wrapper)[1]!.find('.form-builder-question-toggle').trigger('click')
    const second = questions(wrapper)[1]!
    const rules = second.find('.form-builder-condition-rules')
    expect(rules.find('legend').text()).toBe('Show this question only when')
    expect((rules.find('#qartist1-rule-0-question').element as HTMLSelectElement).value).toBe(
      'qbefore1',
    )
    expect((rules.find('#qartist1-rule-0-op').element as HTMLSelectElement).value).toBe('equals')
    expect(await axeFindings(wrapper.element)).toEqual([])

    const rule = () => useFormsStore().draft!.sections[0]!.questions[1]!.showIf?.rules[0]
    await rules.find('#qartist1-rule-0-value').setValue('ono00001')
    expect(rule()).toEqual({ question: 'qbefore1', op: 'equals', value: 'ono00001' })
    await rules.find('#qartist1-rule-0-op').setValue('answered')
    expect(rule()).toEqual({ question: 'qbefore1', op: 'answered' })
    expect(rules.find('#qartist1-rule-0-value').exists()).toBe(false)

    await byText(rules, 'Always Show').trigger('click')
    expect(useFormsStore().draft!.sections[0]!.questions[1]!.showIf).toBeUndefined()
    await byText(second, 'Show this question only when').trigger('click')
    expect(rule()).toEqual({ question: 'qbefore1', op: 'equals', value: 'oyes0001' })
    wrapper.unmount()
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
    wrapper.unmount()
  })

  it('asks before removing an option a condition tests', async () => {
    const wrapper = await mountBuilder()
    const confirm = vi.spyOn(useUiStore(), 'confirm').mockResolvedValue(false)
    await wrapper.find('.form-builder-question-toggle').trigger('click')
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
    wrapper.unmount()
  })

  it('moves a question into the next section at the end of its own', async () => {
    const wrapper = await mountBuilder()
    await byText(wrapper, 'Add Section').trigger('click')
    expect(wrapper.findAll('h4').map((h) => h.text())).toEqual([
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
    wrapper.unmount()
  })

  it('won’t save a condition naming a question below it, and marks it', async () => {
    const wrapper = await mountBuilder()
    vi.spyOn(useUiStore(), 'notify')
    await button(wrapper, 'Move question 1 down').trigger('click')
    await byText(wrapper, 'Save Questions').trigger('click')
    await flushPromises()
    expect(api.PUT).not.toHaveBeenCalled()
    expect(wrapper.find('.form-alert-danger').text()).toContain('Some questions need another look')
    const flagged = questions(wrapper)[0]!
    expect(flagged.classes()).toContain('is-invalid')
    expect(flagged.text()).toContain('Needs a look')
    expect(flagged.classes()).toContain('is-expanded')
    expect(await axeFindings(wrapper.element)).toEqual([])
    wrapper.unmount()
  })

  it('saves the questions', async () => {
    const wrapper = await mountBuilder()
    await wrapper.find('input[type="text"]').setValue('Who You Are')
    api.PUT.mockResolvedValueOnce(ok(formDetail({ revision: 3 })))
    await byText(wrapper, 'Save Questions').trigger('click')
    await flushPromises()
    expect(api.PUT).toHaveBeenCalledOnce()
    expect(wrapper.find('.form-builder-bar').text()).toContain('Saved')
    wrapper.unmount()
  })

  it('previews the form as a visitor answers it', async () => {
    const wrapper = await mountBuilder()
    await byText(wrapper, 'Preview').trigger('click')
    const dialog = wrapper.find('[role="dialog"]')
    expect(dialog.find('h3').text()).toBe('Preview: Commission Request')
    expect(dialog.text()).not.toContain('Who drew it?')
    await dialog.find('input[value="oyes0001"]').setValue(true)
    expect(dialog.text()).toContain('Who drew it?')
    expect(await axeFindings(wrapper.element)).toEqual([])
    await byText(dialog, 'Close').trigger('click')
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('says when the questions were saved from another page', async () => {
    const wrapper = await mountBuilder()
    useFormsStore().changedElsewhere = true
    await flushPromises()
    expect(wrapper.find('.form-alert-warning').text()).toContain('saved from another page')
    api.GET.mockResolvedValueOnce(ok(formDetail({ revision: 4 })))
    await byText(wrapper, 'Read Them Again').trigger('click')
    await flushPromises()
    expect(useFormsStore().draftRevision).toBe(4)
    expect(wrapper.find('.form-alert-warning').exists()).toBe(false)
    wrapper.unmount()
  })
})
