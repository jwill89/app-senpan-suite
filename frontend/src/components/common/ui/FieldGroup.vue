<script setup lang="ts">
/**
 * A field whose control is several controls of Senpan's own (the Markdown editor, the image
 * picker): the kit's caption, hint and error, around a group a screen reader hears by all
 * three. A group in error takes the focus itself when the form goes to its first problem.
 */
import { KitFormField } from '@jwill89/shared-components-vue'

defineProps<{ label: string; hint?: string; error?: string; required?: boolean }>()
</script>

<template>
  <KitFormField
    v-slot="field"
    :label="label"
    :hint="hint"
    :error="error"
    :required="required"
    group
  >
    <div
      role="group"
      :aria-labelledby="field.labelledBy"
      :aria-describedby="field.describedBy"
      :tabindex="error ? -1 : undefined"
      :data-missing="error ? '' : undefined"
    >
      <slot />
    </div>
  </KitFormField>
</template>
