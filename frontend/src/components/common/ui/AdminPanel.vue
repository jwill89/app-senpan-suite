<script setup lang="ts">
/**
 * The panel every admin tab stands in: the kit's page panel, with the title's icon drawn
 * from the app's own set. Leave the title out when what it holds brings its own heading
 * (a `SubPageHeader`, a `ManagerView`).
 */
import type { IconPrefix } from '@fortawesome/fontawesome-svg-core'
import { KitPagePanel } from '@jwill89/shared-components-vue'

defineProps<{
  title?: string
  /** An icon before the title, as `[prefix, name]`, e.g. `['fad', 'gear']`
   * (name is `string` since the Pro kit's icon names aren't in FA's `IconName`). */
  icon?: [IconPrefix, string]
}>()
defineSlots<{
  default?: () => unknown
  /** Beside the title: whether what it holds is live. */
  status?: () => unknown
  /** At the header's end. */
  actions?: () => unknown
}>()
</script>

<template>
  <KitPagePanel class="admin-panel" :title="title">
    <template v-if="icon" #icon><font-awesome-icon :icon="icon" /></template>
    <template v-if="$slots.status" #help><slot name="status" /></template>
    <template v-if="$slots.actions" #actions><slot name="actions" /></template>
    <slot />
  </KitPagePanel>
</template>
