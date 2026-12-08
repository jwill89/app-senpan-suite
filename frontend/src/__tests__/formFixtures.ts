/**
 * Forms as the API answers them, for the specs: a commission request whose second
 * question shows only when the first is answered Yes, with fields overridden per test.
 */
import type {
  Form,
  FormDefinition,
  FormDetail,
  FormQuestion,
  FormResponses,
  PublicForm,
} from '@/api/client'

/** One section: "Have you commissioned us before?" (Yes or No), then "Who drew it?" on Yes. */
export function formDefinition(): FormDefinition {
  return {
    v: 1,
    sections: [
      {
        key: 'sabout01',
        title: 'About You',
        description: '',
        questions: [
          {
            key: 'qbefore1',
            type: 'single_choice',
            label: 'Have you commissioned us before?',
            help: '',
            required: true,
            options: [
              { key: 'oyes0001', label: 'Yes' },
              { key: 'ono00001', label: 'No' },
            ],
          },
          {
            key: 'qartist1',
            type: 'short_text',
            label: 'Who drew it?',
            help: 'The artist, as they sign.',
            required: true,
            showIf: {
              match: 'all',
              rules: [{ question: 'qbefore1', op: 'equals', value: 'oyes0001' }],
            },
          },
        ],
      },
    ],
  }
}

/** A question of the given type, with what that type needs to show. */
export function formQuestion(
  type: FormQuestion['type'],
  over: Partial<FormQuestion> = {},
): FormQuestion {
  const options =
    type === 'single_choice' || type === 'multi_choice' || type === 'dropdown'
      ? [
          { key: `${type.slice(0, 4)}opt1`, label: 'Tea' },
          { key: `${type.slice(0, 4)}opt2`, label: 'Coffee' },
        ]
      : undefined
  return {
    key: `q${type.replace('_', '').slice(0, 7)}`,
    type,
    label: `A ${type.replace('_', ' ')} question`,
    help: '',
    required: false,
    ...(options ? { options } : {}),
    ...over,
  }
}

/** Every question type, one each, in one untitled section. */
export function everyTypeDefinition(): FormDefinition {
  return {
    v: 1,
    sections: [
      {
        key: 'severy01',
        title: '',
        description: '',
        questions: [
          formQuestion('statement', { label: 'Read this **first**.' }),
          formQuestion('short_text', { settings: { placeholder: 'Your name' } }),
          formQuestion('long_text'),
          formQuestion('number', { settings: { min: 1, max: 10, whole: true } }),
          formQuestion('single_choice'),
          formQuestion('dropdown'),
          formQuestion('multi_choice'),
          formQuestion('yes_no'),
          formQuestion('scale', {
            settings: { from: 1, to: 5, lowLabel: 'Bad', highLabel: 'Good' },
          }),
          formQuestion('date'),
          formQuestion('character'),
        ],
      },
    ],
  }
}

export function form(over: Partial<Form> = {}): Form {
  return {
    id: 3,
    title: 'Commission Request',
    description: '',
    confirmation: '',
    status: 'open',
    refusal: '',
    availableFrom: null,
    availableTo: null,
    maxResponses: 0,
    responses: 2,
    revision: 2,
    hasLink: true,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    ...over,
  }
}

export function formDetail(over: Partial<FormDetail> = {}): FormDetail {
  return {
    ...form(),
    definition: formDefinition(),
    link: 'https://apps.senpan.cafe/f/abc',
    ...over,
  }
}

export function publicForm(over: Partial<PublicForm> = {}): PublicForm {
  return {
    id: 3,
    title: 'Commission Request',
    description: 'Tell us **what** you would like.',
    availableFrom: null,
    availableTo: null,
    refusal: '',
    refusalMessage: '',
    revision: 2,
    definition: formDefinition(),
    ...over,
  }
}

/** Two responses: Yes with an artist, and No; plus a removed question one of them answered. */
export function formResponses(): FormResponses {
  return {
    columns: [
      {
        key: 'qbefore1',
        label: 'Have you commissioned us before?',
        section: 'About You',
        removed: false,
      },
      { key: 'qartist1', label: 'Who drew it?', section: 'About You', removed: false },
      { key: 'qbudget1', label: 'Budget', section: 'Section 2', removed: true },
    ],
    responses: [
      {
        id: 2,
        submittedAt: '2026-12-08T06:32:44Z',
        revision: 2,
        cells: { qbefore1: 'No' },
      },
      {
        id: 1,
        submittedAt: '2026-12-08T06:32:30Z',
        revision: 1,
        cells: { qbefore1: 'Yes', qartist1: 'Yao Shi', qbudget1: '500,000' },
      },
    ],
  }
}
