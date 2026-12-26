<script setup lang="ts">
/**
 * A stamp's color in the board's settings: the kit's color field with an opacity slider
 * and the game's quick colors, the default among them, so it has no clear button of its own.
 *
 * The color's own opacity tints only the stamp's fill, where the opacity slider below it
 * fades the whole mark, its emoji or picture included.
 */
import { computed } from 'vue'
import { KitColorField } from '@jwill89/shared-components-vue'
import { STAMP_COLORS } from '@/lib/constants'
import { toHexColor } from '@/lib/color'

const props = defineProps<{
  /** The color as it is drawn, in any form CSS takes. */
  color: string
  /** What it colors, for the field's name: "Stamp color". */
  label: string
  disabled?: boolean
}>()
/** The color picked. */
const emit = defineEmits<{ pick: [color: string] }>()

const hex = computed(() => toHexColor(props.color))
const PRESETS = STAMP_COLORS.map((c) => ({ value: toHexColor(c.value), name: c.name }))
</script>

<template>
  <KitColorField
    class="stamp-color"
    :model-value="hex"
    alpha
    :disabled="disabled"
    :presets="PRESETS"
    presets-label="Quick colors"
    :aria-label="label"
    :title="label"
    @update:model-value="emit('pick', $event)"
  />
</template>
