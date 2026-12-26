<script setup lang="ts">
/**
 * One of the Ema designer's sliders: its name, the kit's slider and the value it stands at.
 *
 * `update:modelValue` fires on every step for a live preview; `change` fires once
 * the slider is let go, which is when the designer records an undo step - one per
 * drag, not one per pixel.
 */
import { useId } from 'vue'
import { KitSlider } from '@jwill89/shared-components-vue'

const props = withDefaults(
  defineProps<{
    label: string
    min: number
    max: number
    step?: number
    /** Appended to the shown value ("px"). */
    unit?: string
    /** Show a 0-1 value as a percentage. */
    percent?: boolean
  }>(),
  { step: 1, unit: '', percent: false },
)
const emit = defineEmits<{ change: [] }>()
const value = defineModel<number>({ required: true })
const id = useId()

const shown = (n: number): string =>
  props.percent ? `${Math.round(n * 100)}%` : `${n}${props.unit}`
</script>

<template>
  <div class="setting-row">
    <span :id="id" class="setting-row-label">{{ label }}</span>
    <KitSlider
      v-model="value"
      :labelled-by="id"
      :min="min"
      :max="max"
      :step="step"
      :value-text="shown"
      show-value
      @commit="emit('change')"
    />
  </div>
</template>
