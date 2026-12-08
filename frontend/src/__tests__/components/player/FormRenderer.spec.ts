import { describe, it, expect, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import type { FormDefinition } from '@/api/client'
import FormRenderer from '@/components/player/FormRenderer.vue'
import type { Answers } from '@/lib/formLogic'
import { axeFindings } from '@/__tests__/axe'
import { everyTypeDefinition, formDefinition } from '@/__tests__/formFixtures'
import { soon } from '../../../../../shared/test/web/wait.js'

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

describe('FormRenderer', () => {
  it('shows a conditional question only while its condition holds', async () => {
    const wrapper = await mountRenderer(formDefinition())
    expect(wrapper.find('h3').text()).toBe('About You')
    expect(wrapper.text()).toContain('Have you commissioned us before?')
    expect(wrapper.text()).not.toContain('Who drew it?')
    expect(await axeFindings(wrapper.element)).toEqual([])

    await wrapper.find('input[value="oyes0001"]').setValue(true)
    expect(answers(wrapper)).toEqual({ qbefore1: 'oyes0001' })
    expect(wrapper.find('label[for$="-qartist1"]').text()).toContain('Who drew it?')
    expect(await axeFindings(wrapper.element)).toEqual([])

    await wrapper.find('input[type="text"]').setValue('Yao Shi')
    await wrapper.find('input[value="ono00001"]').setValue(true)
    expect(wrapper.text()).not.toContain('Who drew it?')
    // A hidden question keeps its answer, for if it shows again; the page sends only what shows.
    expect(answers(wrapper)).toEqual({ qbefore1: 'ono00001', qartist1: 'Yao Shi' })
  })

  it('heads its sections one level below the form', async () => {
    const wrapper = mount(FormRenderer, {
      props: { definition: formDefinition(), answers: {}, headingLevel: 4 },
    })
    await flushPromises()
    expect(wrapper.find('h4').text()).toBe('About You')
  })

  it('shows each problem beside its question and focuses the first', async () => {
    const wrapper = await mountRenderer(formDefinition(), {
      answers: { qbefore1: 'oyes0001' },
      problems: { qartist1: 'Answer this question.' },
    })
    const artist = wrapper.find('[data-question="qartist1"]')
    expect(artist.classes()).toContain('is-invalid')
    const input = artist.find('input')
    expect(input.attributes('aria-invalid')).toBe('true')
    const problem = artist.find('.form-question-problem')
    expect(problem.text()).toBe('Answer this question.')
    expect(input.attributes('aria-describedby')).toContain(problem.attributes('id'))
    expect(await axeFindings(wrapper.element)).toEqual([])

    Element.prototype.scrollIntoView = vi.fn()
    await (wrapper.vm as unknown as { focusFirstProblem: () => Promise<void> }).focusFirstProblem()
    expect(document.activeElement).toBe(input.element)
    wrapper.unmount()
  })

  it('renders every question type, labeled, and an untitled section without a heading', async () => {
    const wrapper = await mountRenderer(everyTypeDefinition())
    expect(wrapper.find('.form-renderer-group').exists()).toBe(true)
    expect(wrapper.find('h3').exists()).toBe(false)
    await soon(() => expect(wrapper.find('.form-question--statement strong').text()).toBe('first'))
    expect(wrapper.find('input[placeholder="Your name"]').exists()).toBe(true)
    expect(wrapper.find('textarea').exists()).toBe(true)
    expect(wrapper.find('[data-question="qscale"]').text()).toContain('1: Bad')
    expect(wrapper.find('[data-question="qscale"]').text()).toContain('5: Good')
    expect(await axeFindings(wrapper.element)).toEqual([])
  })
})

describe('FormRendererQuestion answers', () => {
  it('holds each answer as the server reads it', async () => {
    const wrapper = await mountRenderer(everyTypeDefinition())
    const q = (key: string) => wrapper.find(`[data-question="${key}"]`)

    await q('qshortte').find('input').setValue('Tara')
    await q('qlongtex').find('textarea').setValue('Long words')
    await q('qnumber').find('input').setValue('7')
    await q('qsinglec').find('input[value="singopt2"]').setValue(true)
    await q('qdropdow').find('select').setValue('dropopt1')
    // Picked out of order, kept in the options' order.
    await q('qmultich').find('input[value="multopt2"]').setValue(true)
    await q('qmultich').find('input[value="multopt1"]').setValue(true)
    await q('qyesno').findAll('input')[1]!.setValue(true)
    await q('qscale').find('input[value="4"]').setValue(true)
    await q('qdate').find('input').setValue('2026-12-24')
    await q('qcharact').find('input').setValue('Y’shtola')
    await q('qcharact').find('select').setValue('Balmung')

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
    await q('qmultich').find('input[value="multopt1"]').setValue(false)
    await q('qnumber').find('input').setValue('')
    expect(answers(wrapper).qmultich).toEqual(['multopt2'])
    expect(answers(wrapper).qnumber).toBeNull()
    expect(await axeFindings(wrapper.element)).toEqual([])
  })

  it('marks a required question and keeps the mark from its name', async () => {
    const wrapper = await mountRenderer(formDefinition())
    const legend = wrapper.find('[data-question="qbefore1"] legend')
    expect(legend.find('[aria-hidden="true"]').text()).toBe('*')
    expect(legend.find('.sr-only').text()).toBe('(required)')
  })
})
