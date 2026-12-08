import { describe, it, expect } from 'vitest'
import type { FormDefinition, FormQuestion } from '@/api/client'
import {
  checkResponse,
  conditionProblems,
  copyQuestion,
  fitType,
  isDate,
  newKey,
  newQuestion,
  opLabel,
  opsFor,
  problemTarget,
  problemsByKey,
  questionsAbove,
  removeRulesNaming,
  rulesNaming,
  textLimit,
  visible,
} from '@/lib/formLogic'
// The cases the server's tests read too (backend/internal/forms), so the two can't drift.
import fixture from '../../../../backend/internal/forms/testdata/visibility.json'

interface Case {
  name: string
  answers: Record<string, unknown>
  visible: string[]
  kept: Record<string, unknown>
  problems: string[]
}

const definition = fixture.definition as unknown as FormDefinition
const cases = fixture.cases as unknown as Case[]

function shown(answers: Record<string, unknown>): string[] {
  return Object.entries(visible(definition, answers))
    .filter(([, show]) => show)
    .map(([key]) => key)
    .sort()
}

describe('formLogic against the shared fixture', () => {
  for (const c of cases) {
    it(c.name, () => {
      expect(shown(c.answers)).toEqual([...c.visible].sort())
      const { kept, problems } = checkResponse(definition, c.answers)
      expect(kept).toEqual(c.kept)
      expect(problems.map((p) => p.path).sort()).toEqual([...c.problems].sort())
    })
  }
})

describe('formLogic', () => {
  const choice = (key = 'qchoice1'): FormQuestion => ({
    key,
    type: 'single_choice',
    label: 'Pick',
    help: '',
    required: false,
    options: [
      { key: 'oa000001', label: 'A' },
      { key: 'ob000001', label: 'B' },
    ],
  })
  const text = (key: string): FormQuestion => ({
    key,
    type: 'short_text',
    label: 'Say',
    help: '',
    required: false,
  })

  it('makes keys of 8 lowercase letters and digits', () => {
    for (let i = 0; i < 50; i++) {
      expect(newKey()).toMatch(/^[a-z0-9]{8}$/)
    }
  })

  it('reads dates strictly', () => {
    expect(isDate('2026-12-08')).toBe(true)
    expect(isDate('2026-02-30')).toBe(false)
    expect(isDate('2026-1-08')).toBe(false)
  })

  it('fits a question to its type as it changes', () => {
    const q = newQuestion('single_choice')
    expect(q.options).toHaveLength(2)
    const kept = q.options
    q.type = 'multi_choice'
    fitType(q)
    expect(q.options).toBe(kept)
    expect(q.settings).toEqual({ minPicks: 0, maxPicks: 0 })
    q.type = 'scale'
    fitType(q)
    expect(q.options).toBeUndefined()
    expect(q.settings).toEqual({ from: 1, to: 5, lowLabel: '', highLabel: '' })
    q.required = true
    q.type = 'statement'
    fitType(q)
    expect(q.settings).toBeUndefined()
    expect(q.required).toBe(false)
  })

  it('copies a question under new keys', () => {
    const q = choice()
    const copy = copyQuestion(q)
    expect(copy.key).not.toBe(q.key)
    expect(copy.options?.map((o) => o.label)).toEqual(['A', 'B'])
    expect(copy.options?.[0]?.key).not.toBe('oa000001')
  })

  it('offers the tests each type takes, worded for dates', () => {
    expect(opsFor('multi_choice')).toEqual(['answered', 'not_answered', 'includes', 'excludes'])
    expect(opsFor('long_text')).toEqual(['answered', 'not_answered'])
    expect(opLabel('more_than', 'date')).toBe('is after')
    expect(opLabel('more_than', 'number')).toBe('is more than')
  })

  it('holds a text answer to its limit', () => {
    expect(textLimit({ ...text('q1'), settings: { maxLength: 20 } })).toBe(20)
    expect(textLimit({ ...text('q1'), type: 'long_text', settings: { maxLength: 0 } })).toBe(5000)
  })

  it('offers a condition only the questions above it', () => {
    const def: FormDefinition = {
      v: 1,
      sections: [
        { key: 's1aaaaaa', title: '', description: '', questions: [choice('qa000001')] },
        {
          key: 's2bbbbbb',
          title: '',
          description: '',
          questions: [
            text('qb000001'),
            { ...text('qstmt001'), type: 'statement' },
            text('qc000001'),
          ],
        },
      ],
    }
    expect(questionsAbove(def, 's2bbbbbb').map((q) => q.key)).toEqual(['qa000001'])
    expect(questionsAbove(def, 'qc000001').map((q) => q.key)).toEqual(['qa000001', 'qb000001'])
  })

  it('finds conditions that name a question below them or test it wrongly', () => {
    const def: FormDefinition = {
      v: 1,
      sections: [
        {
          key: 's1aaaaaa',
          title: '',
          description: '',
          questions: [
            {
              ...text('qa000001'),
              showIf: { match: 'all', rules: [{ question: 'qb000001', op: 'answered' }] },
            },
            choice('qb000001'),
            {
              ...text('qc000001'),
              showIf: {
                match: 'all',
                rules: [{ question: 'qb000001', op: 'equals', value: 'ozzzzzz1' }],
              },
            },
            {
              ...text('qd000001'),
              showIf: { match: 'all', rules: [{ question: 'qb000001', op: 'includes' }] },
            },
            {
              ...text('qe000001'),
              showIf: {
                match: 'any',
                rules: [{ question: 'qb000001', op: 'equals', value: 'oa000001' }],
              },
            },
          ],
        },
      ],
    }
    const problems = conditionProblems(def)
    expect(Object.keys(problems).sort()).toEqual(['qa000001', 'qc000001', 'qd000001'])
    expect(problems.qa000001).toContain('isn’t above it')
  })

  it('counts and takes out the rules naming a question or one of its options', () => {
    const def: FormDefinition = {
      v: 1,
      sections: [
        {
          key: 's1aaaaaa',
          title: '',
          description: '',
          showIf: undefined,
          questions: [
            choice('qb000001'),
            {
              ...text('qc000001'),
              showIf: {
                match: 'any',
                rules: [
                  { question: 'qb000001', op: 'equals', value: 'oa000001' },
                  { question: 'qb000001', op: 'equals', value: 'ob000001' },
                ],
              },
            },
          ],
        },
      ],
    }
    expect(rulesNaming(def, 'qb000001')).toBe(2)
    expect(rulesNaming(def, 'qb000001', 'oa000001')).toBe(1)
    removeRulesNaming(def, 'qb000001', 'oa000001')
    expect(def.sections[0]!.questions[1]!.showIf?.rules).toHaveLength(1)
    removeRulesNaming(def, 'qb000001')
    expect(def.sections[0]!.questions[1]!.showIf).toBeUndefined()
  })

  it('points a server problem at its section or question', () => {
    const def = definition
    expect(
      problemTarget(def, 'body.definition.sections[1].questions[1].showIf.rules[0].value'),
    ).toBe('qcount01')
    expect(problemTarget(def, 'body.definition.sections[2].title')).toBe('s3cccccc')
    expect(problemTarget(def, 'body.definition.v')).toBeNull()
  })

  it('keys a response’s problems by question', () => {
    expect(
      problemsByKey([
        { path: 'body.answers.qa000001', message: 'Server says' },
        { path: 'answers.qb000001', message: 'Page says' },
      ]),
    ).toEqual({ qa000001: 'Server says', qb000001: 'Page says' })
  })
})
