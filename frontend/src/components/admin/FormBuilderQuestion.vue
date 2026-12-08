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
import type { FormDefinition, FormQuestion, FormQuestionSettings } from '@/api/client'
import MarkdownEditor from '@/components/common/MarkdownEditor.vue'
import FormField from '@/components/common/ui/FormField.vue'
import FormBuilderCondition from './FormBuilderCondition.vue'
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

/** The question's settings as they stand, for showing; setSetting changes them. */
const settings = computed<FormQuestionSettings>(() => q.value.settings ?? {})

function setSetting<K extends keyof FormQuestionSettings>(
  key: K,
  value: FormQuestionSettings[K],
): void {
  ;(question.value.settings ??= {})[key] = value
}

function valueOf(e: Event): string {
  return (e.target as HTMLInputElement | HTMLSelectElement).value
}

/** A number setting from its box: null when empty. */
function nullableNumber(raw: string): number | null {
  const n = Number(raw)
  return raw.trim() === '' || !Number.isFinite(n) ? null : n
}

/** A count setting from its box: 0 when empty. */
function count(raw: string): number {
  const n = Math.floor(Number(raw))
  return Number.isFinite(n) && n > 0 ? n : 0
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
        <span class="badge badge--muted">{{ typeLabel(q.type) }}</span>
        <span v-if="q.required" class="badge badge--accent">Required</span>
        <span v-if="q.showIf" class="badge badge--warning">Conditional</span>
        <span v-if="problem" class="badge badge--danger">
          <font-awesome-icon :icon="['fas', 'circle-exclamation']" /> Needs a look
        </span>
      </button>
      <div class="row-actions">
        <button
          type="button"
          class="btn-neutral btn-sm"
          :disabled="!canMoveUp"
          :aria-label="`Move question ${number} up`"
          title="Move up"
          @click="emit('move-up')"
        >
          <font-awesome-icon :icon="['fas', 'arrow-up']" />
        </button>
        <button
          type="button"
          class="btn-neutral btn-sm"
          :disabled="!canMoveDown"
          :aria-label="`Move question ${number} down`"
          title="Move down"
          @click="emit('move-down')"
        >
          <font-awesome-icon :icon="['fas', 'arrow-down']" />
        </button>
        <button
          type="button"
          class="btn-view btn-sm"
          :aria-label="`Duplicate question ${number}`"
          title="Duplicate"
          @click="emit('duplicate')"
        >
          <font-awesome-icon :icon="['fas', 'copy']" />
        </button>
        <button
          type="button"
          class="btn-danger btn-sm"
          :aria-label="`Delete question ${number}`"
          title="Delete"
          @click="emit('remove')"
        >
          <font-awesome-icon :icon="['fas', 'trash']" />
        </button>
      </div>
    </div>

    <p v-if="problem" class="form-question-problem">
      <font-awesome-icon :icon="['fas', 'circle-exclamation']" /> {{ problem }}
    </p>

    <div v-if="expanded" :id="`${id}-editor`" class="form-builder-question-editor">
      <FormField
        label="Type"
        help="Once it has answers, its type can't change: add a new question instead."
      >
        <select
          :value="q.type"
          @change="setType(($event.target as HTMLSelectElement).value as QuestionType)"
        >
          <option v-for="t in QUESTION_TYPES" :key="t.value" :value="t.value">{{ t.label }}</option>
        </select>
      </FormField>

      <FormField v-if="statement" label="Text" help="Markdown, to 5,000 characters.">
        <MarkdownEditor v-model="question.label" min-height="100px" />
      </FormField>
      <FormField v-else label="Question">
        <input v-model="question.label" type="text" maxlength="500" />
      </FormField>

      <FormField label="Help" help="Shown under it. Markdown; leave empty for none.">
        <MarkdownEditor v-model="question.help" min-height="60px" />
      </FormField>

      <label v-if="!statement" class="checkbox-inline">
        <input v-model="question.required" type="checkbox" />
        Required
      </label>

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
            <input :id="`${id}-option-${o.key}`" v-model="o.label" type="text" maxlength="200" />
            <div class="row-actions">
              <button
                type="button"
                class="btn-neutral btn-sm"
                :disabled="i === 0"
                :aria-label="`Move option ${i + 1} up`"
                title="Move up"
                @click="moveOption(i, -1)"
              >
                <font-awesome-icon :icon="['fas', 'arrow-up']" />
              </button>
              <button
                type="button"
                class="btn-neutral btn-sm"
                :disabled="i === options.length - 1"
                :aria-label="`Move option ${i + 1} down`"
                title="Move down"
                @click="moveOption(i, 1)"
              >
                <font-awesome-icon :icon="['fas', 'arrow-down']" />
              </button>
              <button
                type="button"
                class="btn-danger btn-sm"
                :disabled="options.length <= 1"
                :aria-label="`Remove option ${i + 1}`"
                title="Remove"
                @click="removeOption(i)"
              >
                <font-awesome-icon :icon="['fas', 'trash']" />
              </button>
            </div>
          </li>
        </VueDraggable>
        <button
          type="button"
          class="btn-neutral btn-sm"
          :disabled="options.length >= MAX_OPTIONS"
          @click="addOption"
        >
          <font-awesome-icon :icon="['fas', 'plus']" /> Add Option
        </button>
      </fieldset>

      <!-- The type's own settings -->
      <div v-if="q.type === 'short_text' || q.type === 'long_text'" class="flex-row">
        <FormField
          label="Most characters"
          :help="`0 for ${q.type === 'long_text' ? '5,000' : '500'}`"
          class="flex-1 min-w-160"
        >
          <input
            type="number"
            min="0"
            :max="q.type === 'long_text' ? 5000 : 500"
            :value="settings.maxLength ?? 0"
            @input="setSetting('maxLength', count(valueOf($event)))"
          />
        </FormField>
        <FormField v-if="q.type === 'short_text'" label="Placeholder" class="flex-2 min-w-160">
          <input
            type="text"
            maxlength="200"
            :value="settings.placeholder ?? ''"
            @input="setSetting('placeholder', valueOf($event))"
          />
        </FormField>
      </div>

      <div v-else-if="q.type === 'number'" class="flex-row">
        <FormField label="Least" help="Empty for none" class="flex-1 min-w-160">
          <input
            type="number"
            step="any"
            :value="settings.min ?? ''"
            @input="setSetting('min', nullableNumber(valueOf($event)))"
          />
        </FormField>
        <FormField label="Most" help="Empty for none" class="flex-1 min-w-160">
          <input
            type="number"
            step="any"
            :value="settings.max ?? ''"
            @input="setSetting('max', nullableNumber(valueOf($event)))"
          />
        </FormField>
        <label class="checkbox-inline">
          <input
            type="checkbox"
            :checked="!!settings.whole"
            @change="setSetting('whole', ($event.target as HTMLInputElement).checked)"
          />
          Whole numbers only
        </label>
      </div>

      <div v-else-if="q.type === 'multi_choice'" class="flex-row">
        <FormField label="Fewest picks" help="0 for none" class="flex-1 min-w-160">
          <input
            type="number"
            min="0"
            :max="q.options?.length ?? 0"
            :value="settings.minPicks ?? 0"
            @input="setSetting('minPicks', count(valueOf($event)))"
          />
        </FormField>
        <FormField label="Most picks" help="0 for no limit" class="flex-1 min-w-160">
          <input
            type="number"
            min="0"
            :max="q.options?.length ?? 0"
            :value="settings.maxPicks ?? 0"
            @input="setSetting('maxPicks', count(valueOf($event)))"
          />
        </FormField>
      </div>

      <template v-else-if="q.type === 'scale'">
        <div class="flex-row">
          <FormField label="Starts at" class="flex-1 min-w-160">
            <select
              :value="settings.from ?? 1"
              @change="setSetting('from', Number(valueOf($event)))"
            >
              <option :value="0">0</option>
              <option :value="1">1</option>
            </select>
          </FormField>
          <FormField label="Ends at" class="flex-1 min-w-160">
            <select :value="settings.to ?? 5" @change="setSetting('to', Number(valueOf($event)))">
              <option v-for="n in 9" :key="n" :value="n + 1">{{ n + 1 }}</option>
            </select>
          </FormField>
        </div>
        <div class="flex-row">
          <FormField label="Low end's words" class="flex-1 min-w-160">
            <input
              type="text"
              maxlength="100"
              :value="settings.lowLabel ?? ''"
              @input="setSetting('lowLabel', valueOf($event))"
            />
          </FormField>
          <FormField label="High end's words" class="flex-1 min-w-160">
            <input
              type="text"
              maxlength="100"
              :value="settings.highLabel ?? ''"
              @input="setSetting('highLabel', valueOf($event))"
            />
          </FormField>
        </div>
      </template>

      <div v-else-if="q.type === 'date'" class="flex-row">
        <FormField label="Earliest date" help="Empty for none" class="flex-1 min-w-160">
          <input
            type="date"
            :value="settings.earliest ?? ''"
            @input="setSetting('earliest', valueOf($event))"
          />
        </FormField>
        <FormField label="Latest date" help="Empty for none" class="flex-1 min-w-160">
          <input
            type="date"
            :value="settings.latest ?? ''"
            @input="setSetting('latest', valueOf($event))"
          />
        </FormField>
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
