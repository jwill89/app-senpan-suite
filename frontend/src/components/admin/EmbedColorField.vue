<script setup lang="ts">
/** The color of the stripe down the side of an item's Discord post. */
import { KitColorField, KitFormField } from '@jwill89/shared-components-vue'

const SENPAN_RED = '#ff3131'

const model = defineModel<string>({ required: true })
</script>

<template>
  <KitFormField v-slot="field" label="Embed Color" hint="The stripe down the side of the post.">
    <KitColorField
      v-bind="field"
      :model-value="model"
      class="embed-color"
      :class="{ 'is-default': model === SENPAN_RED }"
      :presets="[{ value: SENPAN_RED, name: 'Senpan red' }]"
      clear-label="Use Senpan's red"
      @update:model-value="model = $event || SENPAN_RED"
    />
  </KitFormField>
</template>
