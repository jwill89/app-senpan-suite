<script setup lang="ts">
/**
 * A section's or a question's condition in the form builder: "Show this only when"
 * all (or any) of its rules hold, each testing the answer to a question above it.
 * Only questions above it are offered; a rule left naming one that has moved below
 * or gone keeps its place, marked, so staff see what to fix (the builder's Save
 * names it too).
 */
import { computed } from 'vue'
import type { FormCondition, FormDefinition, FormQuestion, FormRule } from '@/api/client'
import {
  MAX_RULES,
  hasOptions,
  opLabel,
  opsFor,
  questionsAbove,
  scaleRange,
  takesValue,
  type RuleOp,
} from '@/lib/formLogic'

const props = defineProps<{
  definition: FormDefinition
  /** The key of the section or question the condition decides. */
  holderKey: string
  /** What it decides, for the wording: "section" or "question". */
  noun: 'section' | 'question'
  /** What is wrong with the condition, to show under it; '' for nothing. */
  problem?: string
}>()

const condition = defineModel<FormCondition | undefined>({ required: true })

const above = computed(() => questionsAbove(props.definition, props.holderKey))

function questionOf(r: FormRule): FormQuestion | undefined {
  return above.value.find((q) => q.key === r.question)
}

/** A rule about q with the test and value it most likely wants. */
function ruleFor(q: FormQuestion): FormRule {
  const ops = opsFor(q.type)
  const op: RuleOp = ops.includes('equals')
    ? 'equals'
    : ops.includes('includes')
      ? 'includes'
      : 'answered'
  const r: FormRule = { question: q.key, op }
  setDefaultValue(r, q)
  return r
}

function setDefaultValue(r: FormRule, q: FormQuestion): void {
  if (!takesValue(r.op)) {
    delete r.value
    return
  }
  if (hasOptions(q.type)) {
    r.value = q.options?.[0]?.key ?? ''
  } else if (q.type === 'yes_no') {
    r.value = true
  } else if (q.type === 'scale') {
    r.value = scaleRange(q)[0]
  } else if (q.type === 'number') {
    r.value = 0
  } else {
    r.value = ''
  }
}

function addCondition(): void {
  const q = above.value[above.value.length - 1]
  if (q) {
    condition.value = { match: 'all', rules: [ruleFor(q)] }
  }
}

function addRule(): void {
  const c = condition.value
  const q = above.value[above.value.length - 1]
  if (c && q && c.rules.length < MAX_RULES) {
    c.rules.push(ruleFor(q))
  }
}

function removeRule(i: number): void {
  const c = condition.value
  if (!c) {
    return
  }
  c.rules.splice(i, 1)
  if (!c.rules.length) {
    condition.value = undefined
  }
}

function setQuestion(r: FormRule, key: string): void {
  const q = above.value.find((x) => x.key === key)
  if (!q) {
    return
  }
  Object.assign(r, ruleFor(q))
}

function setOp(r: FormRule, op: RuleOp): void {
  const q = questionOf(r)
  const hadValue = takesValue(r.op)
  r.op = op
  if (!takesValue(op)) {
    delete r.value
  } else if (!hadValue && q) {
    setDefaultValue(r, q)
  }
}

function setNumber(r: FormRule, raw: string): void {
  const n = Number(raw)
  r.value = raw.trim() === '' || !Number.isFinite(n) ? '' : n
}

const valueText = (r: FormRule): string => (typeof r.value === 'number' ? String(r.value) : '')

/** Each rule with the question above it that it tests, if that question is still above. */
const rows = computed(() => (condition.value?.rules ?? []).map((r) => ({ r, q: questionOf(r) })))

/** The points of a scale question, from its low end to its high end. */
function scalePoints(q: FormQuestion): number[] {
  const [from, to] = scaleRange(q)
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i)
}
</script>

<template>
  <div class="form-builder-condition">
    <button
      v-if="!condition"
      type="button"
      class="btn-neutral btn-sm"
      :disabled="!above.length"
      :title="above.length ? '' : `Add a question above this ${noun} first`"
      @click="addCondition"
    >
      <font-awesome-icon :icon="['fas', 'eye']" /> Show this {{ noun }} only when...
    </button>

    <fieldset v-else class="form-builder-condition-rules">
      <legend class="field-label">Show this {{ noun }} only when</legend>
      <label class="sr-only" :for="`${holderKey}-match`">Which rules must hold</label>
      <select :id="`${holderKey}-match`" v-model="condition.match">
        <option value="all">every rule below holds</option>
        <option value="any">any rule below holds</option>
      </select>

      <ol class="list-stack">
        <li v-for="({ r, q }, i) in rows" :key="i" class="form-builder-rule">
          <label class="sr-only" :for="`${holderKey}-rule-${i}-question`">
            Rule {{ i + 1 }}: question
          </label>
          <select
            :id="`${holderKey}-rule-${i}-question`"
            :value="q ? r.question : ''"
            @change="setQuestion(r, ($event.target as HTMLSelectElement).value)"
          >
            <option v-if="!q" value="" disabled>(a question that is no longer above it)</option>
            <option v-for="a in above" :key="a.key" :value="a.key">
              {{ a.label || '(untitled question)' }}
            </option>
          </select>

          <template v-if="q">
            <label class="sr-only" :for="`${holderKey}-rule-${i}-op`">Rule {{ i + 1 }}: test</label>
            <select
              :id="`${holderKey}-rule-${i}-op`"
              :value="r.op"
              @change="setOp(r, ($event.target as HTMLSelectElement).value as RuleOp)"
            >
              <option v-for="op in opsFor(q.type)" :key="op" :value="op">
                {{ opLabel(op, q.type) }}
              </option>
            </select>

            <template v-if="takesValue(r.op)">
              <label class="sr-only" :for="`${holderKey}-rule-${i}-value`">
                Rule {{ i + 1 }}: value
              </label>
              <select
                v-if="hasOptions(q.type)"
                :id="`${holderKey}-rule-${i}-value`"
                v-model="r.value"
              >
                <option v-for="o in q.options ?? []" :key="o.key" :value="o.key">
                  {{ o.label || '(untitled option)' }}
                </option>
              </select>
              <select
                v-else-if="q.type === 'yes_no'"
                :id="`${holderKey}-rule-${i}-value`"
                v-model="r.value"
              >
                <option :value="true">Yes</option>
                <option :value="false">No</option>
              </select>
              <select
                v-else-if="q.type === 'scale'"
                :id="`${holderKey}-rule-${i}-value`"
                v-model="r.value"
              >
                <option v-for="n in scalePoints(q)" :key="n" :value="n">{{ n }}</option>
              </select>
              <input
                v-else-if="q.type === 'number'"
                :id="`${holderKey}-rule-${i}-value`"
                type="number"
                step="any"
                :value="valueText(r)"
                @input="setNumber(r, ($event.target as HTMLInputElement).value)"
              />
              <input
                v-else-if="q.type === 'date'"
                :id="`${holderKey}-rule-${i}-value`"
                v-model="r.value"
                type="date"
              />
              <input
                v-else
                :id="`${holderKey}-rule-${i}-value`"
                v-model="r.value"
                type="text"
                maxlength="500"
              />
            </template>
          </template>

          <button
            type="button"
            class="btn-danger btn-sm"
            :aria-label="`Remove rule ${i + 1}`"
            title="Remove this rule"
            @click="removeRule(i)"
          >
            <font-awesome-icon :icon="['fas', 'trash']" />
          </button>
        </li>
      </ol>

      <p v-if="problem" class="form-question-problem">
        <font-awesome-icon :icon="['fas', 'circle-exclamation']" /> {{ problem }}
      </p>

      <div class="flex-toolbar flex-toolbar--tight">
        <button
          type="button"
          class="btn-neutral btn-sm"
          :disabled="condition.rules.length >= MAX_RULES || !above.length"
          @click="addRule"
        >
          <font-awesome-icon :icon="['fas', 'plus']" /> Add Rule
        </button>
        <button type="button" class="btn-neutral btn-sm" @click="condition = undefined">
          <font-awesome-icon :icon="['fas', 'circle-xmark']" /> Always Show
        </button>
      </div>
    </fieldset>
  </div>
</template>
