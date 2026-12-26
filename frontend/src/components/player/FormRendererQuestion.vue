<script setup lang="ts">
/**
 * One question of a form as a visitor answers it, or a statement between questions.
 * The answer is held as the server reads it: text, a number (null for none), an option's
 * key, a list of keys, true or false, a YYYY-MM-DD date, or a character's name and world.
 *
 * Every question is one of the kit's fields, named by its question, with its help and its
 * problem tied to it; one with several controls (choices, a scale, a character) is a group.
 */
import { computed } from 'vue'
import {
  KitCheckboxGroup,
  KitDatePicker,
  KitFormField,
  KitNumberField,
  KitRadioGroup,
  KitSelect,
  KitTextField,
  KitTextarea,
} from '@jwill89/shared-components-vue'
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
const answer = (value: unknown): void => emit('update:modelValue', value)

/** Types answered with several controls, or a date's parts, named as a group by the question. */
const grouped = computed(() =>
  ['single_choice', 'multi_choice', 'yes_no', 'scale', 'character', 'date'].includes(q.value.type),
)

const text = computed(() => (typeof props.modelValue === 'string' ? props.modelValue : ''))
const number = computed(() => (typeof props.modelValue === 'number' ? props.modelValue : undefined))
const picked = computed(() =>
  Array.isArray(props.modelValue)
    ? props.modelValue.filter((k): k is string => typeof k === 'string')
    : [],
)
const character = computed<CharacterAnswer>(() => {
  const v = props.modelValue as Partial<CharacterAnswer> | null | undefined
  return { name: v?.name ?? '', world: v?.world ?? '' }
})

const options = computed(() =>
  (q.value.options ?? []).map((o) => ({ value: o.key, label: o.label })),
)
const YES_NO = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
]
const scale = computed(() => {
  const [from, to] = scaleRange(q.value)
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => ({
    value: from + i,
    label: String(from + i),
  }))
})
const hasEnds = computed(() => !!(q.value.settings?.lowLabel || q.value.settings?.highLabel))

/** Takes the options picked, keeping them in the question's order whatever order they came in. */
function pick(keys: string[]): void {
  answer((q.value.options ?? []).map((o) => o.key).filter((k) => keys.includes(k)))
}

function setCharacter(part: keyof CharacterAnswer, value: string): void {
  answer({ ...character.value, [part]: value })
}
</script>

<template>
  <!-- A statement: text between questions, which takes no answer. -->
  <div v-if="q.type === 'statement'" class="form-question form-question--statement">
    <MarkdownText :source="q.label" />
    <MarkdownText v-if="q.help" :source="q.help" class="form-question-help" />
  </div>

  <KitFormField
    v-else
    :id="id"
    class="form-question"
    :label="q.label"
    :group="grouped"
    :required="q.required"
    :error="problem || undefined"
    :data-question="q.key"
  >
    <template #default="field">
      <KitTextField
        v-if="q.type === 'short_text'"
        v-bind="field"
        :model-value="text"
        :maxlength="textLimit(q)"
        :placeholder="q.settings?.placeholder || undefined"
        :aria-required="q.required || undefined"
        @update:model-value="answer"
      />
      <KitTextarea
        v-else-if="q.type === 'long_text'"
        v-bind="field"
        :model-value="text"
        :rows="5"
        :limit="textLimit(q)"
        :aria-required="q.required || undefined"
        @update:model-value="answer"
      />
      <KitNumberField
        v-else-if="q.type === 'number'"
        v-bind="field"
        :model-value="number"
        :min="q.settings?.min ?? undefined"
        :max="q.settings?.max ?? undefined"
        :step="q.settings?.whole ? 1 : undefined"
        :aria-required="q.required || undefined"
        @update:model-value="answer($event ?? null)"
      />
      <KitSelect
        v-else-if="q.type === 'dropdown'"
        v-bind="field"
        :model-value="text"
        :options="options"
        placeholder="Pick one..."
        @update:model-value="answer"
      />
      <KitDatePicker
        v-else-if="q.type === 'date'"
        v-bind="field"
        :model-value="text"
        :min="q.settings?.earliest || undefined"
        :max="q.settings?.latest || undefined"
        :required="q.required"
        @update:model-value="answer"
      />
      <KitRadioGroup
        v-else-if="q.type === 'single_choice'"
        v-bind="field"
        :model-value="text || null"
        :options="options"
        @update:model-value="answer"
      />
      <KitCheckboxGroup
        v-else-if="q.type === 'multi_choice'"
        v-bind="field"
        :model-value="picked"
        :options="options"
        @update:model-value="pick"
      />
      <KitRadioGroup
        v-else-if="q.type === 'yes_no'"
        v-bind="field"
        inline
        :model-value="modelValue === true ? 'yes' : modelValue === false ? 'no' : null"
        :options="YES_NO"
        @update:model-value="answer($event === 'yes')"
      />
      <KitRadioGroup
        v-else-if="q.type === 'scale'"
        v-bind="field"
        inline
        :model-value="number ?? null"
        :options="scale"
        @update:model-value="answer"
      />
      <div
        v-else-if="q.type === 'character'"
        role="group"
        class="flex-row"
        :aria-labelledby="field.labelledBy"
        :aria-describedby="field.describedBy"
      >
        <KitFormField v-slot="part" label="Character Name" class="flex-2 min-w-160">
          <KitTextField
            v-bind="part"
            :model-value="character.name"
            :invalid="field.invalid"
            :maxlength="60"
            autocomplete="off"
            @update:model-value="setCharacter('name', $event)"
          />
        </KitFormField>
        <WorldPicker
          class="flex-1 min-w-160"
          :model-value="character.world"
          @update:model-value="setCharacter('world', $event)"
        />
      </div>
    </template>
    <template v-if="q.help || (q.type === 'scale' && hasEnds)" #hint>
      <span v-if="q.type === 'scale' && hasEnds" class="form-question-scale-ends">
        <span>{{ scale[0]?.label }}: {{ q.settings?.lowLabel || '-' }}</span>
        <span>{{ scale[scale.length - 1]?.label }}: {{ q.settings?.highLabel || '-' }}</span>
      </span>
      <MarkdownText v-if="q.help" :source="q.help" />
    </template>
  </KitFormField>
</template>
