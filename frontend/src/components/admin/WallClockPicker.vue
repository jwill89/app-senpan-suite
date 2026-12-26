<script setup lang="ts">
/**
 * The kit's date field for a time that belongs to a zone's clock rather than to a moment: an
 * announcement's 7 PM in Tokyo stays 7 PM when its zone is changed. The model is the time as
 * typed ("2027-03-20T19:00"). It takes what a `group` KitFormField hands a date field.
 */
import { computed } from 'vue'
import { KitDatePicker } from '@jwill89/shared-components-vue'
import { utcToWallClock, wallClockToUtc } from '@/lib/wallClock'

const props = defineProps<{ timeZone: string }>()
const model = defineModel<string>({ required: true })

const moment = computed({
  get: () => wallClockToUtc(model.value, props.timeZone),
  set: (value: string) => {
    model.value = utcToWallClock(value, props.timeZone)
  },
})
</script>

<template>
  <KitDatePicker v-model="moment" time :time-zone="timeZone" />
</template>
