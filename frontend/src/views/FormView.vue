<script setup lang="ts">
/**
 * One form, for answering (/forms/:id). A visitor reaches it from the form's link
 * (/f/<token>), which grants this browser's session the form; without that grant the
 * server answers as if there were no form, and the page says it opens from its link.
 *
 * Every section is on the one page. The answers are checked here first, by the same
 * rules the server uses (lib/formLogic), so each problem shows beside its question and
 * the first takes focus; the server checks them again. Only the answers to questions
 * shown are sent, and nothing is kept on the device.
 */
import { computed, onMounted, ref, useTemplateRef, watch } from 'vue'
import LoadingSpinner from '@/components/common/LoadingSpinner.vue'
import MarkdownText from '@/components/common/MarkdownText.vue'
import TurnstileWidget from '@/components/common/TurnstileWidget.vue'
import EmptyState from '@/components/common/ui/EmptyState.vue'
import FormRenderer from '@/components/player/FormRenderer.vue'
import { api, unwrap } from '@/api/client'
import { allQuestions, checkResponse, problemsByKey, type Answers } from '@/lib/formLogic'
import { useFormsStore } from '@/stores/forms'

const props = defineProps<{ id: string }>()
const forms = useFormsStore()

const formId = computed(() => Number(props.id))
const form = computed(() => (forms.publicForm?.id === formId.value ? forms.publicForm : null))

const answers = ref<Answers>({})
const problems = ref<Record<string, string>>({})
/** The confirmation once a response is sent; null while answering. */
const confirmation = ref<string | null>(null)
const turnstileSiteKey = ref('')
const turnstileToken = ref('')
const turnstile = useTemplateRef<InstanceType<typeof TurnstileWidget>>('turnstile')
const renderer = useTemplateRef<InstanceType<typeof FormRenderer>>('renderer')
const sentHeading = useTemplateRef<HTMLHeadingElement>('sent-heading')

const problemCount = computed(() => Object.keys(problems.value).length)
const ready = computed(() => !turnstileSiteKey.value || !!turnstileToken.value)

async function load(): Promise<void> {
  answers.value = {}
  problems.value = {}
  confirmation.value = null
  await forms.loadPublicForm(formId.value)
}

onMounted(async () => {
  void load()
  try {
    turnstileSiteKey.value = (await unwrap(api.GET('/config'))).turnstileSiteKey
  } catch {
    turnstileSiteKey.value = ''
  }
})
watch(formId, () => void load())

// A changed answer takes its problem away; the check runs again on Send.
watch(answers, (next, prev) => {
  const left = Object.fromEntries(
    Object.entries(problems.value).filter(([key]) => next[key] === prev[key]),
  )
  if (Object.keys(left).length !== problemCount.value) {
    problems.value = left
  }
})

async function send(): Promise<void> {
  const f = form.value
  if (!f?.definition || forms.sending) {
    return
  }
  // Only the answers to questions the form still has: one may have gone since the page
  // opened, and its answer would read as an answer to no question.
  const known = new Set(allQuestions(f.definition).map((q) => q.key))
  const given = Object.fromEntries(Object.entries(answers.value).filter(([k]) => known.has(k)))
  const checked = checkResponse(f.definition, given)
  if (checked.problems.length) {
    problems.value = problemsByKey(checked.problems)
    await renderer.value?.focusFirstProblem()
    return
  }
  problems.value = {}
  const out = await forms.sendResponse(f.id, f.revision, checked.kept, turnstileToken.value)
  // The token is single-use, either way.
  turnstileToken.value = ''
  turnstile.value?.reset()
  if (out.sent) {
    confirmation.value = out.confirmation
    answers.value = {}
    sentHeading.value?.scrollIntoView({ block: 'start' })
    window.setTimeout(() => sentHeading.value?.focus(), 0)
    return
  }
  problems.value = out.problems
  if (Object.keys(out.problems).length) {
    await renderer.value?.focusFirstProblem()
  }
}

/** Answers the form again, from empty. */
async function sendAnother(): Promise<void> {
  confirmation.value = null
  answers.value = {}
  problems.value = {}
  await forms.loadPublicForm(formId.value, true)
}
</script>

<template>
  <div>
    <div class="topbar">
      <span></span>
      <h2>
        <font-awesome-icon :icon="['fad', 'list-check']" />
        {{ form?.title ?? 'Form' }}
      </h2>
      <span></span>
    </div>

    <div class="tab-body content-container">
      <LoadingSpinner v-if="forms.publicLoading && !form" block label="Loading the form..." />
      <EmptyState
        v-else-if="forms.publicNotFound || !form"
        :icon="['fad', 'link']"
        text="This form opens from its link."
        hint="Open the link you were sent. If it no longer works, ask whoever sent it for a new one."
      />

      <div v-else-if="confirmation !== null" class="form-page">
        <h3 ref="sent-heading" class="section-heading" tabindex="-1">
          <font-awesome-icon :icon="['fas', 'circle-check']" /> Response Sent
        </h3>
        <MarkdownText v-if="confirmation" :source="confirmation" />
        <p v-else>Thank you, your response was sent.</p>
        <div class="form-actions">
          <button type="button" class="btn-action" @click="sendAnother">
            <font-awesome-icon :icon="['fas', 'rotate']" /> Send another response
          </button>
        </div>
      </div>

      <div v-else class="form-page">
        <MarkdownText v-if="form.description" :source="form.description" class="mb-16" />

        <p v-if="form.refusal || !form.definition" class="form-alert form-alert-warning">
          <font-awesome-icon :icon="['fas', 'circle-info']" class="form-alert-icon" />
          <span>{{ form.refusalMessage || 'This form isn’t taking responses right now.' }}</span>
        </p>

        <form v-else novalidate @submit.prevent="send">
          <FormRenderer
            ref="renderer"
            v-model:answers="answers"
            :definition="form.definition"
            :problems="problems"
            :heading-level="3"
          />
          <p v-if="problemCount" class="form-alert form-alert-danger">
            <font-awesome-icon :icon="['fas', 'circle-exclamation']" class="form-alert-icon" />
            <span>
              {{
                problemCount === 1
                  ? 'One answer needs another look.'
                  : `${problemCount} answers need another look.`
              }}
            </span>
          </p>
          <div v-if="turnstileSiteKey" class="turnstile-row">
            <TurnstileWidget
              ref="turnstile"
              :site-key="turnstileSiteKey"
              @verified="turnstileToken = $event"
              @expired="turnstileToken = ''"
              @error="turnstileToken = ''"
            />
          </div>
          <div class="form-actions">
            <button type="submit" class="btn-confirm" :disabled="!ready || forms.sending">
              <LoadingSpinner v-if="forms.sending" label="Sending..." />
              <template v-else>
                <font-awesome-icon :icon="['fas', 'paper-plane']" /> Send
              </template>
            </button>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>
