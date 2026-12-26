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
import {
  KitAlert,
  KitButton,
  KitDialog,
  KitEmptyState,
  KitFormField,
  KitIconButton,
  KitSelect,
  KitTextField,
} from '@jwill89/shared-components-vue'
import type { FormSectionDef } from '@/api/client'
import MarkdownEditor from '@/components/common/MarkdownEditor.vue'
import FormRenderer from '@/components/player/FormRenderer.vue'
import FormBuilderCondition from './FormBuilderCondition.vue'
import FormBuilderQuestion from './FormBuilderQuestion.vue'
import StatusText from '@/components/common/ui/StatusText.vue'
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
    <KitAlert
      v-if="forms.changedElsewhere"
      tone="warning"
      live
      title="These questions were saved from another page"
    >
      Saving now would overwrite those changes, so it's refused. Reading them again loses what you
      changed here.
      <template #actions>
        <KitButton variant="warning" size="small" @click="forms.discardChanges()">
          Read Them Again
        </KitButton>
      </template>
    </KitAlert>

    <div class="form-builder-bar">
      <StatusText v-if="forms.questionsDirty" tone="warning">Unsaved changes</StatusText>
      <StatusText v-else>Saved</StatusText>
      <div class="flex-toolbar flex-toolbar--tight">
        <KitButton size="small" @click="openPreview">
          <template #icon><font-awesome-icon :icon="['fas', 'eye']" /></template> Preview
        </KitButton>
        <KitButton
          size="small"
          :disabled="!forms.questionsDirty || forms.savingDefinition"
          @click="discard"
        >
          <template #icon><font-awesome-icon :icon="['fas', 'arrow-rotate-left']" /></template>
          Discard
        </KitButton>
        <KitButton
          variant="success"
          size="small"
          :loading="forms.savingDefinition"
          :disabled="!forms.questionsDirty || forms.savingDefinition"
          @click="save"
        >
          <template #icon><font-awesome-icon :icon="['fas', 'floppy-disk']" /></template> Save
          Questions
        </KitButton>
      </div>
    </div>

    <KitAlert v-if="problemCount" tone="error">
      {{ forms.definitionProblem || 'Some questions need another look: each is marked below.' }}
    </KitAlert>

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
          <h3 :id="`form-section-${s.key}-heading`" class="section-heading m-0 flex-1">
            Section {{ si + 1 }}<template v-if="s.title">: {{ s.title }}</template>
          </h3>
          <div class="row-actions">
            <KitIconButton
              size="small"
              :disabled="si === 0"
              :label="`Move section ${si + 1} up`"
              title="Move up"
              @click="moveSection(si, -1)"
            >
              <font-awesome-icon :icon="['fas', 'arrow-up']" />
            </KitIconButton>
            <KitIconButton
              size="small"
              :disabled="si === def.sections.length - 1"
              :label="`Move section ${si + 1} down`"
              title="Move down"
              @click="moveSection(si, 1)"
            >
              <font-awesome-icon :icon="['fas', 'arrow-down']" />
            </KitIconButton>
            <KitIconButton
              variant="danger"
              size="small"
              :disabled="def.sections.length <= 1"
              :label="`Delete section ${si + 1}`"
              title="Delete section"
              @click="removeSection(si)"
            >
              <font-awesome-icon :icon="['fas', 'trash']" />
            </KitIconButton>
          </div>
        </div>

        <KitFormField v-slot="field" label="Title" hint="Its heading; leave empty for none.">
          <KitTextField v-bind="field" v-model="s.title" maxlength="200" />
        </KitFormField>
        <KitFormField
          v-slot="field"
          label="Description"
          hint="Shown under its heading; empty for none."
          group
        >
          <MarkdownEditor v-bind="field" v-model="s.description" :limit="5000" short />
        </KitFormField>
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
        <KitEmptyState v-if="!s.questions.length" title="No questions in this section yet." />

        <div class="flex-toolbar flex-toolbar--tight">
          <label class="sr-only" :for="`form-section-${s.key}-new-type`">
            Type of the new question
          </label>
          <KitSelect
            :id="`form-section-${s.key}-new-type`"
            :model-value="newType[s.key] ?? 'short_text'"
            :options="QUESTION_TYPES.map((t) => ({ value: t.value, label: t.label }))"
            @update:model-value="newType[s.key] = $event"
          />
          <KitButton
            variant="success"
            size="small"
            :disabled="questionCount >= MAX_QUESTIONS"
            @click="addQuestion(s)"
          >
            <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template> Add Question
          </KitButton>
        </div>
      </section>
    </VueDraggable>

    <KitButton
      variant="success"
      :disabled="def.sections.length >= MAX_SECTIONS"
      @click="addSection"
    >
      <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template> Add Section
    </KitButton>

    <KitDialog
      v-model:open="previewing"
      width="wide"
      :title="`Preview: ${forms.selected?.title ?? ''}`"
      description="As a visitor sees it, with what is unsaved. Answers here go nowhere."
    >
      <FormRenderer v-model:answers="previewAnswers" :definition="def" :heading-level="3" />
    </KitDialog>
  </div>
</template>
