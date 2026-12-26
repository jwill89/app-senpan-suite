<script setup lang="ts">
/**
 * Header for a manager sub-page (new / edit / manage-categories screen): the
 * title on the left and a "Back" button on the right. Emits `back` when Back is
 * clicked - the parent sets its `screen` ref back to the list. Title via the
 * `title` prop (+ optional `icon`) or the default slot for markup; the `status` slot
 * stands after it (an item's `RecordStatus`).
 */
import type { IconPrefix } from '@fortawesome/fontawesome-svg-core'
import { KitButton } from '@jwill89/shared-components-vue'

defineProps<{
  title?: string
  /** FontAwesome icon for the heading as `[prefix, name]`, e.g. `['fad', 'plus']`. */
  icon?: [IconPrefix, string]
}>()
defineEmits<{ back: [] }>()
</script>

<template>
  <div class="sub-page-header">
    <h2 v-if="title || $slots.default">
      <slot><font-awesome-icon v-if="icon" :icon="icon" />{{ title }}</slot>
    </h2>
    <slot name="status" />
    <KitButton size="small" class="sub-page-header__back" @click="$emit('back')">
      <template #icon><font-awesome-icon :icon="['fas', 'arrow-left']" /></template>
      Back
    </KitButton>
  </div>
</template>
