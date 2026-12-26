<script setup lang="ts">
/**
 * One action on an item: a button with its icon and its word. Given the item's name in
 * `record`, it is drawn for a list's row: the icon alone, with "Edit Tea Set Raffle" to a
 * screen reader and on hover, and the word back beside the icon once the list draws as
 * cards, where nothing hovers.
 */
import type { IconPrefix } from '@fortawesome/fontawesome-svg-core'
import { KitButton, type KitButtonVariant } from '@jwill89/shared-components-vue'

withDefaults(
  defineProps<{
    label: string
    icon: [IconPrefix, string]
    /** The item's name, in a list's row. */
    record?: string
    /** By consequence: `success` edits, `warning` closes, `danger` deletes. */
    variant?: KitButtonVariant
  }>(),
  { record: undefined, variant: 'secondary' },
)
</script>

<template>
  <KitButton
    :variant="variant"
    size="small"
    :class="{ 'record-action--row': record }"
    :title="record ? `${label} ${record}` : undefined"
  >
    <template #icon><font-awesome-icon :icon="icon" /></template>
    <span class="record-action__words">
      {{ label }} <span v-if="record" class="sr-only">{{ record }}</span>
    </span>
  </KitButton>
</template>
