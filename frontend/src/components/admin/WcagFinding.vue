<script setup lang="ts">
/**
 * One measured pairing in the theme editor's contrast report: the two colors as they are
 * drawn, what they are and where they meet, how far they reach, and a button that shows
 * the pairing in the live preview.
 */
import { computed } from 'vue'
import { KitButton } from '@jwill89/shared-components-vue'
import type { PairResult } from '@/lib/wcag'

const { finding } = defineProps<{ finding: PairResult }>()
defineEmits<{
  /** Show it in the live preview. */
  find: []
}>()

/** The theme's fields to change: "--text on --panel-bg, washed with --danger". */
const fields = computed(() => {
  const front = finding.fg.startsWith('#') ? finding.fg : `--${finding.fg}`
  const washes = finding.washes.map((token) => `--${token}`).join(', then ')
  return `${front} on --${finding.bg}${washes && `, washed with ${washes}`}`
})
</script>

<template>
  <li class="wcag-finding" :class="`wcag-finding--${finding.status}`">
    <span
      class="wcag-chip"
      :style="{ background: finding.bgColor, color: finding.fgColor }"
      :title="`${finding.fgColor} on ${finding.bgColor}`"
      >{{ finding.sample }}</span
    >
    <span class="wcag-info">
      <span class="wcag-pair">{{ finding.label }}</span>
      <span class="wcag-where">{{ finding.where }}</span>
      <span class="wcag-tokens">{{ fields }}</span>
    </span>
    <span class="wcag-metrics">
      <span class="wcag-ratio" :class="`wcag-ratio--${finding.status}`"
        >{{ finding.ratio.toFixed(2) }}:1</span
      >
      <span class="wcag-levels">
        <span class="wcag-level" :class="finding.aaPass ? 'wcag-level--on' : 'wcag-level--off'"
          >AA {{ finding.aaTarget }}:1</span
        >
        <span
          v-if="!finding.mark"
          class="wcag-level"
          :class="finding.aaaPass ? 'wcag-level--on' : 'wcag-level--off'"
          >AAA {{ finding.aaaTarget }}:1</span
        >
      </span>
      <span v-if="finding.large" class="wcag-large">large text</span>
      <span v-else-if="finding.mark" class="wcag-large">edge or icon</span>
    </span>
    <KitButton size="small" class="wcag-find" @click="$emit('find')">
      <template #icon><font-awesome-icon :icon="['fas', 'magnifying-glass']" /></template>
      Find
    </KitButton>
  </li>
</template>

<style scoped>
/* A single finding row: live chip - description - metrics - find button. */
.wcag-finding {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 8px;
  background: var(--panel-raised-bg);
  border-left: 3px solid var(--control-border);
}

.wcag-finding--fail {
  border-left-color: var(--danger);
}

.wcag-finding--aa {
  border-left-color: var(--warning);
}

.wcag-finding--aaa {
  border-left-color: var(--success);
}

/* Live contrast chip: shows the actual foreground on the actual background, so
   the reviewer sees exactly how legible (or not) the pairing is. */
.wcag-chip {
  flex: 0 0 auto;
  width: 38px;
  height: 38px;
  display: grid;
  place-items: center;
  border: 1px solid color-mix(in srgb, var(--text) 25%, transparent);
  font-weight: 800;
  font-size: 0.95rem;
  line-height: 1;
}

.wcag-info {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.wcag-pair {
  font-size: 0.875rem;
  font-weight: 600;
  color: var(--text);
}

.wcag-where,
.wcag-tokens,
.wcag-large {
  font-size: 0.8rem;
  color: var(--text-muted);
}

.wcag-tokens {
  font-family: var(--kit-font-code);
  overflow-wrap: anywhere;
}

.wcag-metrics {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
}

.wcag-ratio {
  font-family: var(--kit-font-code);
  font-weight: 700;
  font-size: 0.875rem;

  /* Default to body text so the number is always legible on the active admin theme;
     status is conveyed by the row border, the AA/AAA marks, and (for problems) the
     tints below. */
  color: var(--text);
}

.wcag-ratio--fail {
  color: var(--kit-danger);
}

.wcag-ratio--aa {
  color: var(--kit-warning);
}

.wcag-levels {
  display: flex;
  gap: 4px;
}

.wcag-level {
  font-size: 0.75rem;
  font-weight: 700;
  padding: 1px 5px;
  white-space: nowrap;
}

.wcag-level--on {
  background: color-mix(in srgb, var(--success) 24%, transparent);
  color: var(--text);
}

.wcag-level--off {
  background: color-mix(in srgb, var(--danger) 18%, transparent);
  color: var(--text);
}

.wcag-find {
  flex: none;
}

/* On narrow widths, let the finding row wrap so the chip + text + metrics stack
   instead of crushing. */
@media (width <= 560px) {
  .wcag-finding {
    flex-wrap: wrap;
  }

  .wcag-info {
    flex-basis: calc(100% - 48px);
  }

  .wcag-metrics {
    align-items: flex-start;
    margin-right: auto;
  }
}
</style>
