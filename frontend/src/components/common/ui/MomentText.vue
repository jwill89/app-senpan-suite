<script setup lang="ts">
/**
 * A moment, or an item's dates, as `momentLabel`, `windowLabel` or `formatGposeTime` writes
 * them, broken only between a day and its time or between the two ends: a narrow column never cuts "4:32 AM"
 * in half.
 */
import { computed } from 'vue'

const props = defineProps<{ text: string }>()

const pieces = computed(() =>
  props.text.split(/(?<= -) /).flatMap((moment) => moment.split(/(?<=,) (?=\d{1,2}:)/)),
)
</script>

<template>
  <template v-for="(piece, i) in pieces" :key="i"
    >{{ i ? ' ' : '' }}<span class="moment-text__piece">{{ piece }}</span></template
  >
</template>
