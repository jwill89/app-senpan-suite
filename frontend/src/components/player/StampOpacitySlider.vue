<script setup lang="ts">
/** How see-through the player's stamps are, the emoji or picture on them included. */
import { useId } from 'vue'
import { KitSlider } from '@jwill89/shared-components-vue'
import { usePlayerStore } from '@/stores/player'

const player = usePlayerStore()
const id = useId()
</script>

<template>
  <div class="setting-row">
    <span :id="id" class="setting-row-label">Stamp opacity</span>
    <KitSlider
      :model-value="player.stampOpacity"
      :labelled-by="id"
      :min="0"
      :max="1"
      :step="0.05"
      :value-text="(share) => `${Math.round(share * 100)}%`"
      show-value
      @update:model-value="player.setStampOpacity($event)"
    />
  </div>
</template>
