<script setup lang="ts">
/**
 * A gpose booth's "your turn" details, as a notice at the top of the page: what the
 * booth wants the visitor to do now that it is their turn. Which booths are due is
 * useGposeAlerts' `turns`, from the moment the visitor's alert first goes off until
 * staff mark the sign-up done, canceled or a no-show.
 */
import MarkdownText from '@/components/common/MarkdownText.vue'
import type { GposeTurnDue } from '@/composables/useGposeAlerts'

defineProps<{ turns: readonly GposeTurnDue[] }>()
</script>

<template>
  <div v-if="turns.length" class="stack">
    <section v-for="t in turns" :key="t.boothTitle" class="callout ta-left mb-0">
      <h3 class="section-heading m-0">
        <font-awesome-icon :icon="['fad', 'camera-retro']" /> It's your turn at {{ t.boothTitle }}!
      </h3>
      <MarkdownText class="game-details" :source="t.details" />
    </section>
  </div>
</template>
