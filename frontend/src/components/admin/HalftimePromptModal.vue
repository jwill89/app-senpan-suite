<script setup lang="ts">
/**
 * Halftime prompt modal (admin) - appears at the game's half-way point (the
 * 35-of-75 mark scaled to this game's callable pool), asking whether to alert
 * players about a half-time minigame.
 */
import { KitAlert, KitButton, KitDialog } from '@jwill89/shared-components-vue'
import { useGameStore } from '@/stores/game'

const game = useGameStore()
</script>

<template>
  <KitDialog
    v-if="game.showHalftimePrompt"
    open
    width="narrow"
    title="Half-Time!"
    :description="`You've drawn ${game.halftimeThreshold} numbers! Would you like to alert users about a half-time minigame?`"
    @update:open="game.dismissHalftime()"
  >
    <KitAlert v-if="game.halftimeAutoPaused">
      Auto-draw has been paused. Choose <strong>No</strong> to resume it, or <strong>Yes</strong> to
      run a mini-game (auto stays off until you switch it back on).
    </KitAlert>
    <template #footer>
      <KitButton @click="game.dismissHalftime()">No</KitButton>
      <KitButton variant="primary" @click="game.confirmHalftime()">Yes</KitButton>
    </template>
  </KitDialog>
</template>
