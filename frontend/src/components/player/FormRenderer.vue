<script setup lang="ts">
/**
 * A form's questions as a visitor answers them: every section on the one page, each
 * showing only while its condition holds, and each question likewise. The answers are
 * the caller's (`v-model:answers`); a hidden question keeps its answer, so it comes back
 * as it was if the question shows again, and the caller sends only what checkResponse
 * keeps. Problems, by question key, show beside their questions.
 *
 * Used by the public page and by the builder's preview, so both show one form alike.
 */
import { computed, nextTick, useId, useTemplateRef } from 'vue'
import type { FormDefinition, FormSectionDef } from '@/api/client'
import MarkdownText from '@/components/common/MarkdownText.vue'
import FormSection from '@/components/common/ui/FormSection.vue'
import { visible, type Answers } from '@/lib/formLogic'
import FormRendererQuestion from './FormRendererQuestion.vue'

const props = withDefaults(
  defineProps<{
    definition: FormDefinition
    /** What is wrong with each answer, by question key. */
    problems?: Record<string, string>
    /** The sections' heading level: one below the heading the form sits under. */
    headingLevel?: 2 | 3 | 4 | 5
  }>(),
  { problems: () => ({}), headingLevel: 2 },
)

const answers = defineModel<Answers>('answers', { required: true })

const idBase = useId()
const root = useTemplateRef<HTMLDivElement>('root')

const shown = computed(() => visible(props.definition, answers.value))

function shownQuestions(s: FormSectionDef): FormSectionDef['questions'] {
  return s.questions.filter((q) => shown.value[q.key])
}

function setAnswer(key: string, value: unknown): void {
  answers.value = { ...answers.value, [key]: value }
}

/** Moves focus to the first question with a problem, and brings it into view. */
async function focusFirstProblem(): Promise<void> {
  await nextTick()
  const questions = root.value?.querySelectorAll<HTMLElement>('[data-question]') ?? []
  const first = [...questions].find((el) => props.problems[el.dataset.question ?? ''])
  const control = first?.querySelector<HTMLElement>(
    'input:not([aria-hidden="true"], [type="hidden"]), textarea, button, [role="spinbutton"]',
  )
  first?.scrollIntoView({ block: 'center' })
  control?.focus()
}

defineExpose({ focusFirstProblem })
</script>

<template>
  <div ref="root" class="form-renderer">
    <template v-for="s in definition.sections" :key="s.key">
      <component
        :is="s.title ? FormSection : 'div'"
        v-if="shown[s.key]"
        v-bind="
          s.title ? { title: s.title, level: headingLevel } : { class: 'form-renderer-group' }
        "
      >
        <MarkdownText v-if="s.description" :source="s.description" />
        <FormRendererQuestion
          v-for="q in shownQuestions(s)"
          :key="q.key"
          :question="q"
          :model-value="answers[q.key]"
          :problem="problems[q.key] ?? ''"
          :id-base="idBase"
          @update:model-value="setAnswer(q.key, $event)"
        />
      </component>
    </template>
  </div>
</template>
