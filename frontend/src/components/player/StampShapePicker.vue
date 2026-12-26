<script setup lang="ts">
/**
 * Stamp shape picker - lets the player choose the stamp icon:
 *  - "None": no emoji, just the colored circle.
 *  - Any emoji: opens an emoji picker modal.
 *  - A custom uploaded image.
 *
 * The emoji picker (and its CSS) is lazy-loaded so it only lands when a player
 * actually opens it - the initial player payload stays small.
 */
import { ref, useTemplateRef } from 'vue'
import { KitIconButton } from '@jwill89/shared-components-vue'
import EmojiPickerModal from '@/components/common/EmojiPickerModal.vue'
import { usePlayerStore } from '@/stores/player'

const player = usePlayerStore()

const pickerOpen = ref(false)
const fileInput = useTemplateRef<HTMLInputElement>('fileInput')

function onSelectEmoji(emoji: string): void {
  player.setStampEmoji(emoji)
  pickerOpen.value = false
}
</script>

<template>
  <div class="stamp-picker" role="group" aria-label="Stamp shape">
    <!-- None: the color's circle alone. -->
    <KitIconButton
      variant="plain"
      label="No emoji, the color only"
      :pressed="player.stampShape === 'blank'"
      @click="player.setStampShape('blank')"
    >
      <font-awesome-icon :icon="['fas', 'ban']" />
    </KitIconButton>

    <!-- The emoji chosen, which opens the picker. -->
    <KitIconButton
      variant="plain"
      label="Pick a stamp emoji"
      :pressed="player.stampShape === 'emoji'"
      @click="pickerOpen = true"
    >
      <span v-if="player.stampShape === 'emoji' && player.stampEmoji" class="stamp-emoji">{{
        player.stampEmoji
      }}</span>
      <font-awesome-icon v-else :icon="['fad', 'face-smile']" />
    </KitIconButton>

    <KitIconButton
      v-if="player.customStampImage"
      variant="plain"
      label="Your own picture"
      :pressed="player.stampShape === 'custom'"
      @click="player.setStampShape('custom')"
    >
      <img :src="player.customStampImage" class="stamp-custom-preview" alt="" />
    </KitIconButton>

    <KitIconButton variant="plain" label="Upload a stamp picture" @click="fileInput?.click()">
      <font-awesome-icon :icon="['fad', 'folder-open']" />
    </KitIconButton>
    <input
      ref="fileInput"
      type="file"
      accept="image/*"
      hidden
      aria-label="Custom stamp image"
      @change="player.uploadCustomStamp($event)"
    />

    <!-- Emoji picker modal -->
    <EmojiPickerModal v-if="pickerOpen" @select="onSelectEmoji" @close="pickerOpen = false" />
  </div>
</template>
