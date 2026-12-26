<script setup lang="ts">
/**
 * One group of a form's fields: a `fieldset` named by its heading, which a screen
 * reader says as it goes into any field in the group, and described by its line
 * when it has one. Named by a heading rather than a `<legend>`, as the kit's
 * KitPagePanel names a group, so the group also shows in the page's outline and
 * moves to the kit unchanged.
 *
 * It spaces what it holds: its fields sit a gap apart, closer than one group sits
 * to the next, so a long form reads as its parts. Fields, rows of fields and a
 * form's button row go straight in, without margins of their own (see the
 * `.form-section` rule in utilities.css).
 */
import { useId } from 'vue'

const props = withDefaults(
  defineProps<{
    title: string
    /** The heading's level: one below the heading the form sits under. */
    level?: 2 | 3 | 4 | 5
    /** A short line under the heading, for what the whole group is for. Use the #description slot for markup. */
    description?: string
    /** Shares its row with the next half in a RecordForm, where there is room for two. */
    half?: boolean
  }>(),
  { level: 3, description: undefined, half: false },
)

const slots = defineSlots<{ default(): unknown; description?(): unknown }>()

const id = useId()
const titleId = `${id}-title`
const descriptionId = `${id}-description`
const described = (): boolean => !!props.description || !!slots.description
</script>

<template>
  <fieldset
    class="form-section"
    :class="{ 'form-section--half': half }"
    :aria-labelledby="titleId"
    :aria-describedby="described() ? descriptionId : undefined"
  >
    <div class="form-section__header">
      <component :is="`h${level}`" :id="titleId" class="form-section__title section-heading">
        {{ title }}
      </component>
      <p v-if="described()" :id="descriptionId" class="form-section__description">
        <slot name="description">{{ description }}</slot>
      </p>
    </div>
    <slot />
  </fieldset>
</template>
