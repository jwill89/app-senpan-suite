<script setup lang="ts">
/**
 * A row's two arrow buttons, one over the other, while they are switched on
 * (`OrderArrowsSwitch`): what `KitReorderList` draws, for the form builder's lists, whose
 * questions move between sections.
 */
import { KitIconButton } from '@jwill89/shared-components-vue'
import { useOrderArrows } from '@/composables/useOrderArrows'

defineProps<{
  /** What the row is, for the buttons' names: "question 2". */
  name: string
  /** Whether it can go up, and down. */
  up: boolean
  down: boolean
}>()

const emit = defineEmits<{ move: [by: -1 | 1] }>()

const arrows = useOrderArrows()
</script>

<template>
  <span v-if="arrows" class="order-arrows">
    <KitIconButton
      variant="secondary"
      size="small"
      :disabled="!up"
      :label="`Move ${name} up`"
      @click="emit('move', -1)"
    >
      <font-awesome-icon :icon="['fas', 'arrow-up']" />
    </KitIconButton>
    <KitIconButton
      variant="secondary"
      size="small"
      :disabled="!down"
      :label="`Move ${name} down`"
      @click="emit('move', 1)"
    >
      <font-awesome-icon :icon="['fas', 'arrow-down']" />
    </KitIconButton>
  </span>
</template>
