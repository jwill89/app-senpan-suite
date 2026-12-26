<script setup lang="ts">
/**
 * A page's title bar, the same on every page: the title in the middle as the page's one
 * `h1`, the way back at its start, and whatever the page adds at its end. The kit's page
 * header in its centered layout, on the panel's surface across the whole page.
 */
import type { IconPrefix } from '@fortawesome/fontawesome-svg-core'
import { KitButton, KitPageHeader } from '@jwill89/shared-components-vue'

defineProps<{
  title: string
  /** An icon before the title, as `[prefix, name]`. */
  icon?: [IconPrefix, string]
  /** What stands under the title: whose board it is. */
  description?: string
  /** Where the Back button goes, in words: "Home". Left out, the page has no way back. */
  back?: string
}>()
defineEmits<{ back: [] }>()
defineSlots<{ start?: () => unknown; actions?: () => unknown }>()
</script>

<template>
  <KitPageHeader class="page-bar" layout="bar" :title="title" :description="description">
    <template v-if="icon" #icon><font-awesome-icon :icon="icon" /></template>
    <template v-if="back || $slots.start" #start>
      <slot name="start" />
      <KitButton v-if="back" size="small" @click="$emit('back')">
        <template #icon><font-awesome-icon :icon="['fas', 'arrow-left']" /></template>
        {{ back }}
      </KitButton>
    </template>
    <template v-if="$slots.actions" #actions><slot name="actions" /></template>
  </KitPageHeader>
</template>
