<script setup lang="ts">
/**
 * A section whose heading is the button that folds it away. Folded, the heading still
 * shows the section's tally ("2 of 4", "8 files"), so what is put away stays in view.
 * The festival dashboard's sections and the MCDF Library's folders are each one.
 *
 * The body is hidden rather than unmounted, so whatever it holds keeps its state (the
 * plan its zoom, the drum its spin) when it is folded and opened again. The `actions`
 * slot sits beside the heading, at the bar's end: buttons can't go inside the heading's
 * own button.
 */
import type { IconPrefix } from '@fortawesome/fontawesome-svg-core'

withDefaults(
  defineProps<{
    /** The section's element id: its heading is `<id>-title`, its body `<id>-body`. */
    id: string
    title: string
    /** An icon before the title, as `[prefix, name]`. */
    icon?: [IconPrefix, string]
    /** The tally beside the title, kept short. */
    summary?: string
    collapsed: boolean
    /** The heading's level. */
    level?: 2 | 3 | 4 | 5
  }>(),
  { icon: undefined, summary: '', level: 3 },
)

const emit = defineEmits<{ toggle: [] }>()
</script>

<template>
  <section
    :id="id"
    class="fold-section"
    :class="{ 'is-collapsed': collapsed }"
    :aria-labelledby="`${id}-title`"
  >
    <div class="fold-section__header">
      <component :is="`h${level}`" :id="`${id}-title`" class="fold-section__title">
        <button
          type="button"
          class="fold-section__toggle"
          :aria-expanded="!collapsed"
          :aria-controls="`${id}-body`"
          @click="emit('toggle')"
        >
          <span v-if="icon" class="fold-section__icon"><font-awesome-icon :icon="icon" /></span>
          <span class="fold-section__name">{{ title }}</span>
          <!-- The comma keeps the two apart when read aloud: the spans touch in the
               markup, so the name would otherwise run on as "Festival Map17 stalls". -->
          <span v-if="summary" class="fold-section__summary"
            ><span class="sr-only">, </span>{{ summary }}</span
          >
          <font-awesome-icon :icon="['fas', 'chevron-down']" class="fold-section__chevron" />
        </button>
      </component>
      <div v-if="$slots.actions" class="fold-section__actions"><slot name="actions" /></div>
    </div>
    <div v-show="!collapsed" :id="`${id}-body`" class="fold-section__body">
      <slot />
    </div>
  </section>
</template>
