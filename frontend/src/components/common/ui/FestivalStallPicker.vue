<script setup lang="ts">
/**
 * The Festival and Stall pickers an admin form files its event with: the festival it
 * belongs to, then - once one is picked - the stall on that festival's plan whose panel
 * links to it. The raffle, gpose booth, gil lottery and ema board forms all render it, so
 * filing an event under a festival works the same on each. An ema board belongs to a
 * festival by definition, so its form marks the festival required, which takes away the
 * "not part of a festival" choice. A stamp rally names a stall for each of its stamps
 * instead, so its form gives no `stallHelp` and shows the festival alone.
 *
 * Presentational: the form's store loads the festivals and the picked one's stalls,
 * and clears the stall when the festival changes (a stall belongs to the festival it
 * was picked from).
 */
import { computed } from 'vue'
import { KitFormField, KitSelect } from '@jwill89/shared-components-vue'
import { occupantListLabel, stallCaption } from '@/lib/festivalmap'
import type { FestivalMap, FestivalStallOccupant } from '@/api/client'

const props = defineProps<{
  /** The festivals to offer. */
  maps: readonly FestivalMap[]
  /** The picked festival's stalls (its pitches' occupants). */
  stalls?: readonly FestivalStallOccupant[]
  festivalMapId: number | null | undefined
  occupantId?: number | null
  /** What filing the event under a festival does, for this kind of event. */
  festivalHelp: string
  /** What pinning it to a stall does; left out for an event that isn't pinned to one. */
  stallHelp?: string
  /** The event must belong to a festival: the choice of none becomes a prompt. */
  festivalRequired?: boolean
  /** What is wrong with the festival, once Save has said so: none picked where one must be. */
  festivalError?: string
}>()

const emit = defineEmits<{
  'update:festivalMapId': [id: number | null]
  'update:occupantId': [id: number | null]
}>()

/** A choice as the select holds it: an id, or '' for none. */
interface Choice {
  value: number | ''
  label: string
}

const festivals = computed<Choice[]>(() => [
  ...(props.festivalRequired ? [] : [{ value: '' as const, label: 'Not part of a festival' }]),
  ...props.maps.map((map) => ({ value: map.id, label: map.title })),
])

const pitches = computed<Choice[]>(() => [
  { value: '', label: 'Not pinned to a stall' },
  ...(props.stalls ?? []).map((stall) => ({
    value: stall.id,
    label: `${occupantListLabel(stall)} (${stallCaption(stall) || 'Other'})`,
  })),
])
</script>

<template>
  <div class="form-columns">
    <KitFormField
      v-slot="field"
      label="Festival"
      :hint="festivalHelp"
      :required="festivalRequired"
      :error="festivalError"
    >
      <KitSelect
        v-bind="field"
        :model-value="festivalMapId ?? (festivalRequired ? undefined : '')"
        :options="festivals"
        placeholder="Pick a festival..."
        @update:model-value="emit('update:festivalMapId', $event === '' ? null : $event)"
      />
    </KitFormField>
    <KitFormField
      v-if="stallHelp && festivalMapId != null"
      v-slot="field"
      label="Stall"
      :hint="stallHelp"
    >
      <KitSelect
        v-bind="field"
        :model-value="occupantId ?? ''"
        :options="pitches"
        @update:model-value="emit('update:occupantId', $event === '' ? null : $event)"
      />
    </KitFormField>
  </div>
</template>
