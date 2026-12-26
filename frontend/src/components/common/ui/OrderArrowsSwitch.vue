<script setup lang="ts">
/**
 * The switch that shows the arrow buttons of every list put in order by hand, for a page whose
 * lists don't draw their own (the kit's `KitReorderList` draws one over a single list): the
 * patterns, a list for each category, and the form builder. The choice is the same one
 * everywhere (`useOrderArrows`).
 */
import { useId } from 'vue'
import { KitSwitch } from '@jwill89/shared-components-vue'
import { useOrderArrows } from '@/composables/useOrderArrows'

const id = useId()
const arrows = useOrderArrows()
</script>

<template>
  <span class="order-arrows-switch">
    <label :for="id">Arrow buttons</label>
    <KitSwitch :id="id" v-model="arrows" />
  </span>
</template>
