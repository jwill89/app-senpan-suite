<script setup lang="ts">
/**
 * Where a thing stands, or what marks it out, in a table's row, a list's or an item's header:
 * its icon and its words in the status's color, with no box round them, which would read as
 * something to press (docs/admin-ui.md). The words say it all; the color only adds to them.
 */
import type { IconPrefix } from '@fortawesome/fontawesome-svg-core'
import type { KitBadgeTone } from '@jwill89/shared-components-vue'

withDefaults(defineProps<{ tone?: KitBadgeTone; icon?: [IconPrefix, string] }>(), {
  tone: 'neutral',
  icon: undefined,
})
</script>

<template>
  <span class="status-text" :class="`status-text--${tone}`">
    <font-awesome-icon v-if="icon" :icon="icon" class="status-text__icon" />
    <span><slot /></span>
  </span>
</template>
