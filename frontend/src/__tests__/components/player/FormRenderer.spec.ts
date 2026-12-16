import { afterEach, describe, it, expect, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import type { FormDefinition } from '@/api/client'
import FormRenderer from '@/components/player/FormRenderer.vue'
import type { Answers } from '@/lib/formLogic'
import { axeFindings } from '@/__tests__/axe'
import { everyTypeDefinition, formDefinition } from '@/__tests__/formFixtures'
import { allByRole, byRole, byText, hasRole, nameOf } from '@/__tests__/queries'
import { soon } from '../../../../../shared/test/web/wait.js'

// Each test's renderer leaves the page after it, so no two hold the same ids (and so the same
// labels) at once.
enableAutoUnmount(afterEach)

/** Mounts the renderer with its answers held the way a page holds them. */
async function mountRenderer(
  definition: FormDefinition,
  props: { problems?: Record<string, string>; answers?: Answers } = {},
): Promise<VueWrapper> {
  const wrapper: VueWrapper = mount(FormRenderer, {
    props: {
      definition,
      answers: props.answers ?? {},
      problems: props.problems ?? {},
      'onUpdate:answers': (answers: Answers) => wrapper.setProps({ answers }),
    },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

const answers = (w: VueWrapper): Answers => (w.vm.$props as { answers: Answers }).answers

/** A question answered with several controls: a group named by its question. */
const question = (w: VueWrapper, name: string | RegExp) => byRole(w, 'group', { name })

/** The one line set in bold (strong emphasis) in the Markdown shown: the text inside `**`. */
function bold(w: VueWrapper, text: string): string {
  const found = byText(w, text)
  return found.element.tagName === 'STRONG' ? found.text() : ''
}

describe('FormRenderer', () => {
  it('shows a conditional question only while its condition holds', async () => {
    const wrapper = await mountRenderer(formDefinition())
    expect(nameOf(byRole(wrapper, 'heading', { level: 3 }))).toBe('About You')
    expect(wrapper.text()).toContain('Have you commissioned us before?')
    expect(wrapper.text()).not.toContain('Who drew it?')
    expect(await axeFindings(wrapper.element)).toEqual([])

    const before = question(wrapper, /^Have you commissioned us before\?/)
    await byRole(before, 'radio', { name: 'Yes' }).setValue(true)
    expect(answers(wrapper)).toEqual({ qbefore1: 'oyes0001' })
    // Shown, and labeled by its question.
    const artist = byRole(wrapper, 'textbox', { name: 'Who drew it?' })
    expect(await axeFindings(wrapper.element)).toEqual([])

    await artist.setValue('Yao Shi')
    await byRole(before, 'radio', { name: 'No' }).setValue(true)
    expect(wrapper.text()).not.toContain('Who drew it?')
    // A hidden question keeps its answer, for if it shows again; the page sends only what shows.
    expect(answers(wrapper)).toEqual({ qbefore1: 'ono00001', qartist1: 'Yao Shi' })
  })

  it('heads its sections one level below the form', async () => {
    const wrapper = mount(FormRenderer, {
      props: { definition: formDefinition(), answers: {}, headingLevel: 4 },
    })
    await flushPromises()
    expect(nameOf(byRole(wrapper, 'heading', { level: 4 }))).toBe('About You')
  })

  it('shows each problem beside its question and focuses the first', async () => {
    const wrapper = await mountRenderer(formDefinition(), {
      answers: { qbefore1: 'oyes0001' },
      problems: { qartist1: 'Answer this question.' },
    })
    // Marked invalid as assistive technology reads it, with the problem in its description.
    const input = byRole(wrapper, 'textbox', { name: 'Who drew it?' })
    expect(input.attributes('aria-invalid')).toBe('true')
    const problem = byText(wrapper, 'Answer this question.')
    expect(input.attributes('aria-describedby')).toContain(problem.attributes('id'))
    expect(await axeFindings(wrapper.element)).toEqual([])

    Element.prototype.scrollIntoView = vi.fn()
    await (wrapper.vm as unknown as { focusFirstProblem: () => Promise<void> }).focusFirstProblem()
    expect(document.activeElement).toBe(input.element)
    wrapper.unmount()
  })

  it('renders every question type, labeled, and an untitled section without a heading', async () => {
    const wrapper = await mountRenderer(everyTypeDefinition())
    // The untitled section holds its questions with no heading and no group around them.
    expect(hasRole(wrapper, 'heading')).toBe(false)
    const shortText = byRole(wrapper, 'textbox', { name: 'A short text question' })
    expect(allByRole(wrapper, 'group').some((g) => g.element.contains(shortText.element))).toBe(
      false,
    )
    await soon(() => expect(bold(wrapper, 'first')).toBe('first'))
    expect(shortText.attributes('placeholder')).toBe('Your name')
    expect(byRole(wrapper, 'textbox', { name: 'A long text question' }).element.tagName).toBe(
      'TEXTAREA',
    )
    expect(question(wrapper, 'A scale question').text()).toContain('1: Bad')
    expect(question(wrapper, 'A scale question').text()).toContain('5: Good')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })
})

describe('FormRendererQuestion answers', () => {
  it('holds each answer as the server reads it', async () => {
    const wrapper = await mountRenderer(everyTypeDefinition())
    const field = (role: string, name: string) => byRole(wrapper, role, { name })
    const choice = (q: string, role: string, name: string) =>
      byRole(question(wrapper, q), role, { name })

    await field('textbox', 'A short text question').setValue('Tara')
    await field('textbox', 'A long text question').setValue('Long words')
    await field('spinbutton', 'A number question').setValue('7')
    await choice('A single choice question', 'radio', 'Coffee').setValue(true)
    await field('combobox', 'A dropdown question').setValue('dropopt1')
    // Picked out of order, kept in the options' order.
    await choice('A multi choice question', 'checkbox', 'Coffee').setValue(true)
    await choice('A multi choice question', 'checkbox', 'Tea').setValue(true)
    await choice('A yes no question', 'radio', 'No').setValue(true)
    await choice('A scale question', 'radio', '4').setValue(true)
    await field('textbox', 'A date question').setValue('2026-12-24')
    await choice('A character question', 'textbox', 'Character Name').setValue('Y’shtola')
    await byRole(question(wrapper, 'A character question'), 'combobox').setValue('Balmung')

    expect(answers(wrapper)).toEqual({
      qshortte: 'Tara',
      qlongtex: 'Long words',
      qnumber: 7,
      qsinglec: 'singopt2',
      qdropdow: 'dropopt1',
      qmultich: ['multopt1', 'multopt2'],
      qyesno: false,
      qscale: 4,
      qdate: '2026-12-24',
      qcharact: { name: 'Y’shtola', world: 'Balmung' },
    })

    // Unpicking an option and clearing a number.
    await choice('A multi choice question', 'checkbox', 'Tea').setValue(false)
    await field('spinbutton', 'A number question').setValue('')
    expect(answers(wrapper).qmultich).toEqual(['multopt2'])
    expect(answers(wrapper).qnumber).toBeNull()
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('marks a required question and keeps the mark from its name', async () => {
    const wrapper = await mountRenderer(formDefinition())
    // Named as a screen reader reads it: "(required)", and not the mark.
    const before = question(wrapper, 'Have you commissioned us before? (required)')
    expect(byText(before, '*').attributes('aria-hidden')).toBe('true')
    // Read but not shown: visually hidden text has no ARIA state to test, only its class.
    expect(byText(before, '(required)').classes()).toContain('sr-only')
  })
})
