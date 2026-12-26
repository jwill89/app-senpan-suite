<script setup lang="ts">
/**
 * Posts the artist's finished plaque for one request: pick the image, look it over,
 * send it. The server posts it to the request's day on Discord - "Requested by
 * <character>, made by <artist>" - marks the request complete, and keeps no copy.
 * There is no review step; the artist is staff.
 */
import { computed, ref, watch } from 'vue'
import {
  KitDialog,
  KitFileField,
  KitFormField,
  type KitFileKind,
} from '@jwill89/shared-components-vue'
import { participantLabel } from '@/lib/participant'
import { useEmaStore } from '@/stores/ema'
import type { EmaPlaque } from '@/api/client'

const props = defineProps<{ request: EmaPlaque }>()
const emit = defineEmits<{ close: [] }>()

const ema = useEmaStore()

/** Discord's default upload limit, which the server holds too. */
const MAX_BYTES = 10 * 1024 * 1024
/** The image types Discord shows inline, which are all the server accepts. */
const KINDS: KitFileKind[] = [
  { type: 'image/png', name: 'PNG' },
  { type: 'image/jpeg', name: 'JPEG' },
  { type: 'image/gif', name: 'GIF' },
  { type: 'image/webp', name: 'WebP' },
]

const who = computed(() => participantLabel(props.request.characterName, props.request.world))
const files = ref<File[]>([])
const preview = ref('')
const problem = ref('')

watch(files, ([picked]) => {
  preview.value = ''
  problem.value = ''
  if (!picked) {
    return
  }
  const reader = new FileReader()
  // A data: URL, not a blob: one - the site's Content-Security-Policy allows the
  // former for images and not the latter.
  reader.onload = () => {
    if (typeof reader.result === 'string' && files.value[0] === picked) {
      preview.value = reader.result
    }
  }
  reader.readAsDataURL(picked)
})

async function post(): Promise<void> {
  const [picked] = files.value
  if (!picked) {
    problem.value = 'Pick the finished plaque.'
    return
  }
  if (await ema.postRequest(props.request, picked)) {
    emit('close')
  }
}
</script>

<template>
  <KitDialog
    open
    :title="`Post ${who}'s Plaque`"
    :description="`Goes to ${request.windowLabel}'s Discord channel under their name and the artist's, and completes the request. The site keeps no copy.`"
    submit-label="Post to Discord"
    :busy="ema.postingRequest"
    @submit="post"
    @update:open="!$event && emit('close')"
  >
    <template #submit-icon><font-awesome-icon :icon="['fab', 'discord']" /></template>
    <div class="form-stack">
      <div>
        <p class="text-sm text-muted m-0">They asked for</p>
        <p class="ema-request-text m-0">{{ request.description }}</p>
      </div>
      <KitFormField v-slot="field" label="Finished Plaque" :error="problem" group>
        <KitFileField
          v-bind="field"
          v-model="files"
          :accept="KINDS"
          :max-size="MAX_BYTES"
          choose-label="Choose an image"
        />
      </KitFormField>
      <img v-if="preview" :src="preview" class="ema-review-image" alt="The finished plaque" />
    </div>
  </KitDialog>
</template>
