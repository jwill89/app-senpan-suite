<script setup lang="ts">
/**
 * Shared emoji-picker modal - the `vue3-emoji-picker` inside a centered
 * KitDialog, lazy-loaded (picker + its CSS in one on-demand chunk) and
 * re-skinned to the app theme. Render it with `v-if` when open; it emits the
 * chosen emoji character via `select` and a `close` request.
 *
 * Used by the player stamp shape picker and the announcement Discord-button
 * emoji field, so the lazy import + modal + skin live in one place.
 */
import { defineAsyncComponent } from 'vue'
import type { EmojiExt } from 'vue3-emoji-picker'
import { KitButton, KitDialog } from '@jwill89/shared-components-vue'

defineProps<{
  /** Show a "No emoji" button that selects an empty string (clears the value). */
  allowClear?: boolean
}>()

const emit = defineEmits<{ select: [emoji: string]; close: [] }>()

/** Lazy-load the emoji picker + its stylesheet together into one on-demand chunk. */
const EmojiPicker = defineAsyncComponent(async () => {
  await import('vue3-emoji-picker/css')
  return (await import('vue3-emoji-picker')).default
})

/** The picker's `select` payload; `native` is the chosen emoji character. */
function onSelect(e: EmojiExt): void {
  emit('select', e.native)
}
</script>

<template>
  <KitDialog open title="Pick an Emoji" @update:open="emit('close')">
    <div class="emoji-picker-modal__wrap">
      <EmojiPicker set="native" theme="dark" recent="recent" @select="onSelect" />
    </div>
    <template v-if="allowClear" #footer>
      <KitButton @click="emit('select', '')">No emoji</KitButton>
    </template>
  </KitDialog>
</template>

<style scoped>
.emoji-picker-modal__wrap {
  display: flex;
  justify-content: center;
}

/* The picker ships its own dark theme, but the app's global `input` rule would
   otherwise override the search field - re-skin it to the app surface so it
   stays legible and on-theme. */
.emoji-picker-modal__wrap :deep(input) {
  background: var(--panel-bg);
  color: var(--text);
  border-color: var(--panel-raised-bg);
}
</style>
