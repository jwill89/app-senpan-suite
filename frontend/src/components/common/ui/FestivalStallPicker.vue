<script setup lang="ts">
/**
 * The Festival Map and Stall pickers an admin form files its event with: the
 * festival it belongs to, then - once one is picked - the stall on that festival's
 * plan whose panel links to it. The raffle, gpose booth, gil lottery and ema board
 * forms all render it, so filing an event under a festival works the same on each.
 * An ema board belongs to a festival by definition, so its form marks the festival
 * required, which takes away the "not part of a festival" choice.
 *
 * Presentational: the form's store loads the festivals and the picked one's stalls,
 * and clears the stall when the festival changes (a stall belongs to the festival it
 * was picked from).
 */
import FormField from './FormField.vue'
import FormRow from './FormRow.vue'
import { occupantListLabel, stallCaption } from '@/lib/festivalmap'
import type { FestivalMap, FestivalStallOccupant } from '@/api/client'

defineProps<{
  /** The festivals to offer. */
  maps: readonly FestivalMap[]
  /** The picked festival's stalls (its pitches' occupants). */
  stalls: readonly FestivalStallOccupant[]
  festivalMapId: number | null | undefined
  occupantId: number | null | undefined
  /** What filing the event under a festival does, for this kind of event. */
  festivalHelp: string
  /** What pinning it to a stall does. */
  stallHelp: string
  /** The event must belong to a festival: the choice of none becomes a prompt. */
  festivalRequired?: boolean
}>()

const emit = defineEmits<{
  'update:festivalMapId': [id: number | null]
  'update:occupantId': [id: number | null]
}>()

/** A select's value as an id ('' -> none). */
function idOf(event: Event): number | null {
  const value = (event.target as HTMLSelectElement).value
  return value ? Number(value) : null
}
</script>

<template>
  <FormRow>
    <FormField label="Festival Map" :help="festivalHelp" :required="festivalRequired">
      <select
        :value="festivalMapId ?? ''"
        aria-label="Linked festival map"
        @change="emit('update:festivalMapId', idOf($event))"
      >
        <option v-if="festivalRequired" value="" disabled>Pick a festival...</option>
        <option v-else value="">Not part of a festival</option>
        <option v-for="m in maps" :key="m.id" :value="m.id">{{ m.title }}</option>
      </select>
    </FormField>
    <FormField v-if="festivalMapId != null" label="Stall" :help="stallHelp">
      <select
        :value="occupantId ?? ''"
        aria-label="Festival map stall"
        @change="emit('update:occupantId', idOf($event))"
      >
        <option value="">Not pinned to a stall</option>
        <option v-for="o in stalls" :key="o.id" :value="o.id">
          {{ occupantListLabel(o) }} ({{ stallCaption(o) || 'Other' }})
        </option>
      </select>
    </FormField>
  </FormRow>
</template>
