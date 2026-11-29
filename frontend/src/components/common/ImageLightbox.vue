<script setup lang="ts">
/**
 * A picture over the page, as large as the window allows, for a close look at
 * what a thumbnail shrinks: the Ema review queue opens a plaque here before staff
 * approve it. Clicking the picture switches between fitting it to the window
 * (enlarged if it is smaller) and its actual pixels, scrolling to the spot that
 * was clicked.
 *
 * The default slot sits under the picture, for a caption and whatever acts on
 * the picture (the review's Approve and Reject). Built on ModalOverlay, so
 * Escape, the backdrop and the focus trap work as in every dialog.
 */
import { nextTick, ref, useTemplateRef } from 'vue'
import { containedShare } from '@/lib/lightbox'
import ModalOverlay from './ModalOverlay.vue'

defineProps<{
  src: string
  alt: string
  /** The dialog's accessible name. */
  label: string
}>()
const emit = defineEmits<{ close: [] }>()

const frame = useTemplateRef<HTMLDivElement>('frame')
const picture = useTemplateRef<HTMLImageElement>('picture')
const actualSize = ref(false)

/**
 * Switches between fitted and actual size. Zooming in with a pointer keeps the
 * clicked spot under it; from the keyboard (no pointer position) the picture
 * opens at its top left.
 */
async function toggleSize(e: MouseEvent): Promise<void> {
  const img = picture.value
  // Read before the switch, while the picture is still drawn fitted.
  const share =
    img && e.detail > 0
      ? containedShare(
          img.getBoundingClientRect(),
          { width: img.naturalWidth, height: img.naturalHeight },
          { x: e.clientX, y: e.clientY },
        )
      : null
  actualSize.value = !actualSize.value
  if (!actualSize.value || !share) {
    return
  }
  await nextTick()
  const box = frame.value
  if (!box || !img) {
    return
  }
  const view = box.getBoundingClientRect()
  box.scrollLeft = share.x * img.offsetWidth - (e.clientX - view.left)
  box.scrollTop = share.y * img.offsetHeight - (e.clientY - view.top)
}
</script>

<template>
  <ModalOverlay class="image-lightbox" :aria-label="label" @close="emit('close')">
    <div
      ref="frame"
      class="image-lightbox__frame"
      :class="{ 'image-lightbox__frame--actual': actualSize }"
    >
      <button
        type="button"
        class="image-lightbox__zoom"
        :aria-label="
          actualSize ? 'Fit the picture to the window' : 'Show the picture at its actual size'
        "
        @click="toggleSize"
      >
        <img ref="picture" :src="src" :alt="alt" class="image-lightbox__image" />
      </button>
    </div>
    <div class="image-lightbox__bar">
      <slot />
      <p class="image-lightbox__hint">
        {{
          actualSize
            ? 'Click the picture to fit it to the window.'
            : 'Click the picture to see it at its actual size.'
        }}
      </p>
      <button type="button" class="btn-neutral btn-sm push-right" @click="emit('close')">
        Close
      </button>
    </div>
  </ModalOverlay>
</template>
