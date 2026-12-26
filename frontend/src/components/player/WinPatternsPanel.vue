<script setup lang="ts">
/**
 * Win patterns panel (player view) - shows the active win patterns for the
 * current game.
 */
import PatternMini from '@/components/common/PatternMini.vue'
import type { GamePattern } from '@/api/client'

defineProps<{ patterns: GamePattern[] }>()
</script>

<template>
  <div v-if="patterns && patterns.length" class="patterns-panel">
    <h2>Win Pattern{{ patterns.length > 1 ? 's' : '' }}</h2>
    <div class="pattern-cards">
      <div v-for="(p, i) in patterns" :key="i" class="pattern-card">
        <PatternMini :pattern-data="p.patternData" />
        <span>{{ p.name }}</span>
      </div>
    </div>
  </div>
</template>
