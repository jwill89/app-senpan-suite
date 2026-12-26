<script setup lang="ts">
/**
 * The home-world field, shared by every form that records a participant.
 *
 * Four systems store a person - custom cards, raffle entries, stamp rally cards
 * and garapon links - and they only recognize each other's records if the world is
 * spelled identically. A free-text box cannot promise that: "Gilgamesh", "gilga",
 * and a typo are three different people to a lookup, and in a raffle they split one
 * entrant's tickets across separate rows. Picking from the list removes the
 * question.
 *
 * `allowUnknown` keeps an existing value that is not on the list selectable rather
 * than silently blanking it - a record whose world a staff member typed by hand, or
 * that has left the list, has to survive being edited on a form that would not
 * offer that value.
 */
import { computed } from 'vue'
import { KitFormField, KitSelect } from '@jwill89/shared-components-vue'
import { FF14_WORLDS } from '@/lib/constants'

const props = withDefaults(
  defineProps<{
    /** Selected world; '' when nothing is chosen yet. */
    modelValue: string
    /** The caption above the select; '' leaves it off, and the select is still named "World". */
    label?: string
    /** Placeholder shown while nothing is selected. */
    placeholder?: string
    disabled?: boolean
    /** Keep a stored value that is not in FF14_WORLDS selectable. */
    allowUnknown?: boolean
  }>(),
  {
    label: 'World',
    placeholder: 'Select your world...',
    disabled: false,
    allowUnknown: true,
  },
)

const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

/**
 * A stored world the list does not offer (a hand-typed one, or one that has left
 * the list). Surfaced as its own option so opening the form does not quietly
 * discard it.
 */
const unknownValue = computed(() => {
  const current = props.modelValue.trim()
  if (!current || !props.allowUnknown) {
    return ''
  }
  const known = FF14_WORLDS.some((dc) => dc.worlds.includes(current))
  return known ? '' : current
})

/** The worlds by data center, after the stored one the list doesn't have. */
const options = computed(() => [
  ...(unknownValue.value
    ? [{ value: unknownValue.value, label: `${unknownValue.value} (not listed)` }]
    : []),
  ...FF14_WORLDS.flatMap((dc) =>
    dc.worlds.map((w) => ({ value: w, label: w, group: `${dc.name} (${dc.region})` })),
  ),
])
</script>

<template>
  <KitFormField v-if="label" v-slot="field" :label="label">
    <KitSelect
      v-bind="field"
      :model-value="modelValue"
      :options="options"
      :placeholder="placeholder"
      :disabled="disabled"
      @update:model-value="emit('update:modelValue', $event)"
    />
  </KitFormField>
  <KitSelect
    v-else
    :model-value="modelValue"
    :options="options"
    :placeholder="placeholder"
    :disabled="disabled"
    aria-label="World"
    @update:model-value="emit('update:modelValue', $event)"
  />
</template>
