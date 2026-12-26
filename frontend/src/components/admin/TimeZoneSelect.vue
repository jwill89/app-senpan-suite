<script setup lang="ts">
/**
 * An IANA time zone, found by typing part of it ("new york"), inside a KitFormField. A zone
 * saved under a name this browser doesn't list stays on offer, so opening a form never loses it.
 */
import { computed } from 'vue'
import { KitCombobox } from '@jwill89/shared-components-vue'
import { supportedTimezones } from '@/lib/constants'
import { zoneLabel } from '@/lib/wallClock'

const model = defineModel<string>({ required: true })

const listed = supportedTimezones()
const zones = computed(() => {
  const names = !model.value || listed.includes(model.value) ? listed : [model.value, ...listed]
  return names.map((name) => ({ value: name, label: zoneLabel(name) }))
})
</script>

<template>
  <KitCombobox v-model="model" :options="zones" placeholder="Type a city" />
</template>
