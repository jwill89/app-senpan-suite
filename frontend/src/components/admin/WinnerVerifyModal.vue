<script setup lang="ts">
/**
 * Winner verification modal (admin) - shows a winning card's board with the
 * cells that complete the win pattern highlighted. Driven by game.winnerPreview.
 */
import { KitDialog } from '@jwill89/shared-components-vue'
import BingoBoard from '@/components/common/BingoBoard.vue'
import { useGameStore } from '@/stores/game'

const game = useGameStore()
</script>

<template>
  <KitDialog
    v-if="game.winnerPreview"
    open
    :title="`Card ${game.winnerPreview.card.id}`"
    description="Highlighted cells complete the winning pattern."
    @update:open="game.winnerPreview = null"
  >
    <div class="flex-center">
      <BingoBoard
        :board="game.winnerPreview.card.boardData"
        mode="preview"
        preview
        :is-cell-match="game.isWinnerCellMatch"
      />
    </div>
    <div
      v-if="game.winnerPreview.card.playerName || game.winnerPreview.card.details"
      class="mt-12 text-center"
    >
      <p v-if="game.winnerPreview.card.playerName" class="fw-semibold">
        {{ game.winnerPreview.card.playerName }}
      </p>
      <p v-if="game.winnerPreview.card.details" class="text-muted text-sm">
        {{ game.winnerPreview.card.details }}
      </p>
    </div>
  </KitDialog>
</template>
