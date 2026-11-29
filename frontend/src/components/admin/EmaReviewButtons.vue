<script setup lang="ts">
/**
 * A site plaque's two review decisions, Approve and Reject, as the review queue's
 * tiles and its full-size view both offer them. Both wait while the plaque is
 * being posted, from this console or another.
 */
import LoadingSpinner from '@/components/common/LoadingSpinner.vue'
import type { EmaPlaque } from '@/api/client'
import { useEmaStore } from '@/stores/ema'

defineProps<{ plaque: EmaPlaque }>()

const ema = useEmaStore()
</script>

<template>
  <div class="form-actions">
    <button
      type="button"
      class="btn-confirm btn-sm"
      :disabled="ema.reviewing.has(plaque.id) || plaque.status === 'posting'"
      @click="ema.review(plaque, 'approve')"
    >
      <LoadingSpinner v-if="ema.reviewing.has(plaque.id)" label="Posting..." />
      <template v-else><font-awesome-icon :icon="['fas', 'check']" /> Approve</template>
    </button>
    <button
      type="button"
      class="btn-danger btn-sm"
      :disabled="ema.reviewing.has(plaque.id) || plaque.status === 'posting'"
      @click="ema.review(plaque, 'reject')"
    >
      <font-awesome-icon :icon="['fas', 'circle-xmark']" /> Reject
    </button>
  </div>
</template>
