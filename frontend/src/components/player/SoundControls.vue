<script setup lang="ts">
/**
 * The player's sound: which kind (Off, Basic or Game) and how loud. Basic is the
 * synthesized beeps; Game the bundled sound effects. Picking one counts as the gesture
 * browsers ask for before a page may make a sound, so it primes the audio and plays that
 * kind's "number called" to show it is heard. The volume waits while sound is off.
 */
import { useId } from 'vue'
import { KitSegmentedControl, KitSlider } from '@jwill89/shared-components-vue'
import { usePlayerStore, type SoundMode } from '@/stores/player'
import { primeAudio, playEvent } from '@/lib/sound'

const player = usePlayerStore()
const id = useId()

const MODES: { value: SoundMode; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'basic', label: 'Basic' },
  { value: 'game', label: 'Game' },
]
const ICONS: Record<SoundMode, string> = {
  off: 'volume-xmark',
  basic: 'volume-low',
  game: 'volume-high',
}

function selectMode(mode: SoundMode): void {
  player.setSoundMode(mode)
  if (mode !== 'off') {
    primeAudio()
    playEvent('draw', mode) // confirm the chosen mode is audible
  }
}
</script>

<template>
  <div class="setting-row">
    <span :id="`${id}-mode`" class="setting-row-label">Sound</span>
    <KitSegmentedControl
      :model-value="player.soundMode"
      :labelled-by="`${id}-mode`"
      :options="MODES"
      @update:model-value="selectMode"
    >
      <template #icon="{ option }">
        <font-awesome-icon :icon="['fas', ICONS[option.value]]" />
      </template>
    </KitSegmentedControl>
  </div>
  <div class="setting-row">
    <span :id="`${id}-volume`" class="setting-row-label">Volume</span>
    <KitSlider
      :model-value="player.soundVolume"
      :labelled-by="`${id}-volume`"
      :disabled="!player.soundOn"
      :min="0"
      :max="1"
      :step="0.05"
      :value-text="(share) => `${Math.round(share * 100)}%`"
      show-value
      @update:model-value="player.setSoundVolume($event)"
    />
  </div>
</template>
