<script setup lang="ts">
/**
 * A site plaque's two review decisions, Approve and Reject, as the review queue's
 * tiles and its full-size view both offer them. Both wait while the plaque is
 * being posted, from this console or another.
 */
import { computed } from 'vue'
import { KitButton } from '@jwill89/shared-components-vue'
import type { EmaPlaque } from '@/api/client'
import { useEmaStore } from '@/stores/ema'

const props = defineProps<{ plaque: EmaPlaque }>()

const ema = useEmaStore()
const posting = computed(
  () => ema.reviewing.has(props.plaque.id) || props.plaque.status === 'posting',
)
</script>

<template>
  <div class="record-buttons record-buttons--start">
    <KitButton
      size="small"
      variant="success"
      :disabled="posting"
      @click="ema.review(plaque, 'approve')"
    >
      <template #icon><font-awesome-icon :icon="['fas', 'circle-check']" /></template>
      {{ posting ? 'Posting...' : 'Approve' }}
    </KitButton>
    <KitButton
      size="small"
      variant="danger"
      :disabled="posting"
      @click="ema.review(plaque, 'reject')"
    >
      <template #icon><font-awesome-icon :icon="['fas', 'circle-xmark']" /></template>
      Reject
    </KitButton>
  </div>
</template>
