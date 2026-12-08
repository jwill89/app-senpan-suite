/**
 * A staff-built form's rules, as the page needs them: which sections and questions
 * show for the answers so far, and whether a response is complete. They mirror
 * backend/internal/forms (Visible and CheckResponse), so the page shows and checks
 * what the server will; both test suites read backend/internal/forms/testdata/
 * visibility.json, so the two can't drift apart unnoticed. The server checks every
 * response again, and its answer is the one that counts.
 *
 * The rest is the builder's: new keys, sections and questions, which questions a
 * condition may name, and where a condition names one it can't.
 */
import type {
  FormCondition,
  FormDefinition,
  FormQuestion,
  FormRule,
  FormSectionDef,
} from '@/api/client'

export type QuestionType = FormQuestion['type']
export type RuleOp = FormRule['op']

/** The answers given so far, by question key, as the page holds them. */
export type Answers = Record<string, unknown>

/** A character question's answer. */
export interface CharacterAnswer {
  name: string
  world: string
}

/** Something wrong with a response: `answers.<key>`, and what. */
export interface FormProblem {
  path: string
  message: string
}

/** The limits a definition is held to (internal/forms). */
export const MAX_SECTIONS = 50
export const MAX_QUESTIONS = 200
export const MAX_OPTIONS = 50
export const MAX_RULES = 10
export const MAX_SHORT_TEXT = 500
export const MAX_LONG_TEXT = 5000
export const MAX_NAME_LENGTH = 60

/** The question types, in the order the builder offers them. */
export const QUESTION_TYPES: readonly { value: QuestionType; label: string }[] = [
  { value: 'short_text', label: 'Short text' },
  { value: 'long_text', label: 'Long text' },
  { value: 'single_choice', label: 'Single choice' },
  { value: 'dropdown', label: 'Dropdown' },
  { value: 'multi_choice', label: 'Multiple choice' },
  { value: 'yes_no', label: 'Yes or no' },
  { value: 'number', label: 'Number' },
  { value: 'scale', label: 'Scale' },
  { value: 'date', label: 'Date' },
  { value: 'character', label: 'Character (name and world)' },
  { value: 'statement', label: 'Statement (text, no answer)' },
]

export function typeLabel(t: QuestionType): string {
  return QUESTION_TYPES.find((q) => q.value === t)?.label ?? t
}

/** Whether a question of type t takes an answer: every type but a statement. */
export function answerable(t: QuestionType): boolean {
  return t !== 'statement'
}

/** Whether a question of type t has options. */
export function hasOptions(t: QuestionType): boolean {
  return t === 'single_choice' || t === 'dropdown' || t === 'multi_choice'
}

/** The tests a rule about a question of type t may use. */
export function opsFor(t: QuestionType): RuleOp[] {
  const ops: RuleOp[] = ['answered', 'not_answered']
  switch (t) {
    case 'single_choice':
    case 'dropdown':
    case 'yes_no':
    case 'short_text':
      ops.push('equals', 'not_equals')
      break
    case 'number':
    case 'scale':
    case 'date':
      ops.push('equals', 'not_equals', 'more_than', 'less_than', 'at_least', 'at_most')
      break
    case 'multi_choice':
      ops.push('includes', 'excludes')
      break
    default:
      break
  }
  return ops
}

/** Whether a rule's test compares against a value. */
export function takesValue(op: RuleOp): boolean {
  return op !== 'answered' && op !== 'not_answered'
}

/** How a test reads in the condition editor, for a question of type t. */
export function opLabel(op: RuleOp, t: QuestionType): string {
  if (t === 'date') {
    const dated: Partial<Record<RuleOp, string>> = {
      more_than: 'is after',
      less_than: 'is before',
      at_least: 'is on or after',
      at_most: 'is on or before',
    }
    const label = dated[op]
    if (label) {
      return label
    }
  }
  const labels: Record<RuleOp, string> = {
    answered: 'is answered',
    not_answered: 'is not answered',
    equals: 'is',
    not_equals: 'is not',
    includes: 'includes',
    excludes: 'does not include',
    more_than: 'is more than',
    less_than: 'is less than',
    at_least: 'is at least',
    at_most: 'is at most',
  }
  return labels[op]
}

// -- What shows, and what a response keeps ----------------------------------------

interface Walked {
  visible: Record<string, boolean>
  kept: Answers
  questions: Map<string, FormQuestion>
  problems: FormProblem[]
}

/**
 * Which sections and questions show, by key, given the answers so far. One pass down
 * the form: a condition names only questions above what it decides, and a question
 * that doesn't show counts as unanswered, so a chain of conditions resolves at once.
 */
export function visible(def: FormDefinition, answers: Answers): Record<string, boolean> {
  return walk(def, answers).visible
}

/**
 * The answers a response keeps, and what is wrong with it, as the server judges it:
 * answers to questions that don't show are dropped, required holds only for questions
 * that show, each answer must fit its question, and a key no question has is refused.
 * The kept answers are what the page sends.
 */
export function checkResponse(
  def: FormDefinition,
  answers: Answers,
): { kept: Answers; problems: FormProblem[] } {
  const w = walk(def, answers)
  for (const key of Object.keys(answers)) {
    if (!w.questions.has(key)) {
      w.problems.push({ path: `answers.${key}`, message: 'This form has no such question.' })
    }
  }
  return { kept: w.kept, problems: w.problems }
}

function walk(def: FormDefinition, answers: Answers): Walked {
  const w: Walked = { visible: {}, kept: {}, questions: new Map(), problems: [] }
  for (const s of def.sections) {
    const shows = holds(w, s.showIf)
    w.visible[s.key] = shows
    for (const q of s.questions) {
      const show = shows && holds(w, q.showIf)
      w.visible[q.key] = show
      if (!answerable(q.type)) {
        continue
      }
      w.questions.set(q.key, q)
      if (!show) {
        continue
      }
      const path = `answers.${q.key}`
      const [value, answered, message] = answer(q, answers[q.key])
      if (message) {
        w.problems.push({ path, message })
      } else if (answered) {
        w.kept[q.key] = value
      } else if (q.required) {
        w.problems.push({ path, message: 'This question needs an answer.' })
      }
    }
  }
  return w
}

/** Whether cond holds on the answers kept so far; no condition always does. */
function holds(w: Walked, cond: FormCondition | undefined): boolean {
  if (!cond) {
    return true
  }
  const any = cond.match === 'any'
  for (const r of cond.rules) {
    const ok = rule(w, r)
    if (any && ok) {
      return true
    }
    if (!any && !ok) {
      return false
    }
  }
  return !any
}

function rule(w: Walked, r: FormRule): boolean {
  const q = w.questions.get(r.question)
  const answered = Object.hasOwn(w.kept, r.question)
  const value = w.kept[r.question]
  switch (r.op) {
    case 'answered':
      return answered
    case 'not_answered':
      return !answered
    default:
      break
  }
  if (!q || !answered) {
    return false
  }
  switch (r.op) {
    case 'equals':
      return equal(q, value, r.value)
    case 'not_equals':
      return !equal(q, value, r.value)
    case 'includes':
    case 'excludes': {
      const picked = Array.isArray(value) ? (value as unknown[]) : []
      const has = typeof r.value === 'string' && picked.includes(r.value)
      return has === (r.op === 'includes')
    }
    default: {
      const cmp = compare(q, value, r.value)
      if (cmp === null) {
        return false
      }
      switch (r.op) {
        case 'more_than':
          return cmp > 0
        case 'less_than':
          return cmp < 0
        case 'at_least':
          return cmp >= 0
        default:
          return cmp <= 0
      }
    }
  }
}

function text(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

/** Whether a kept answer to q equals a rule's value. */
function equal(q: FormQuestion, value: unknown, want: unknown): boolean {
  switch (q.type) {
    case 'short_text':
      return text(value).trim().toLowerCase() === text(want).trim().toLowerCase()
    case 'number':
    case 'scale':
    case 'date':
      return compare(q, value, want) === 0
    case 'yes_no':
      return typeof value === 'boolean' && typeof want === 'boolean' && value === want
    default:
      return typeof value === 'string' && typeof want === 'string' && value === want
  }
}

/** Orders a kept answer against a rule's value (below 0, 0, above 0); null when they don't compare. */
function compare(q: FormQuestion, value: unknown, want: unknown): number | null {
  if (q.type === 'date') {
    if (typeof value !== 'string' || typeof want !== 'string') {
      return null
    }
    return value < want ? -1 : value > want ? 1 : 0
  }
  const a = toNumber(value)
  const b = toNumber(want)
  if (a === null || b === null) {
    return null
  }
  return a < b ? -1 : a > b ? 1 : 0
}

function toNumber(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

/** Characters as the server counts them: code points, not UTF-16 units. */
function length(s: string): number {
  let n = 0
  for (const _ of s) {
    n++
  }
  return n
}

/** Whether s is a real date written YYYY-MM-DD. */
export function isDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) {
    return false
  }
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const date = new Date(Date.UTC(y, mo - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d
}

/** The most characters a text question's answer may hold. */
export function textLimit(q: FormQuestion): number {
  const limit = q.type === 'long_text' ? MAX_LONG_TEXT : MAX_SHORT_TEXT
  const own = q.settings?.maxLength ?? 0
  return own > 0 && own < limit ? own : limit
}

/** A scale question's ends. */
export function scaleRange(q: FormQuestion): [from: number, to: number] {
  return [q.settings?.from ?? 0, q.settings?.to ?? 0]
}

function hasOption(q: FormQuestion, key: string): boolean {
  return (q.options ?? []).some((o) => o.key === key)
}

/** n as briefly as it reads: 3, 2.5, -0.25. */
function formatNumber(n: number): string {
  return String(n)
}

/** Reads v as an answer to q: its kept form, whether it answers q at all, and what is wrong. */
function answer(q: FormQuestion, v: unknown): [unknown, boolean, string] {
  if (v === undefined || v === null) {
    return [null, false, '']
  }
  switch (q.type) {
    case 'short_text':
    case 'long_text': {
      if (typeof v !== 'string') {
        return [null, false, 'Answer with text.']
      }
      const s = v.trim()
      const limit = textLimit(q)
      if (length(s) > limit) {
        return [null, false, `This is at most ${String(limit)} characters.`]
      }
      return [s, s !== '', '']
    }
    case 'number':
      return numberAnswer(q, v)
    case 'single_choice':
    case 'dropdown':
      if (typeof v !== 'string' || (v !== '' && !hasOption(q, v))) {
        return [null, false, 'Pick one of the options.']
      }
      return [v, v !== '', '']
    case 'multi_choice':
      return picks(q, v)
    case 'yes_no':
      return typeof v === 'boolean' ? [v, true, ''] : [null, false, 'Answer yes or no.']
    case 'scale': {
      const n = toNumber(v)
      const [from, to] = scaleRange(q)
      if (n === null || !Number.isInteger(n) || n < from || n > to) {
        return [null, false, `Pick a number from ${String(from)} to ${String(to)}.`]
      }
      return [n, true, '']
    }
    case 'date':
      return dateAnswer(q, v)
    case 'character':
      return characterAnswer(v)
    default:
      return [null, false, 'This question takes no answer.']
  }
}

function numberAnswer(q: FormQuestion, v: unknown): [unknown, boolean, string] {
  const n = toNumber(v)
  if (n === null) {
    return [null, false, 'Answer with a number.']
  }
  const s = q.settings ?? {}
  if (s.whole && !Number.isInteger(n)) {
    return [null, false, 'Answer with a whole number.']
  }
  if (s.min != null && n < s.min) {
    return [null, false, `The least this takes is ${formatNumber(s.min)}.`]
  }
  if (s.max != null && n > s.max) {
    return [null, false, `The most this takes is ${formatNumber(s.max)}.`]
  }
  return [n, true, '']
}

function picks(q: FormQuestion, v: unknown): [unknown, boolean, string] {
  if (!Array.isArray(v)) {
    return [null, false, 'Pick from the options.']
  }
  const picked: string[] = []
  for (const item of v as unknown[]) {
    if (typeof item !== 'string' || !hasOption(q, item) || picked.includes(item)) {
      return [null, false, 'Pick from the options, each once.']
    }
    picked.push(item)
  }
  if (picked.length === 0) {
    return [null, false, '']
  }
  const s = q.settings
  if (s?.minPicks && picked.length < s.minPicks) {
    return [null, false, `Pick at least ${String(s.minPicks)}.`]
  }
  if (s?.maxPicks && picked.length > s.maxPicks) {
    return [null, false, `Pick at most ${String(s.maxPicks)}.`]
  }
  return [picked, true, '']
}

function dateAnswer(q: FormQuestion, v: unknown): [unknown, boolean, string] {
  if (typeof v !== 'string') {
    return [null, false, 'Give a date.']
  }
  if (v === '') {
    return [null, false, '']
  }
  if (!isDate(v)) {
    return [null, false, 'Give a date.']
  }
  const earliest = q.settings?.earliest ?? ''
  const latest = q.settings?.latest ?? ''
  if (earliest && v < earliest) {
    return [null, false, `The earliest date this takes is ${earliest}.`]
  }
  if (latest && v > latest) {
    return [null, false, `The latest date this takes is ${latest}.`]
  }
  return [v, true, '']
}

function characterAnswer(v: unknown): [unknown, boolean, string] {
  const refused: [unknown, boolean, string] = [null, false, "Give the character's name and world."]
  if (typeof v !== 'object' || v === null || Array.isArray(v)) {
    return refused
  }
  let name = ''
  let world = ''
  for (const [k, field] of Object.entries(v)) {
    if (typeof field !== 'string') {
      return refused
    }
    if (k === 'name') {
      name = field
    } else if (k === 'world') {
      world = field
    } else {
      return refused
    }
  }
  name = name.trim()
  world = world.trim()
  if (!name && !world) {
    return [null, false, '']
  }
  if (!name || !world) {
    return [null, false, "Give both the character's name and their world."]
  }
  if (length(name) > MAX_NAME_LENGTH || length(world) > MAX_NAME_LENGTH) {
    return [
      null,
      false,
      `A name and a world are at most ${String(MAX_NAME_LENGTH)} characters each.`,
    ]
  }
  return [{ name, world } satisfies CharacterAnswer, true, '']
}

/** A response's problems by question key, for showing each beside its question. */
export function problemsByKey(problems: FormProblem[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const p of problems) {
    const key = p.path.replace(/^(body\.)?answers\./, '')
    out[key] ??= p.message
  }
  return out
}

// -- The builder --------------------------------------------------------------------

const KEY_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'

/** A new key: 8 lowercase letters and digits, as every section, question and option has. */
export function newKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8))
  // 252 is the largest multiple of 36 below 256: bytes at or above it would favor the
  // first letters, so a key made of them is drawn again.
  if (bytes.some((b) => b >= 252)) {
    return newKey()
  }
  return Array.from(bytes, (b) => KEY_ALPHABET[b % KEY_ALPHABET.length]).join('')
}

export function newSection(): FormSectionDef {
  return { key: newKey(), title: '', description: '', questions: [] }
}

/** A new question of type t, with what its type needs to be saved. */
export function newQuestion(t: QuestionType): FormQuestion {
  const q: FormQuestion = { key: newKey(), type: t, label: '', help: '', required: false }
  fitType(q)
  return q
}

/**
 * Makes q's options and settings fit its type, as it changes: a choice question keeps
 * its options when it becomes another choice type, and gets two when it had none; a
 * scale gets its ends. What the new type doesn't take is dropped, as the server would.
 */
export function fitType(q: FormQuestion): void {
  if (hasOptions(q.type)) {
    if (!q.options?.length) {
      q.options = [
        { key: newKey(), label: 'Option 1' },
        { key: newKey(), label: 'Option 2' },
      ]
    }
  } else {
    delete q.options
  }
  const s = q.settings ?? {}
  switch (q.type) {
    case 'short_text':
      q.settings = { maxLength: s.maxLength ?? 0, placeholder: s.placeholder ?? '' }
      break
    case 'long_text':
      q.settings = { maxLength: s.maxLength ?? 0 }
      break
    case 'number':
      q.settings = { min: s.min ?? null, max: s.max ?? null, whole: s.whole ?? false }
      break
    case 'multi_choice':
      q.settings = { minPicks: s.minPicks ?? 0, maxPicks: s.maxPicks ?? 0 }
      break
    case 'scale':
      q.settings = {
        from: s.from ?? 1,
        // A scale ends at 2 or more; 0 is a scale not set up yet.
        to: s.to && s.to >= 2 ? s.to : 5,
        lowLabel: s.lowLabel ?? '',
        highLabel: s.highLabel ?? '',
      }
      break
    case 'date':
      q.settings = { earliest: s.earliest ?? '', latest: s.latest ?? '' }
      break
    default:
      delete q.settings
  }
  if (q.type === 'statement') {
    q.required = false
  }
}

/** A copy of q under new keys (its options' too); its condition is kept. */
export function copyQuestion(q: FormQuestion): FormQuestion {
  const copy = structuredClone(q)
  copy.key = newKey()
  copy.options = copy.options?.map((o) => ({ ...o, key: newKey() }))
  if (!copy.options) {
    delete copy.options
  }
  return copy
}

/** Every question in the form, in order. */
export function allQuestions(def: FormDefinition): FormQuestion[] {
  return def.sections.flatMap((s) => s.questions)
}

/**
 * The questions a condition on `key` (a section's or a question's) may name: those
 * that take an answer above it, in an earlier section or above it in its own.
 */
export function questionsAbove(def: FormDefinition, key: string): FormQuestion[] {
  const above: FormQuestion[] = []
  for (const s of def.sections) {
    if (s.key === key) {
      return above
    }
    for (const q of s.questions) {
      if (q.key === key) {
        return above
      }
      if (answerable(q.type)) {
        above.push(q)
      }
    }
  }
  return above
}

/**
 * What is wrong with the conditions in the form, by the key of the section or question
 * each decides: a rule naming a question below it (or one removed), a test its
 * question's type doesn't take, or a value that isn't one of its question's options.
 * The builder flags each and Save names them; the server refuses them anyway.
 */
export function conditionProblems(def: FormDefinition): Record<string, string> {
  const out: Record<string, string> = {}
  const seen = new Map<string, FormQuestion>()
  const check = (key: string, cond: FormCondition | undefined): void => {
    for (const r of cond?.rules ?? []) {
      const message = ruleProblem(seen.get(r.question), r)
      if (message) {
        out[key] ??= message
      }
    }
  }
  for (const s of def.sections) {
    check(s.key, s.showIf)
    for (const q of s.questions) {
      check(q.key, q.showIf)
      if (answerable(q.type)) {
        seen.set(q.key, q)
      }
    }
  }
  return out
}

function ruleProblem(q: FormQuestion | undefined, r: FormRule): string {
  if (!q) {
    return 'Its condition names a question that isn’t above it any more.'
  }
  if (!opsFor(q.type).includes(r.op)) {
    return 'Its condition tests a question in a way its type doesn’t take.'
  }
  if (!takesValue(r.op)) {
    return ''
  }
  if (hasOptions(q.type) && !(typeof r.value === 'string' && hasOption(q, r.value))) {
    return 'Its condition needs one of that question’s options.'
  }
  if (r.value === undefined || r.value === null || r.value === '') {
    return 'Its condition needs a value to test against.'
  }
  return ''
}

/** How many rules in the form name question `key`. */
export function rulesNaming(def: FormDefinition, key: string, option?: string): number {
  let n = 0
  forEachCondition(def, (cond) => {
    n += cond.rules.filter((r) => names(r, key, option)).length
  })
  return n
}

/**
 * Takes out every rule naming question `key` (or only those testing its `option`),
 * and every condition left with no rule, before the question or option goes.
 */
export function removeRulesNaming(def: FormDefinition, key: string, option?: string): void {
  const strip = (holder: { showIf?: FormCondition }): void => {
    if (!holder.showIf) {
      return
    }
    holder.showIf.rules = holder.showIf.rules.filter((r) => !names(r, key, option))
    if (holder.showIf.rules.length === 0) {
      delete holder.showIf
    }
  }
  for (const s of def.sections) {
    strip(s)
    s.questions.forEach(strip)
  }
}

function names(r: FormRule, key: string, option?: string): boolean {
  return r.question === key && (option === undefined || r.value === option)
}

function forEachCondition(def: FormDefinition, fn: (cond: FormCondition) => void): void {
  for (const s of def.sections) {
    if (s.showIf) {
      fn(s.showIf)
    }
    for (const q of s.questions) {
      if (q.showIf) {
        fn(q.showIf)
      }
    }
  }
}

/**
 * The key of the section or question a problem's path points into
 * (`body.definition.sections[1].questions[2].label`), or null for the form as a whole.
 */
export function problemTarget(def: FormDefinition, path: string): string | null {
  const m = /sections\[(\d+)\](?:\.questions\[(\d+)\])?/.exec(path)
  if (!m) {
    return null
  }
  const section = def.sections[Number(m[1])]
  if (!section) {
    return null
  }
  if (m[2] === undefined) {
    return section.key
  }
  return section.questions[Number(m[2])]?.key ?? section.key
}
