<script setup lang="ts">
/**
 * The optional second stamp: a plain colored circle that marks the board's cells outside
 * the win pattern, while the main stamp marks the pattern's own. A switch and its color,
 * laid out as the Stamp and Color row above; both stamps share the one opacity slider.
 */
import { useId } from 'vue'
import { KitSwitch } from '@jwill89/shared-components-vue'
import { usePlayerStore } from '@/stores/player'
import StampColorField from './StampColorField.vue'

const player = usePlayerStore()
const id = useId()
</script>

<template>
  <div class="setting-row" role="group" aria-label="Second stamp">
    <span :id="id" class="setting-row-label">2nd stamp</span>
    <div class="setting-row-controls">
      <KitSwitch
        :model-value="player.secondaryStampEnabled"
        :labelled-by="id"
        title="Mark cells outside the win pattern with a second color"
        @update:model-value="player.setSecondaryStampEnabled($event)"
      />
      <StampColorField
        :color="player.currentSecondaryStampBg"
        label="Second stamp's color"
        :disabled="!player.secondaryStampEnabled"
        @pick="player.setSecondaryStampColor($event)"
      />
    </div>
  </div>
</template>
