<script setup lang="ts">
/**
 * Named stretches of time, a row each: the days a festival runs, or the hours a stall's
 * occupant is there.
 */
import { useId } from 'vue'
import {
  KitButton,
  KitDatePicker,
  KitFormField,
  KitIconButton,
  KitTextField,
} from '@jwill89/shared-components-vue'
import { endsTooSoon, startMissing } from '@/lib/eventTimes'
import { blankEventTime } from '@/stores/festivalMaps'
import type { EventTimeForm } from '@/types/api'

defineProps<{
  /** What a row is, for one without a label: "Date". */
  noun: string
  /** The Add button's words: "Add Date". */
  addLabel: string
  startLabel?: string
  endLabel?: string
  /** What is wrong with the rows, once Save has said so. */
  problem?: string
}>()
const times = defineModel<EventTimeForm[]>({ required: true })

const problemId = useId()

function remove(time: EventTimeForm): void {
  times.value = times.value.filter((other) => other !== time)
}
</script>

<template>
  <div v-if="times.length" class="record-rows">
    <div
      v-for="(t, i) in times"
      :key="t._uid"
      class="record-row record-row--dates"
      role="group"
      :aria-label="t.label.trim() || `${noun} ${i + 1}`"
    >
      <KitFormField v-slot="field" label="Label">
        <KitTextField
          v-bind="field"
          v-model="t.label"
          :placeholder="`Day ${i + 1}`"
          autocomplete="off"
        />
      </KitFormField>
      <KitFormField v-slot="field" :label="startLabel ?? 'Starts'" group>
        <KitDatePicker
          v-bind="field"
          v-model="t.start"
          time
          :invalid="!!problem && (startMissing(t) || endsTooSoon(t))"
          :described-by="problem ? problemId : undefined"
        />
      </KitFormField>
      <KitFormField v-slot="field" :label="endLabel ?? 'Ends'" group>
        <KitDatePicker
          v-bind="field"
          v-model="t.end"
          time
          :invalid="!!problem && endsTooSoon(t)"
          :described-by="problem ? problemId : undefined"
        />
      </KitFormField>
      <KitIconButton
        variant="danger"
        size="small"
        :label="`Remove ${t.label.trim() || `${noun} ${i + 1}`}`"
        @click="remove(t)"
      >
        <font-awesome-icon :icon="['fas', 'trash']" />
      </KitIconButton>
    </div>
  </div>
  <p v-if="problem" :id="problemId" class="record-rows-problem">{{ problem }}</p>
  <div>
    <KitButton variant="success" size="small" @click="times = [...times, blankEventTime()]">
      <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template>
      {{ addLabel }}
    </KitButton>
  </div>
</template>
