<script setup lang="ts">
/**
 * One question of a form as a visitor answers it, or a statement between questions.
 * The answer is held as the server reads it: text, a number (null for none), an option's
 * key, a list of keys, true or false, a YYYY-MM-DD date, or a character's name and world.
 *
 * A question with one control is a labeled field; one with several (choices, a scale,
 * a character) is a group named by its question. Its help and its problem, when it has
 * one, describe it, and a problem marks it invalid.
 */
import { computed } from 'vue'
import type { FormQuestion } from '@/api/client'
import MarkdownText from '@/components/common/MarkdownText.vue'
import WorldPicker from '@/components/common/ui/WorldPicker.vue'
import { scaleRange, textLimit, type CharacterAnswer } from '@/lib/formLogic'

const props = defineProps<{
  question: FormQuestion
  modelValue: unknown
  /** What is wrong with the answer, to show beside it; '' for nothing. */
  problem?: string
  /** Makes the ids of this question's controls unique on the page. */
  idBase: string
}>()

const emit = defineEmits<{ 'update:modelValue': [value: unknown] }>()

const q = computed(() => props.question)
const id = computed(() => `${props.idBase}-${q.value.key}`)
const helpId = computed(() => `${id.value}-help`)
const problemId = computed(() => `${id.value}-problem`)
const endsId = computed(() => `${id.value}-ends`)
const describedBy = computed(
  () =>
    [
      q.value.help ? helpId.value : '',
      q.value.type === 'scale' && hasEnds.value ? endsId.value : '',
      props.problem ? problemId.value : '',
    ]
      .filter(Boolean)
      .join(' ') || undefined,
)
const invalid = computed(() => (props.problem ? 'true' : undefined))

/** Types answered with several controls, named as a group by the question. */
const grouped = computed(() =>
  ['single_choice', 'multi_choice', 'yes_no', 'scale', 'character'].includes(q.value.type),
)

const text = computed(() => (typeof props.modelValue === 'string' ? props.modelValue : ''))
const numberText = computed(() =>
  typeof props.modelValue === 'number' ? String(props.modelValue) : text.value,
)
const picked = computed(() =>
  Array.isArray(props.modelValue) ? (props.modelValue as unknown[]) : [],
)
const character = computed<CharacterAnswer>(() => {
  const v = props.modelValue as Partial<CharacterAnswer> | null | undefined
  return { name: v?.name ?? '', world: v?.world ?? '' }
})

const scale = computed(() => {
  const [from, to] = scaleRange(q.value)
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i)
})
const hasEnds = computed(() => !!(q.value.settings?.lowLabel || q.value.settings?.highLabel))

function inputValue(e: Event): string {
  return (e.target as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).value
}

/** A number box: null when empty, the number when it reads as one, else the text as typed. */
function setNumber(e: Event): void {
  const raw = inputValue(e).trim()
  const n = Number(raw)
  emit('update:modelValue', raw === '' ? null : Number.isFinite(n) ? n : raw)
}

/** Picks or unpicks an option of a multiple-choice question, keeping the options' order. */
function togglePick(key: string, on: boolean): void {
  const set = new Set(picked.value.filter((k): k is string => typeof k === 'string'))
  if (on) {
    set.add(key)
  } else {
    set.delete(key)
  }
  emit(
    'update:modelValue',
    (q.value.options ?? []).map((o) => o.key).filter((k) => set.has(k)),
  )
}

function setCharacter(part: keyof CharacterAnswer, value: string): void {
  emit('update:modelValue', { ...character.value, [part]: value })
}
</script>

<template>
  <!-- A statement: text between questions, which takes no answer. -->
  <div v-if="q.type === 'statement'" class="form-question form-question--statement">
    <MarkdownText :source="q.label" />
    <MarkdownText v-if="q.help" :source="q.help" class="form-question-help" />
  </div>

  <!-- A question answered with several controls, named by its question. -->
  <fieldset
    v-else-if="grouped"
    class="form-question"
    :class="{ 'is-invalid': problem }"
    :data-question="q.key"
    :aria-describedby="describedBy"
  >
    <legend class="field-label">
      {{ q.label }}<span v-if="q.required" class="form-question-required" aria-hidden="true">*</span
      ><span v-if="q.required" class="sr-only"> (required)</span>
    </legend>

    <div v-if="q.type === 'single_choice'" class="form-question-choices">
      <label v-for="o in q.options ?? []" :key="o.key" class="checkbox-inline">
        <input
          type="radio"
          :name="id"
          :value="o.key"
          :checked="modelValue === o.key"
          :aria-invalid="invalid"
          @change="emit('update:modelValue', o.key)"
        />
        {{ o.label }}
      </label>
    </div>

    <div v-else-if="q.type === 'multi_choice'" class="form-question-choices">
      <label v-for="o in q.options ?? []" :key="o.key" class="checkbox-inline">
        <input
          type="checkbox"
          :value="o.key"
          :checked="picked.includes(o.key)"
          :aria-invalid="invalid"
          @change="togglePick(o.key, ($event.target as HTMLInputElement).checked)"
        />
        {{ o.label }}
      </label>
    </div>

    <div v-else-if="q.type === 'yes_no'" class="form-question-choices form-question-choices--row">
      <label class="checkbox-inline">
        <input
          type="radio"
          :name="id"
          :checked="modelValue === true"
          :aria-invalid="invalid"
          @change="emit('update:modelValue', true)"
        />
        Yes
      </label>
      <label class="checkbox-inline">
        <input
          type="radio"
          :name="id"
          :checked="modelValue === false"
          :aria-invalid="invalid"
          @change="emit('update:modelValue', false)"
        />
        No
      </label>
    </div>

    <template v-else-if="q.type === 'scale'">
      <div class="form-question-choices form-question-choices--row">
        <label v-for="n in scale" :key="n" class="form-question-scale-point">
          <input
            type="radio"
            :name="id"
            :value="n"
            :checked="modelValue === n"
            :aria-invalid="invalid"
            @change="emit('update:modelValue', n)"
          />
          {{ n }}
        </label>
      </div>
      <p v-if="hasEnds" :id="endsId" class="form-question-scale-ends">
        <span>{{ scale[0] }}: {{ q.settings?.lowLabel || '-' }}</span>
        <span>{{ scale[scale.length - 1] }}: {{ q.settings?.highLabel || '-' }}</span>
      </p>
    </template>

    <div v-else-if="q.type === 'character'" class="flex-row">
      <div class="field flex-2 min-w-160">
        <label class="field-label" :for="`${id}-name`">Character Name</label>
        <input
          :id="`${id}-name`"
          :value="character.name"
          :maxlength="60"
          autocomplete="off"
          :aria-invalid="invalid"
          @input="setCharacter('name', inputValue($event))"
        />
      </div>
      <div class="field flex-1 min-w-160">
        <WorldPicker
          :model-value="character.world"
          @update:model-value="setCharacter('world', $event)"
        />
      </div>
    </div>

    <MarkdownText v-if="q.help" :id="helpId" :source="q.help" class="form-question-help" />
    <p v-if="problem" :id="problemId" class="form-question-problem">
      <font-awesome-icon :icon="['fas', 'circle-exclamation']" /> {{ problem }}
    </p>
  </fieldset>

  <!-- A question answered with one control: a labeled field. -->
  <div v-else class="form-question field" :class="{ 'is-invalid': problem }" :data-question="q.key">
    <label class="field-label" :for="id">
      {{ q.label
      }}<span v-if="q.required" class="form-question-required" aria-hidden="true">*</span>
    </label>

    <input
      v-if="q.type === 'short_text'"
      :id="id"
      type="text"
      :value="text"
      :maxlength="textLimit(q)"
      :placeholder="q.settings?.placeholder || undefined"
      :aria-required="q.required || undefined"
      :aria-invalid="invalid"
      :aria-describedby="describedBy"
      @input="emit('update:modelValue', inputValue($event))"
    />
    <textarea
      v-else-if="q.type === 'long_text'"
      :id="id"
      :value="text"
      rows="5"
      :maxlength="textLimit(q)"
      :aria-required="q.required || undefined"
      :aria-invalid="invalid"
      :aria-describedby="describedBy"
      @input="emit('update:modelValue', inputValue($event))"
    ></textarea>
    <input
      v-else-if="q.type === 'number'"
      :id="id"
      type="number"
      inputmode="decimal"
      :value="numberText"
      :min="q.settings?.min ?? undefined"
      :max="q.settings?.max ?? undefined"
      :step="q.settings?.whole ? 1 : 'any'"
      :aria-required="q.required || undefined"
      :aria-invalid="invalid"
      :aria-describedby="describedBy"
      @input="setNumber"
    />
    <select
      v-else-if="q.type === 'dropdown'"
      :id="id"
      :value="text"
      :aria-required="q.required || undefined"
      :aria-invalid="invalid"
      :aria-describedby="describedBy"
      @change="emit('update:modelValue', inputValue($event))"
    >
      <option value="">Pick one...</option>
      <option v-for="o in q.options ?? []" :key="o.key" :value="o.key">{{ o.label }}</option>
    </select>
    <input
      v-else-if="q.type === 'date'"
      :id="id"
      type="date"
      :value="text"
      :min="q.settings?.earliest || undefined"
      :max="q.settings?.latest || undefined"
      :aria-required="q.required || undefined"
      :aria-invalid="invalid"
      :aria-describedby="describedBy"
      @input="emit('update:modelValue', inputValue($event))"
    />

    <MarkdownText v-if="q.help" :id="helpId" :source="q.help" class="form-question-help" />
    <p v-if="problem" :id="problemId" class="form-question-problem">
      <font-awesome-icon :icon="['fas', 'circle-exclamation']" /> {{ problem }}
    </p>
  </div>
</template>
