<script setup lang="ts">
/**
 * An on or off choice in a form, given the presence of a field: a box with the option's
 * name, a line on what it does, and a switch that says On or Off (docs/admin-ui.md,
 * Options are never hidden). The words are the switch's label, so pressing them flips it.
 */
import { useId } from 'vue'
import { KitSwitch } from '@jwill89/shared-components-vue'

defineProps<{
  label: string
  /** What turning it on does, in a line. */
  hint?: string
  disabled?: boolean
}>()

const model = defineModel<boolean>({ required: true })
const id = useId()
</script>

<template>
  <div class="option-row" :class="{ 'is-on': model }">
    <label :for="id" class="option-row__words">
      <span :id="`${id}-label`" class="option-row__label">{{ label }}</span>
      <span v-if="hint" :id="`${id}-hint`" class="option-row__hint">{{ hint }}</span>
    </label>
    <KitSwitch
      :id="id"
      v-model="model"
      :labelled-by="`${id}-label`"
      :described-by="hint ? `${id}-hint` : undefined"
      :disabled="disabled"
    />
  </div>
</template>
