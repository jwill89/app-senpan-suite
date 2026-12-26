<script setup lang="ts">
/**
 * A gpose booth's "your turn" details, as a notice at the top of the page: what the
 * booth wants the visitor to do now that it is their turn. Which booths are due is
 * useGposeAlerts' `turns`, from the moment the visitor's alert first goes off until
 * staff mark the sign-up done, canceled or a no-show.
 */
import { KitAlert } from '@jwill89/shared-components-vue'
import MarkdownText from '@/components/common/MarkdownText.vue'
import type { GposeTurnDue } from '@/composables/useGposeAlerts'

defineProps<{ turns: readonly GposeTurnDue[] }>()
</script>

<template>
  <div v-if="turns.length" class="stack">
    <KitAlert
      v-for="t in turns"
      :key="t.boothTitle"
      tone="success"
      live
      :title="`It's your turn at ${t.boothTitle}!`"
    >
      <template #icon><font-awesome-icon :icon="['fad', 'camera-retro']" /></template>
      <MarkdownText class="game-details" :source="t.details" />
    </KitAlert>
  </div>
</template>
