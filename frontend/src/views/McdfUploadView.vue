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
import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  useTemplateRef,
  watch,
  type ComponentPublicInstance,
} from 'vue'
import {
  KitAlert,
  KitButton,
  KitEmptyState,
  KitFileField,
  KitFormField,
  KitLoadingState,
  KitTextarea,
  KitTurnstileWidget,
} from '@jwill89/shared-components-vue'
import PageBar from '@/components/common/ui/PageBar.vue'
import UploadProgress from '@/components/common/ui/UploadProgress.vue'
import { api, unwrap } from '@/api/client'
import { formatSize } from '@/lib/format'
import { useMcdfUploadStore } from '@/stores/mcdfUpload'

const props = defineProps<{ id: string }>()
const store = useMcdfUploadStore()

/** The kinds of screenshot the server takes. */
const SCREENSHOT_KINDS = [
  { type: 'image/png', name: 'PNG' },
  { type: 'image/jpeg', name: 'JPEG' },
  { type: 'image/webp', name: 'WebP' },
]

const linkId = computed(() => Number(props.id))
const link = computed(() => (store.link?.id === linkId.value ? store.link : null))

/** What each file field holds: the one file chosen, or none. */
const files = ref<File[]>([])
const screenshots = ref<File[]>([])
const file = computed(() => files.value[0] ?? null)
const screenshot = computed(() => screenshots.value[0] ?? null)
const comment = ref('')
const problems = ref<{ file?: string; screenshot?: string; comment?: string }>({})
const turnstileSiteKey = ref('')
const turnstileToken = ref('')
const turnstile = useTemplateRef<InstanceType<typeof KitTurnstileWidget>>('turnstile')
const fileField = useTemplateRef<ComponentPublicInstance>('file-field')
const screenshotField = useTemplateRef<ComponentPublicInstance>('screenshot-field')
const commentField = useTemplateRef<ComponentPublicInstance>('comment-field')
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

// A problem goes once what it was about has changed.
watch(files, () => {
  problems.value = { ...problems.value, file: undefined }
})
watch(screenshots, () => {
  problems.value = { ...problems.value, screenshot: undefined }
})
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
  } else if (!SCREENSHOT_KINDS.some((kind) => kind.type === s.type)) {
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
  const field = problems.value.file
    ? fileField
    : problems.value.screenshot
      ? screenshotField
      : problems.value.comment
        ? commentField
        : null
  const el = field?.value?.$el as HTMLElement | undefined
  el?.querySelector<HTMLElement>('button, textarea')?.focus()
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
  files.value = []
  screenshots.value = []
  comment.value = ''
  problems.value = {}
  store.another()
}
</script>

<template>
  <div>
    <PageBar title="Send an MCDF" :icon="['fad', 'clothes-hanger']" />

    <div class="tab-body content-container">
      <KitLoadingState v-if="store.loading && !link" label="Loading the upload link..." />
      <KitEmptyState
        v-else-if="store.notFound || !link"
        title="This upload page opens from its link."
        message="Open the link you were given. If it no longer works, ask whoever gave it to you for a new one."
        ><template #icon><font-awesome-icon :icon="['fad', 'link']" /></template
      ></KitEmptyState>

      <div v-else-if="store.step === 'done'" class="form-page">
        <h2 ref="done-heading" class="section-heading" tabindex="-1">
          <font-awesome-icon :icon="['fas', 'circle-check']" /> MCDF Sent
        </h2>
        <p>
          It is in <strong>{{ link.folderName }}</strong> as
          <strong>{{ store.finishedName }}</strong>. Thank you!
        </p>
        <div class="form-actions form-actions--start">
          <KitButton variant="primary" @click="another">
            <template #icon><font-awesome-icon :icon="['fas', 'rotate']" /></template> Send Another
          </KitButton>
        </div>
      </div>

      <div v-else class="form-page">
        <p class="mb-16">
          Your MCDF goes into <strong>{{ link.folderName }}</strong>, with a screenshot of the
          character and a comment if you like.
        </p>

        <KitAlert v-if="!link.uploadsOpen" tone="warning">
          This link isn’t taking uploads right now. Ask whoever gave it to you.
        </KitAlert>
        <KitAlert v-else-if="!link.available" tone="warning">
          The library can’t be reached right now. Try again later.
        </KitAlert>

        <form novalidate @submit.prevent="send">
          <KitFormField
            ref="file-field"
            v-slot="field"
            group
            label="MCDF"
            required
            :error="problems.file"
            hint="The .mcdf file Mare Synchronos saved."
          >
            <KitFileField
              v-bind="field"
              v-model="files"
              drop
              :accept="[{ type: '.mcdf', name: 'MCDF' }]"
              :max-size="link.maxMcdfBytes"
              :busy="store.busy"
            />
          </KitFormField>

          <KitFormField
            ref="screenshot-field"
            v-slot="field"
            group
            label="Screenshot"
            required
            :error="problems.screenshot"
            hint="A picture of the character."
          >
            <KitFileField
              v-bind="field"
              v-model="screenshots"
              previews
              drop
              :accept="SCREENSHOT_KINDS"
              :max-size="link.maxScreenshotBytes"
              :busy="store.busy"
            />
          </KitFormField>

          <KitFormField
            ref="comment-field"
            v-slot="field"
            label="Comment (optional)"
            :error="problems.comment"
          >
            <KitTextarea
              v-bind="field"
              v-model="comment"
              :rows="4"
              :limit="link.maxComment"
              :disabled="store.busy"
            />
          </KitFormField>

          <UploadProgress
            v-if="store.busy || store.sent > 0"
            class="mb-16"
            :percent="store.percent"
            :label="progressLabel"
            :processing="store.step === 'finishing'"
            aria-label="MCDF upload progress"
          />

          <KitAlert v-if="store.problem" tone="error" live>
            {{ store.problem }}
            <template v-if="store.canCarryOn">
              What arrived is kept for a day: choose the same file again and press Upload to carry
              on from there.
            </template>
          </KitAlert>

          <div v-if="turnstileSiteKey && needsCheck" class="turnstile-row">
            <KitTurnstileWidget
              ref="turnstile"
              v-model="turnstileToken"
              :site-key="turnstileSiteKey"
            />
          </div>
          <div class="form-actions form-actions--start">
            <KitButton
              type="submit"
              variant="success"
              :loading="store.busy"
              :disabled="!open || !ready || store.busy"
            >
              <template #icon><font-awesome-icon :icon="['fad', 'cloud-arrow-up']" /></template>
              Upload
            </KitButton>
            <KitButton v-if="store.busy || store.kept" @click="store.cancel()">
              <template #icon><font-awesome-icon :icon="['fas', 'ban']" /></template> Cancel
            </KitButton>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>
