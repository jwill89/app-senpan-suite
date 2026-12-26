<script setup lang="ts">
/**
 * Where an item stands, in words: Open, Scheduled before its dates, Dates passed after
 * them, or Closed, and what a system adds (a map's Published). The admin's lists and item pages all say it this way.
 */
import { computed } from 'vue'
import StatusText from './StatusText.vue'
import { STANDINGS, standingOf, type AdminRecord } from '@/lib/records'

const props = defineProps<{
  record: Pick<AdminRecord, 'status' | 'availableFrom' | 'availableTo' | 'refusal'>
}>()

const standing = computed(() => STANDINGS[standingOf(props.record)])
</script>

<template>
  <StatusText :tone="standing.tone" :icon="standing.icon">
    {{ standing.label }}
  </StatusText>
</template>
