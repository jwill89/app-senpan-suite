<script setup lang="ts">
/** A list's search box, its label over it as a kit table's own search has, so every page's reads alike. */
import { KitFormField, KitTextField } from '@jwill89/shared-components-vue'

defineProps<{ label: string }>()
const search = defineModel<string>({ required: true })
</script>

<template>
  <KitFormField v-slot="field" :label="label" class="search-input">
    <KitTextField v-bind="field" v-model="search" type="search" autocomplete="off" />
  </KitFormField>
</template>
