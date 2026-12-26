<script setup lang="ts">
/**
 * One question in the form builder: a card naming it, with its drag handle and its
 * moves, that opens into its editor - the question's text and help, its type, whether
 * it is required, its options (dragged into order, or moved up and down), its type's
 * settings, and its condition. Statements take Markdown text and no answer.
 *
 * The question is edited in place (`v-model:question`); moving, copying and deleting
 * it are the section's, so they are asked of the canvas.
 */
import { computed } from 'vue'
import { VueDraggable } from 'vue-draggable-plus'
import {
  KitButton,
  KitFormField,
  KitIconButton,
  KitNumberField,
  KitSelect,
  KitTextField,
} from '@jwill89/shared-components-vue'
import type { FormDefinition, FormQuestion, FormQuestionSettings } from '@/api/client'
import MarkdownEditor from '@/components/common/MarkdownEditor.vue'
import OptionRow from '@/components/common/ui/OptionRow.vue'
import FormBuilderCondition from './FormBuilderCondition.vue'
import StatusText from '@/components/common/ui/StatusText.vue'
import {
  MAX_OPTIONS,
  QUESTION_TYPES,
  fitType,
  hasOptions,
  newKey,
  removeRulesNaming,
  rulesNaming,
  typeLabel,
  type QuestionType,
} from '@/lib/formLogic'
import { useUiStore } from '@/stores/ui'

const props = defineProps<{
  definition: FormDefinition
  /** The question's place among all of the form's, from 1, for its name. */
  number: number
  expanded: boolean
  canMoveUp: boolean
  canMoveDown: boolean
  /** What is wrong with it, to show on it; '' for nothing. */
  problem?: string
}>()

const emit = defineEmits<{
  toggle: []
  'move-up': []
  'move-down': []
  duplicate: []
  remove: []
}>()

const question = defineModel<FormQuestion>('question', { required: true })

const ui = useUiStore()

const q = computed(() => question.value)
const id = computed(() => `form-question-${q.value.key}`)
const statement = computed(() => q.value.type === 'statement')
const name = computed(() => {
  const label = q.value.label.trim().split('\n')[0] ?? ''
  return label || (statement.value ? '(no text yet)' : '(no question yet)')
})

/** The options of a choice question, in order, for dragging into a new one. */
const options = computed({
  get: () => q.value.options ?? [],
  set: (list) => {
    question.value.options = list
  },
})

function setType(t: QuestionType): void {
  question.value.type = t
  fitType(question.value)
}

function addOption(): void {
  const opts = (question.value.options ??= [])
  if (opts.length < MAX_OPTIONS) {
    opts.push({ key: newKey(), label: `Option ${String(opts.length + 1)}` })
  }
}

function moveOption(i: number, by: -1 | 1): void {
  const opts = question.value.options ?? []
  const j = i + by
  const [moved] = opts.splice(i, 1)
  if (moved && j >= 0 && j <= opts.length) {
    opts.splice(j, 0, moved)
  }
}

async function removeOption(i: number): Promise<void> {
  const opts = question.value.options ?? []
  const o = opts[i]
  if (!o) {
    return
  }
  const naming = rulesNaming(props.definition, question.value.key, o.key)
  if (
    naming &&
    !(await ui.confirm(
      `${naming === 1 ? 'A condition tests' : `${String(naming)} conditions test`} this option. Remove it, and ${naming === 1 ? 'that rule' : 'those rules'} with it?`,
      { title: 'Remove option', confirmText: 'Remove' },
    ))
  ) {
    return
  }
  removeRulesNaming(props.definition, question.value.key, o.key)
  opts.splice(i, 1)
}

/** The points a scale may end at. */
const SCALE_ENDS = Array.from({ length: 9 }, (_, i) => ({ value: i + 2, label: String(i + 2) }))

/** The question's settings as they stand, for showing; setSetting changes them. */
const settings = computed<FormQuestionSettings>(() => q.value.settings ?? {})

function setSetting<K extends keyof FormQuestionSettings>(
  key: K,
  value: FormQuestionSettings[K],
): void {
  ;(question.value.settings ??= {})[key] = value
}
</script>

<template>
  <article
    class="form-builder-question"
    :class="{ 'is-expanded': expanded, 'is-invalid': problem }"
    :aria-labelledby="`${id}-name`"
  >
    <div class="form-builder-question-head">
      <span class="drag-handle" title="Drag to move" aria-hidden="true">
        <font-awesome-icon :icon="['fad', 'bars']" />
      </span>
      <button
        type="button"
        class="form-builder-question-toggle"
        :aria-expanded="expanded"
        :aria-controls="`${id}-editor`"
        @click="emit('toggle')"
      >
        <span :id="`${id}-name`" class="form-builder-question-name">
          <span class="text-muted">{{ number }}.</span> {{ name }}
        </span>
        <StatusText>{{ typeLabel(q.type) }}</StatusText>
        <StatusText v-if="q.required" tone="info">Required</StatusText>
        <StatusText v-if="q.showIf" tone="warning">Conditional</StatusText>
        <StatusText v-if="problem" tone="error" :icon="['fas', 'circle-exclamation']">
          Needs a look
        </StatusText>
      </button>
      <div class="row-actions">
        <KitIconButton
          size="small"
          :disabled="!canMoveUp"
          :label="`Move question ${number} up`"
          title="Move up"
          @click="emit('move-up')"
        >
          <font-awesome-icon :icon="['fas', 'arrow-up']" />
        </KitIconButton>
        <KitIconButton
          size="small"
          :disabled="!canMoveDown"
          :label="`Move question ${number} down`"
          title="Move down"
          @click="emit('move-down')"
        >
          <font-awesome-icon :icon="['fas', 'arrow-down']" />
        </KitIconButton>
        <KitIconButton
          size="small"
          :label="`Duplicate question ${number}`"
          title="Duplicate"
          @click="emit('duplicate')"
        >
          <font-awesome-icon :icon="['fas', 'copy']" />
        </KitIconButton>
        <KitIconButton
          variant="danger"
          size="small"
          :label="`Delete question ${number}`"
          title="Delete"
          @click="emit('remove')"
        >
          <font-awesome-icon :icon="['fas', 'trash']" />
        </KitIconButton>
      </div>
    </div>

    <p v-if="problem" class="form-question-problem">
      <font-awesome-icon :icon="['fas', 'circle-exclamation']" /> {{ problem }}
    </p>

    <div v-if="expanded" :id="`${id}-editor`" class="form-builder-question-editor">
      <KitFormField
        v-slot="field"
        label="Type"
        hint="Once it has answers, its type can't change: add a new question instead."
      >
        <KitSelect
          v-bind="field"
          :model-value="q.type"
          :options="QUESTION_TYPES.map((t) => ({ value: t.value, label: t.label }))"
          @update:model-value="setType($event)"
        />
      </KitFormField>

      <KitFormField v-if="statement" v-slot="field" label="Text" group>
        <MarkdownEditor v-bind="field" v-model="question.label" :limit="5000" />
      </KitFormField>
      <KitFormField v-else v-slot="field" label="Question">
        <KitTextField v-bind="field" v-model="question.label" maxlength="500" />
      </KitFormField>

      <KitFormField v-slot="field" label="Help" hint="Shown under it; empty for none." group>
        <MarkdownEditor v-bind="field" v-model="question.help" :limit="2000" short />
      </KitFormField>

      <OptionRow
        v-if="!statement"
        v-model="question.required"
        label="Required"
        hint="The form can't be sent without an answer."
      />

      <!-- Options, for the choice types -->
      <fieldset v-if="hasOptions(q.type)" class="form-builder-options">
        <legend class="field-label">Options</legend>
        <VueDraggable
          v-model="options"
          tag="ol"
          class="list-stack"
          handle=".drag-handle"
          :animation="150"
          ghost-class="is-dragging"
        >
          <li v-for="(o, i) in options" :key="o.key" class="form-builder-option">
            <span class="drag-handle" title="Drag to move" aria-hidden="true">
              <font-awesome-icon :icon="['fad', 'bars']" />
            </span>
            <label class="sr-only" :for="`${id}-option-${o.key}`">Option {{ i + 1 }}</label>
            <KitTextField :id="`${id}-option-${o.key}`" v-model="o.label" maxlength="200" />
            <div class="row-actions">
              <KitIconButton
                size="small"
                :disabled="i === 0"
                :label="`Move option ${i + 1} up`"
                title="Move up"
                @click="moveOption(i, -1)"
              >
                <font-awesome-icon :icon="['fas', 'arrow-up']" />
              </KitIconButton>
              <KitIconButton
                size="small"
                :disabled="i === options.length - 1"
                :label="`Move option ${i + 1} down`"
                title="Move down"
                @click="moveOption(i, 1)"
              >
                <font-awesome-icon :icon="['fas', 'arrow-down']" />
              </KitIconButton>
              <KitIconButton
                variant="danger"
                size="small"
                :disabled="options.length <= 1"
                :label="`Remove option ${i + 1}`"
                title="Remove"
                @click="removeOption(i)"
              >
                <font-awesome-icon :icon="['fas', 'trash']" />
              </KitIconButton>
            </div>
          </li>
        </VueDraggable>
        <KitButton size="small" :disabled="options.length >= MAX_OPTIONS" @click="addOption">
          <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template> Add Option
        </KitButton>
      </fieldset>

      <!-- The type's own settings -->
      <div v-if="q.type === 'short_text' || q.type === 'long_text'" class="flex-row">
        <KitFormField
          v-slot="field"
          label="Most characters"
          :hint="`0 for ${q.type === 'long_text' ? '5,000' : '500'}`"
          class="flex-1 min-w-160"
        >
          <KitNumberField
            v-bind="field"
            :min="0"
            :max="q.type === 'long_text' ? 5000 : 500"
            :model-value="settings.maxLength ?? 0"
            @update:model-value="setSetting('maxLength', $event ?? 0)"
          />
        </KitFormField>
        <KitFormField
          v-if="q.type === 'short_text'"
          v-slot="field"
          label="Placeholder"
          class="flex-2 min-w-160"
        >
          <KitTextField
            v-bind="field"
            maxlength="200"
            :model-value="settings.placeholder ?? ''"
            @update:model-value="setSetting('placeholder', $event)"
          />
        </KitFormField>
      </div>

      <div v-else-if="q.type === 'number'" class="flex-row">
        <KitFormField v-slot="field" label="Least" hint="Empty for none" class="flex-1 min-w-160">
          <KitNumberField
            v-bind="field"
            :model-value="settings.min ?? undefined"
            @update:model-value="setSetting('min', $event ?? null)"
          />
        </KitFormField>
        <KitFormField v-slot="field" label="Most" hint="Empty for none" class="flex-1 min-w-160">
          <KitNumberField
            v-bind="field"
            :model-value="settings.max ?? undefined"
            @update:model-value="setSetting('max', $event ?? null)"
          />
        </KitFormField>
        <OptionRow
          class="flex-1 min-w-160"
          label="Whole numbers only"
          :model-value="!!settings.whole"
          @update:model-value="setSetting('whole', $event)"
        />
      </div>

      <div v-else-if="q.type === 'multi_choice'" class="flex-row">
        <KitFormField
          v-slot="field"
          label="Fewest picks"
          hint="0 for none"
          class="flex-1 min-w-160"
        >
          <KitNumberField
            v-bind="field"
            :min="0"
            :max="q.options?.length ?? 0"
            :model-value="settings.minPicks ?? 0"
            @update:model-value="setSetting('minPicks', $event ?? 0)"
          />
        </KitFormField>
        <KitFormField
          v-slot="field"
          label="Most picks"
          hint="0 for no limit"
          class="flex-1 min-w-160"
        >
          <KitNumberField
            v-bind="field"
            :min="0"
            :max="q.options?.length ?? 0"
            :model-value="settings.maxPicks ?? 0"
            @update:model-value="setSetting('maxPicks', $event ?? 0)"
          />
        </KitFormField>
      </div>

      <template v-else-if="q.type === 'scale'">
        <div class="flex-row">
          <KitFormField v-slot="field" label="Starts at" class="flex-1 min-w-160">
            <KitSelect
              v-bind="field"
              :model-value="settings.from ?? 1"
              :options="[
                { value: 0, label: '0' },
                { value: 1, label: '1' },
              ]"
              @update:model-value="setSetting('from', $event)"
            />
          </KitFormField>
          <KitFormField v-slot="field" label="Ends at" class="flex-1 min-w-160">
            <KitSelect
              v-bind="field"
              :model-value="settings.to ?? 5"
              :options="SCALE_ENDS"
              @update:model-value="setSetting('to', $event)"
            />
          </KitFormField>
        </div>
        <div class="flex-row">
          <KitFormField v-slot="field" label="Low end's words" class="flex-1 min-w-160">
            <KitTextField
              v-bind="field"
              maxlength="100"
              :model-value="settings.lowLabel ?? ''"
              @update:model-value="setSetting('lowLabel', $event)"
            />
          </KitFormField>
          <KitFormField v-slot="field" label="High end's words" class="flex-1 min-w-160">
            <KitTextField
              v-bind="field"
              maxlength="100"
              :model-value="settings.highLabel ?? ''"
              @update:model-value="setSetting('highLabel', $event)"
            />
          </KitFormField>
        </div>
      </template>

      <div v-else-if="q.type === 'date'" class="flex-row">
        <KitFormField
          v-slot="field"
          label="Earliest date"
          hint="Empty for none"
          class="flex-1 min-w-160"
        >
          <KitTextField
            v-bind="field"
            type="date"
            :model-value="settings.earliest ?? ''"
            @update:model-value="setSetting('earliest', $event)"
          />
        </KitFormField>
        <KitFormField
          v-slot="field"
          label="Latest date"
          hint="Empty for none"
          class="flex-1 min-w-160"
        >
          <KitTextField
            v-bind="field"
            type="date"
            :model-value="settings.latest ?? ''"
            @update:model-value="setSetting('latest', $event)"
          />
        </KitFormField>
      </div>

      <FormBuilderCondition
        v-model="question.showIf"
        :definition="definition"
        :holder-key="q.key"
        noun="question"
      />
    </div>
  </article>
</template>
