<script setup lang="ts">
/**
 * The question before a game ends: which of its winning cards count. Unticked ones don't.
 */
import { computed } from 'vue'
import { KitButton, KitCheckboxGroup, KitDialog } from '@jwill89/shared-components-vue'
import { useGameStore } from '@/stores/game'
import { useCardsStore } from '@/stores/cards'

const game = useGameStore()
const cards = useCardsStore()

/** Each winning card, with its player's name where it has one. */
const winnerOptions = computed(() =>
  game.winners.map((id) => ({
    value: id,
    label: id,
    hint: cards.cards.find((c) => c.id === id)?.playerName || undefined,
  })),
)
</script>

<template>
  <KitDialog
    v-model:open="game.showEndGameModal"
    title="End Game: Valid Winners"
    description="Untick any card that should not count as a valid winner."
  >
    <KitCheckboxGroup
      v-if="game.winners.length"
      v-model="game.endGameSelectedWinners"
      aria-label="Valid winners"
      :options="winnerOptions"
    />
    <template #footer>
      <div class="push-right flex-toolbar flex-toolbar--tight">
        <KitButton variant="plain" @click="game.endGameSelectedWinners = [...game.winners]"
          >Tick All</KitButton
        >
        <KitButton variant="plain" @click="game.endGameSelectedWinners = []">Untick All</KitButton>
      </div>
      <KitButton @click="game.showEndGameModal = false">Cancel</KitButton>
      <KitButton variant="warning" @click="game.confirmEndGame(game.endGameSelectedWinners)"
        >End Game</KitButton
      >
    </template>
  </KitDialog>
</template>
