<script setup lang="ts">
/**
 * A section's or a question's condition in the form builder: "Show this only when"
 * all (or any) of its rules hold, each testing the answer to a question above it.
 * Only questions above it are offered; a rule left naming one that has moved below
 * or gone keeps its place, marked, so staff see what to fix (the builder's Save
 * names it too).
 */
import { computed } from 'vue'
import {
  KitButton,
  KitDatePicker,
  KitIconButton,
  KitNumberField,
  KitSelect,
  KitTextField,
} from '@jwill89/shared-components-vue'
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

const MATCHES: { value: FormCondition['match']; label: string }[] = [
  { value: 'all', label: 'every rule below holds' },
  { value: 'any', label: 'any rule below holds' },
]
const YES_NO = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
]

/** The questions a rule may test, and the one it names, marked, where that is no longer above. */
function questionOptions(r: FormRule, q: FormQuestion | undefined) {
  return [
    ...(q
      ? []
      : [{ value: r.question, label: '(a question that is no longer above it)', disabled: true }]),
    ...above.value.map((a) => ({ value: a.key, label: a.label || '(untitled question)' })),
  ]
}

/** Each rule with the question above it that it tests, if that question is still above. */
const rows = computed(() => (condition.value?.rules ?? []).map((r) => ({ r, q: questionOf(r) })))

/** The points of a scale question, from its low end to its high end. */
function scalePoints(q: FormQuestion): { value: number; label: string }[] {
  const [from, to] = scaleRange(q)
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => ({
    value: from + i,
    label: String(from + i),
  }))
}
</script>

<template>
  <div class="form-builder-condition">
    <KitButton
      v-if="!condition"
      size="small"
      :disabled="!above.length"
      :title="above.length ? '' : `Add a question above this ${noun} first`"
      @click="addCondition"
    >
      <template #icon><font-awesome-icon :icon="['fas', 'eye']" /></template> Show this
      {{ noun }} only when...
    </KitButton>

    <fieldset v-else class="form-builder-condition-rules">
      <legend class="field-label">Show this {{ noun }} only when</legend>
      <KitSelect v-model="condition.match" aria-label="Which rules must hold" :options="MATCHES" />

      <ol class="list-stack">
        <li v-for="({ r, q }, i) in rows" :key="i" class="form-builder-rule">
          <KitSelect
            :model-value="r.question"
            :aria-label="`Rule ${i + 1}: question`"
            :options="questionOptions(r, q)"
            @update:model-value="setQuestion(r, $event)"
          />

          <template v-if="q">
            <KitSelect
              :model-value="r.op"
              :aria-label="`Rule ${i + 1}: test`"
              :options="opsFor(q.type).map((op) => ({ value: op, label: opLabel(op, q.type) }))"
              @update:model-value="setOp(r, $event)"
            />

            <template v-if="takesValue(r.op)">
              <KitSelect
                v-if="hasOptions(q.type)"
                :model-value="String(r.value ?? '')"
                :aria-label="`Rule ${i + 1}: value`"
                :options="
                  (q.options ?? []).map((o) => ({
                    value: o.key,
                    label: o.label || '(untitled option)',
                  }))
                "
                @update:model-value="r.value = $event"
              />
              <KitSelect
                v-else-if="q.type === 'yes_no'"
                :model-value="r.value === false ? 'no' : 'yes'"
                :aria-label="`Rule ${i + 1}: value`"
                :options="YES_NO"
                @update:model-value="r.value = $event === 'yes'"
              />
              <KitSelect
                v-else-if="q.type === 'scale'"
                :model-value="Number(r.value)"
                :aria-label="`Rule ${i + 1}: value`"
                :options="scalePoints(q)"
                @update:model-value="r.value = $event"
              />
              <KitNumberField
                v-else-if="q.type === 'number'"
                :model-value="typeof r.value === 'number' ? r.value : undefined"
                :aria-label="`Rule ${i + 1}: value`"
                @update:model-value="r.value = $event ?? ''"
              />
              <KitDatePicker
                v-else-if="q.type === 'date'"
                :model-value="String(r.value ?? '')"
                :aria-label="`Rule ${i + 1}: value`"
                @update:model-value="r.value = $event"
              />
              <KitTextField
                v-else
                :model-value="String(r.value ?? '')"
                :aria-label="`Rule ${i + 1}: value`"
                maxlength="500"
                @update:model-value="r.value = $event"
              />
            </template>
          </template>

          <KitIconButton
            variant="danger"
            size="small"
            :label="`Remove rule ${i + 1}`"
            title="Remove this rule"
            @click="removeRule(i)"
          >
            <font-awesome-icon :icon="['fas', 'trash']" />
          </KitIconButton>
        </li>
      </ol>

      <p v-if="problem" class="form-question-problem">
        <font-awesome-icon :icon="['fas', 'circle-exclamation']" /> {{ problem }}
      </p>

      <div class="flex-toolbar flex-toolbar--tight">
        <KitButton
          size="small"
          :disabled="condition.rules.length >= MAX_RULES || !above.length"
          @click="addRule"
        >
          <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template> Add Rule
        </KitButton>
        <KitButton size="small" @click="condition = undefined">
          <template #icon><font-awesome-icon :icon="['fas', 'circle-xmark']" /></template> Always
          Show
        </KitButton>
      </div>
    </fieldset>
  </div>
</template>
