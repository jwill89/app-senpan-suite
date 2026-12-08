<script setup lang="ts">
/**
 * An upload link's page (/mcdf-upload/:id). A visitor reaches it from the link
 * (/u/<token>), which grants this browser's session the link; without that grant the
 * server answers as if there were no link, and the page says it opens from its link.
 *
 * The visitor chooses the MCDF, a screenshot and an optional comment, which are
 * checked here first by the server's own limits; the MCDF then goes a piece at a time
 * with its progress shown, and the screenshot finishes it (stores/mcdfUpload). Leaving
 * the page while it sends asks first.
 */
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import LoadingSpinner from '@/components/common/LoadingSpinner.vue'
import TurnstileWidget from '@/components/common/TurnstileWidget.vue'
import EmptyState from '@/components/common/ui/EmptyState.vue'
import FormActions from '@/components/common/ui/FormActions.vue'
import FormField from '@/components/common/ui/FormField.vue'
import UploadProgress from '@/components/common/ui/UploadProgress.vue'
import { api, unwrap } from '@/api/client'
import { formatSize } from '@/lib/format'
import { useMcdfUploadStore } from '@/stores/mcdfUpload'

const props = defineProps<{ id: string }>()
const store = useMcdfUploadStore()

/** The screenshot types the server takes, as a file input's accept list. */
const SCREENSHOT_TYPES = ['image/png', 'image/jpeg', 'image/webp']

const linkId = computed(() => Number(props.id))
const link = computed(() => (store.link?.id === linkId.value ? store.link : null))

const file = ref<File | null>(null)
const screenshot = ref<File | null>(null)
const comment = ref('')
const problems = ref<{ file?: string; screenshot?: string; comment?: string }>({})
const turnstileSiteKey = ref('')
const turnstileToken = ref('')
const turnstile = useTemplateRef<InstanceType<typeof TurnstileWidget>>('turnstile')
const fileInput = useTemplateRef<HTMLInputElement>('file-input')
const screenshotInput = useTemplateRef<HTMLInputElement>('screenshot-input')
const commentInput = useTemplateRef<HTMLTextAreaElement>('comment-input')
const doneHeading = useTemplateRef<HTMLHeadingElement>('done-heading')

/** Whether sending needs the bot check: anything but finishing an MCDF that has arrived. */
const needsCheck = computed(() => !file.value || !store.arrived(file.value))
const ready = computed(() => !turnstileSiteKey.value || !needsCheck.value || !!turnstileToken.value)
const open = computed(() => !!link.value?.uploadsOpen && link.value.available)
// In code points, as the server counts.
const commentLength = computed(() => Array.from(comment.value).length)

const progressLabel = computed(() => {
  if (store.step === 'finishing') {
    return 'Saving the screenshot...'
  }
  const sent = `${formatSize(store.sent)} of ${formatSize(store.total)}`
  if (store.waiting) {
    return `${sent}. Trying again in ${store.waiting} s...`
  }
  if (store.carriedFrom) {
    return `${sent}, carrying on from ${formatSize(store.carriedFrom)}`
  }
  return sent
})

onMounted(async () => {
  window.addEventListener('beforeunload', holdWhileSending)
  void store.loadLink(linkId.value)
  try {
    turnstileSiteKey.value = (await unwrap(api.GET('/config'))).turnstileSiteKey
  } catch {
    turnstileSiteKey.value = ''
  }
})
onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', holdWhileSending)
  if (store.busy) {
    void store.cancel()
  }
})
watch(linkId, (id) => void store.loadLink(id))

// The server's word on the screenshot or the comment shows beside it.
watch(
  () => store.fieldProblems,
  (fields) => {
    problems.value = { ...problems.value, ...fields }
  },
)

/** Asks before the page is left while the MCDF is on its way. */
function holdWhileSending(e: BeforeUnloadEvent): void {
  if (store.busy) {
    e.preventDefault()
  }
}

function pickFile(e: Event): void {
  file.value = (e.target as HTMLInputElement).files?.[0] ?? null
  problems.value = { ...problems.value, file: undefined }
}

function pickScreenshot(e: Event): void {
  screenshot.value = (e.target as HTMLInputElement).files?.[0] ?? null
  problems.value = { ...problems.value, screenshot: undefined }
}

watch(comment, () => {
  problems.value = { ...problems.value, comment: undefined }
})

/** What is wrong with the choices before anything is sent, by the server's limits. */
function check(): typeof problems.value {
  const l = link.value
  const found: typeof problems.value = {}
  if (!l) {
    return found
  }
  const f = file.value
  if (!f) {
    found.file = 'Choose the MCDF to send.'
  } else if (!f.name.toLowerCase().endsWith('.mcdf')) {
    found.file = 'Choose the .mcdf file Mare Synchronos saved.'
  } else if (f.size === 0) {
    found.file = 'That file is empty.'
  } else if (f.size > l.maxMcdfBytes) {
    found.file = `That file is over ${formatSize(l.maxMcdfBytes)}.`
  }
  const s = screenshot.value
  if (!s) {
    found.screenshot = 'Choose a screenshot of the character.'
  } else if (!SCREENSHOT_TYPES.includes(s.type)) {
    found.screenshot = 'The screenshot must be a PNG, JPEG or WebP image.'
  } else if (s.size > l.maxScreenshotBytes) {
    found.screenshot = `That screenshot is over ${formatSize(l.maxScreenshotBytes)}.`
  }
  if (commentLength.value > l.maxComment) {
    found.comment = `A comment is at most ${l.maxComment.toLocaleString()} characters.`
  }
  return found
}

function focusFirstProblem(): void {
  if (problems.value.file) {
    fileInput.value?.focus()
  } else if (problems.value.screenshot) {
    screenshotInput.value?.focus()
  } else if (problems.value.comment) {
    commentInput.value?.focus()
  }
}

async function send(): Promise<void> {
  if (store.busy) {
    return
  }
  problems.value = check()
  if (Object.values(problems.value).some(Boolean) || !file.value || !screenshot.value) {
    focusFirstProblem()
    return
  }
  const token = needsCheck.value ? turnstileToken.value : ''
  const done = await store.send(file.value, screenshot.value, comment.value, token)
  if (token) {
    // The token is single-use, either way.
    turnstileToken.value = ''
    turnstile.value?.reset()
  }
  if (done) {
    window.setTimeout(() => doneHeading.value?.focus(), 0)
  } else {
    focusFirstProblem()
  }
}

/** Clears the choices for the next MCDF. */
function another(): void {
  file.value = null
  screenshot.value = null
  comment.value = ''
  problems.value = {}
  store.another()
}
</script>

<template>
  <div>
    <div class="topbar">
      <span></span>
      <h2><font-awesome-icon :icon="['fad', 'clothes-hanger']" /> Send an MCDF</h2>
      <span></span>
    </div>

    <div class="tab-body content-container">
      <LoadingSpinner v-if="store.loading && !link" block label="Loading the upload link..." />
      <EmptyState
        v-else-if="store.notFound || !link"
        :icon="['fad', 'link']"
        text="This upload page opens from its link."
        hint="Open the link you were given. If it no longer works, ask whoever gave it to you for a new one."
      />

      <div v-else-if="store.step === 'done'" class="form-page">
        <h3 ref="done-heading" class="section-heading" tabindex="-1">
          <font-awesome-icon :icon="['fas', 'circle-check']" /> MCDF Sent
        </h3>
        <p>
          It is in <strong>{{ link.folderName }}</strong> as
          <strong>{{ store.finishedName }}</strong>. Thank you!
        </p>
        <FormActions align="start">
          <button type="button" class="btn-action" @click="another">
            <font-awesome-icon :icon="['fas', 'rotate']" /> Send Another
          </button>
        </FormActions>
      </div>

      <div v-else class="form-page">
        <p class="mb-16">
          Your MCDF goes into <strong>{{ link.folderName }}</strong>, with a screenshot of the
          character and a comment if you like.
        </p>

        <p v-if="!link.uploadsOpen" class="form-alert form-alert-warning">
          <font-awesome-icon :icon="['fas', 'circle-info']" class="form-alert-icon" />
          <span>This link isn’t taking uploads right now. Ask whoever gave it to you.</span>
        </p>
        <p v-else-if="!link.available" class="form-alert form-alert-warning">
          <font-awesome-icon :icon="['fas', 'circle-info']" class="form-alert-icon" />
          <span>The library can’t be reached right now. Try again later.</span>
        </p>

        <form novalidate @submit.prevent="send">
          <FormField
            label="MCDF"
            required
            :help="`The .mcdf file Mare Synchronos saved, up to ${formatSize(link.maxMcdfBytes)}.`"
          >
            <input
              ref="file-input"
              type="file"
              accept=".mcdf"
              :disabled="store.busy"
              :aria-invalid="problems.file ? 'true' : undefined"
              :aria-describedby="problems.file ? 'mcdf-file-problem' : undefined"
              @change="pickFile"
            />
          </FormField>
          <p v-if="problems.file" id="mcdf-file-problem" class="form-question-problem">
            {{ problems.file }}
          </p>

          <FormField
            label="Screenshot"
            required
            :help="`A PNG, JPEG or WebP of the character, up to ${formatSize(link.maxScreenshotBytes)}.`"
          >
            <input
              ref="screenshot-input"
              type="file"
              :accept="SCREENSHOT_TYPES.join(',')"
              :disabled="store.busy"
              :aria-invalid="problems.screenshot ? 'true' : undefined"
              :aria-describedby="problems.screenshot ? 'mcdf-screenshot-problem' : undefined"
              @change="pickScreenshot"
            />
          </FormField>
          <p v-if="problems.screenshot" id="mcdf-screenshot-problem" class="form-question-problem">
            {{ problems.screenshot }}
          </p>

          <FormField
            label="Comment"
            :help="`Optional. ${commentLength.toLocaleString()} of ${link.maxComment.toLocaleString()} characters.`"
          >
            <textarea
              ref="comment-input"
              v-model="comment"
              rows="4"
              :disabled="store.busy"
              :aria-invalid="problems.comment ? 'true' : undefined"
              :aria-describedby="problems.comment ? 'mcdf-comment-problem' : undefined"
            ></textarea>
          </FormField>
          <p v-if="problems.comment" id="mcdf-comment-problem" class="form-question-problem">
            {{ problems.comment }}
          </p>

          <UploadProgress
            v-if="store.busy || store.sent > 0"
            class="mb-16"
            :percent="store.percent"
            :label="progressLabel"
            :processing="store.step === 'finishing'"
            aria-label="MCDF upload progress"
          />

          <p v-if="store.problem" class="form-alert form-alert-danger" role="alert">
            <font-awesome-icon :icon="['fas', 'circle-exclamation']" class="form-alert-icon" />
            <span>
              {{ store.problem }}
              <template v-if="store.canCarryOn">
                What arrived is kept for a day: choose the same file again and press Upload to carry
                on from there.
              </template>
            </span>
          </p>

          <div v-if="turnstileSiteKey && needsCheck" class="turnstile-row">
            <TurnstileWidget
              ref="turnstile"
              :site-key="turnstileSiteKey"
              @verified="turnstileToken = $event"
              @expired="turnstileToken = ''"
              @error="turnstileToken = ''"
            />
          </div>
          <FormActions align="start">
            <button type="submit" class="btn-confirm" :disabled="!open || !ready || store.busy">
              <LoadingSpinner v-if="store.busy" label="Sending..." />
              <template v-else>
                <font-awesome-icon :icon="['fad', 'cloud-arrow-up']" /> Upload
              </template>
            </button>
            <button
              v-if="store.busy || store.kept"
              type="button"
              class="btn-neutral"
              @click="store.cancel()"
            >
              <font-awesome-icon :icon="['fas', 'ban']" /> Cancel
            </button>
          </FormActions>
        </form>
      </div>
    </div>
  </div>
</template>
