<script setup lang="ts">
/**
 * The form builder: a form's sections as panels holding their questions, edited as a
 * draft (the forms store's) and saved together. Sections drag into a new order, and
 * questions between sections; either also moves up and down by buttons, a question
 * a step at a time, crossing into the next section at an end. Each section and
 * question can show only when a condition on the answers above it holds; a condition
 * left naming a question that has moved below it is flagged, and Save says so before
 * sending.
 *
 * The bar above the sections says when there are unsaved changes, and holds Preview
 * (the form as a visitor sees it, answering included), Discard and Save.
 */
import { computed, ref } from 'vue'
import { VueDraggable } from 'vue-draggable-plus'
import type { FormSectionDef } from '@/api/client'
import LoadingSpinner from '@/components/common/LoadingSpinner.vue'
import MarkdownEditor from '@/components/common/MarkdownEditor.vue'
import ModalOverlay from '@/components/common/ModalOverlay.vue'
import EmptyState from '@/components/common/ui/EmptyState.vue'
import FormField from '@/components/common/ui/FormField.vue'
import FormRenderer from '@/components/player/FormRenderer.vue'
import FormBuilderCondition from './FormBuilderCondition.vue'
import FormBuilderQuestion from './FormBuilderQuestion.vue'
import {
  MAX_QUESTIONS,
  MAX_SECTIONS,
  QUESTION_TYPES,
  allQuestions,
  copyQuestion,
  newQuestion,
  newSection,
  removeRulesNaming,
  rulesNaming,
  type Answers,
  type QuestionType,
} from '@/lib/formLogic'
import { useFormsStore } from '@/stores/forms'
import { useUiStore } from '@/stores/ui'

const forms = useFormsStore()
const ui = useUiStore()

/** Questions whose editors are open, by key. */
const expanded = ref(new Set<string>())
/** The type each section's Add Question makes, by section key. */
const newType = ref<Record<string, QuestionType>>({})
const previewing = ref(false)
const previewAnswers = ref<Answers>({})

const def = computed(() => forms.draft)
const questionCount = computed(() => (def.value ? allQuestions(def.value).length : 0))
const problemCount = computed(
  () => Object.keys(forms.definitionProblems).length + (forms.definitionProblem ? 1 : 0),
)

/** Each question's place among all of the form's, from 1. */
const numbers = computed(() => {
  const out: Record<string, number> = {}
  allQuestions(def.value ?? { v: 1, sections: [] }).forEach((q, i) => {
    out[q.key] = i + 1
  })
  return out
})

function toggle(key: string): void {
  const open = new Set(expanded.value)
  if (!open.delete(key)) {
    open.add(key)
  }
  expanded.value = open
}

function addQuestion(s: FormSectionDef): void {
  if (questionCount.value >= MAX_QUESTIONS) {
    return
  }
  const q = newQuestion(newType.value[s.key] ?? 'short_text')
  s.questions.push(q)
  toggle(q.key)
}

function duplicateQuestion(s: FormSectionDef, i: number): void {
  const q = s.questions[i]
  if (!q || questionCount.value >= MAX_QUESTIONS) {
    return
  }
  const copy = copyQuestion(q)
  copy.label = copy.label ? `${copy.label} (Copy)` : copy.label
  s.questions.splice(i + 1, 0, copy)
  toggle(copy.key)
}

async function removeQuestion(s: FormSectionDef, i: number): Promise<void> {
  const d = def.value
  const q = s.questions[i]
  if (!d || !q) {
    return
  }
  const naming = rulesNaming(d, q.key)
  if (
    naming &&
    !(await ui.confirm(
      `${naming === 1 ? 'A condition names' : `${String(naming)} conditions name`} this question. Delete it, and ${naming === 1 ? 'that rule' : 'those rules'} with it?`,
      { title: 'Delete question', confirmText: 'Delete' },
    ))
  ) {
    return
  }
  removeRulesNaming(d, q.key)
  s.questions.splice(i, 1)
}

/**
 * Moves a question a step up or down; at the top or bottom of its section it crosses
 * into the end of the section above or the start of the one below.
 */
function moveQuestion(si: number, qi: number, by: -1 | 1): void {
  const sections = def.value?.sections ?? []
  const s = sections[si]
  const [q] = s ? s.questions.splice(qi, 1) : []
  if (!s || !q) {
    return
  }
  const j = qi + by
  if (j >= 0 && j <= s.questions.length) {
    s.questions.splice(j, 0, q)
    return
  }
  const next = sections[si + by]
  if (!next) {
    s.questions.splice(qi, 0, q)
    return
  }
  if (by < 0) {
    next.questions.push(q)
  } else {
    next.questions.unshift(q)
  }
}

function canMove(si: number, qi: number, by: -1 | 1): boolean {
  const sections = def.value?.sections ?? []
  const s = sections[si]
  if (!s) {
    return false
  }
  const j = qi + by
  return (j >= 0 && j < s.questions.length) || !!sections[si + by]
}

function addSection(): void {
  const d = def.value
  if (d && d.sections.length < MAX_SECTIONS) {
    d.sections.push(newSection())
  }
}

function moveSection(si: number, by: -1 | 1): void {
  const sections = def.value?.sections ?? []
  const [s] = sections.splice(si, 1)
  if (s) {
    sections.splice(Math.min(Math.max(si + by, 0), sections.length), 0, s)
  }
}

async function removeSection(si: number): Promise<void> {
  const d = def.value
  const s = d?.sections[si]
  if (!d || !s || d.sections.length <= 1) {
    return
  }
  const held = s.questions.length
  if (
    held &&
    !(await ui.confirm(
      `Delete this section and its ${held === 1 ? 'question' : `${String(held)} questions`}? Any condition naming them goes too.`,
      { title: 'Delete section', confirmText: 'Delete' },
    ))
  ) {
    return
  }
  for (const q of s.questions) {
    removeRulesNaming(d, q.key)
  }
  d.sections.splice(si, 1)
}

function openPreview(): void {
  previewAnswers.value = {}
  previewing.value = true
}

async function discard(): Promise<void> {
  if (
    await ui.confirm('Throw away the changes to these questions since they were last saved?', {
      title: 'Discard changes',
      confirmText: 'Discard',
    })
  ) {
    await forms.discardChanges()
  }
}

async function save(): Promise<void> {
  const saved = await forms.saveDefinition()
  if (!saved) {
    // Open each question that needs a look, so its problem and its fields show.
    const open = new Set(expanded.value)
    for (const key of Object.keys(forms.definitionProblems)) {
      open.add(key)
    }
    expanded.value = open
  }
}
</script>

<template>
  <div v-if="def" class="form-builder">
    <p v-if="forms.changedElsewhere" class="form-alert form-alert-warning">
      <font-awesome-icon :icon="['fas', 'triangle-exclamation']" class="form-alert-icon" />
      <span>
        These questions were saved from another page since you opened them. Saving now would
        overwrite those changes, so it's refused:
        <button type="button" class="btn-caution btn-sm" @click="forms.discardChanges()">
          Read Them Again
        </button>
        (your changes here are lost).
      </span>
    </p>

    <div class="form-builder-bar">
      <span v-if="forms.questionsDirty" class="badge badge--warning">Unsaved changes</span>
      <span v-else class="text-muted text-sm">Saved</span>
      <div class="flex-toolbar flex-toolbar--tight">
        <button type="button" class="btn-view btn-sm" @click="openPreview">
          <font-awesome-icon :icon="['fas', 'eye']" /> Preview
        </button>
        <button
          type="button"
          class="btn-neutral btn-sm"
          :disabled="!forms.questionsDirty || forms.savingDefinition"
          @click="discard"
        >
          <font-awesome-icon :icon="['fas', 'arrow-rotate-left']" /> Discard
        </button>
        <button
          type="button"
          class="btn-confirm btn-sm"
          :disabled="!forms.questionsDirty || forms.savingDefinition"
          @click="save"
        >
          <LoadingSpinner v-if="forms.savingDefinition" label="Saving..." />
          <template v-else>
            <font-awesome-icon :icon="['fas', 'floppy-disk']" /> Save Questions
          </template>
        </button>
      </div>
    </div>

    <p v-if="problemCount" class="form-alert form-alert-danger">
      <font-awesome-icon :icon="['fas', 'circle-exclamation']" class="form-alert-icon" />
      <span>
        {{ forms.definitionProblem || 'Some questions need another look: each is marked below.' }}
      </span>
    </p>

    <VueDraggable
      v-model="def.sections"
      class="stack stack--loose"
      handle="[data-section-handle]"
      :animation="150"
      ghost-class="is-dragging"
    >
      <section
        v-for="(s, si) in def.sections"
        :key="s.key"
        class="form-builder-section"
        :class="{ 'is-invalid': forms.definitionProblems[s.key] }"
        :aria-labelledby="`form-section-${s.key}-heading`"
      >
        <div class="form-builder-section-head">
          <span class="drag-handle" data-section-handle title="Drag to move" aria-hidden="true">
            <font-awesome-icon :icon="['fad', 'bars']" />
          </span>
          <h4 :id="`form-section-${s.key}-heading`" class="section-heading m-0 flex-1">
            Section {{ si + 1 }}<template v-if="s.title">: {{ s.title }}</template>
          </h4>
          <div class="row-actions">
            <button
              type="button"
              class="btn-neutral btn-sm"
              :disabled="si === 0"
              :aria-label="`Move section ${si + 1} up`"
              title="Move up"
              @click="moveSection(si, -1)"
            >
              <font-awesome-icon :icon="['fas', 'arrow-up']" />
            </button>
            <button
              type="button"
              class="btn-neutral btn-sm"
              :disabled="si === def.sections.length - 1"
              :aria-label="`Move section ${si + 1} down`"
              title="Move down"
              @click="moveSection(si, 1)"
            >
              <font-awesome-icon :icon="['fas', 'arrow-down']" />
            </button>
            <button
              type="button"
              class="btn-danger btn-sm"
              :disabled="def.sections.length <= 1"
              :aria-label="`Delete section ${si + 1}`"
              title="Delete section"
              @click="removeSection(si)"
            >
              <font-awesome-icon :icon="['fas', 'trash']" />
            </button>
          </div>
        </div>

        <FormField label="Title" help="Its heading; leave empty for none.">
          <input v-model="s.title" type="text" maxlength="200" />
        </FormField>
        <FormField
          label="Description"
          help="Shown under its heading. Markdown; leave empty for none."
        >
          <MarkdownEditor v-model="s.description" min-height="60px" />
        </FormField>
        <FormBuilderCondition
          v-model="s.showIf"
          :definition="def"
          :holder-key="s.key"
          noun="section"
          :problem="forms.definitionProblems[s.key] ?? ''"
        />

        <VueDraggable
          v-model="s.questions"
          class="form-builder-questions"
          :group="{ name: 'form-questions' }"
          handle=".drag-handle"
          :animation="150"
          ghost-class="is-dragging"
        >
          <FormBuilderQuestion
            v-for="(q, qi) in s.questions"
            :key="q.key"
            :question="q"
            :definition="def"
            :number="numbers[q.key] ?? 0"
            :expanded="expanded.has(q.key)"
            :can-move-up="canMove(si, qi, -1)"
            :can-move-down="canMove(si, qi, 1)"
            :problem="forms.definitionProblems[q.key] ?? ''"
            @update:question="s.questions.splice(qi, 1, $event)"
            @toggle="toggle(q.key)"
            @move-up="moveQuestion(si, qi, -1)"
            @move-down="moveQuestion(si, qi, 1)"
            @duplicate="duplicateQuestion(s, qi)"
            @remove="removeQuestion(s, qi)"
          />
        </VueDraggable>
        <EmptyState v-if="!s.questions.length" text="No questions in this section yet." />

        <div class="flex-toolbar flex-toolbar--tight">
          <label class="sr-only" :for="`form-section-${s.key}-new-type`">
            Type of the new question
          </label>
          <select
            :id="`form-section-${s.key}-new-type`"
            :value="newType[s.key] ?? 'short_text'"
            @change="newType[s.key] = ($event.target as HTMLSelectElement).value as QuestionType"
          >
            <option v-for="t in QUESTION_TYPES" :key="t.value" :value="t.value">
              {{ t.label }}
            </option>
          </select>
          <button
            type="button"
            class="btn-confirm btn-sm"
            :disabled="questionCount >= MAX_QUESTIONS"
            @click="addQuestion(s)"
          >
            <font-awesome-icon :icon="['fas', 'plus']" /> Add Question
          </button>
        </div>
      </section>
    </VueDraggable>

    <button
      type="button"
      class="btn-confirm"
      :disabled="def.sections.length >= MAX_SECTIONS"
      @click="addSection"
    >
      <font-awesome-icon :icon="['fas', 'plus']" /> Add Section
    </button>

    <ModalOverlay
      v-if="previewing"
      aria-label="Preview of the form"
      :box-style="{ maxWidth: '760px' }"
      @close="previewing = false"
    >
      <div class="sub-page-header">
        <h3>Preview: {{ forms.selected?.title }}</h3>
        <button type="button" class="btn-neutral btn-sm" @click="previewing = false">Close</button>
      </div>
      <p class="text-muted text-sm">
        As a visitor sees it, with what is unsaved. Answers here go nowhere.
      </p>
      <FormRenderer v-model:answers="previewAnswers" :definition="def" :heading-level="4" />
    </ModalOverlay>
  </div>
</template>
