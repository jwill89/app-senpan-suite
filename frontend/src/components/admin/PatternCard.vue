<script setup lang="ts">
/** A saved pattern in the Patterns manager: its grid, its name, and Edit and Delete. */
import { KitIconButton } from '@jwill89/shared-components-vue'
import PatternMini from '@/components/common/PatternMini.vue'
import type { Pattern } from '@/api/client'

defineProps<{
  pattern: Pattern
  /** Says its category under its name, where the list doesn't. */
  category?: boolean
}>()

const emit = defineEmits<{ edit: []; delete: [] }>()
</script>

<template>
  <div class="pattern-tile">
    <PatternMini :pattern-data="pattern.patternData" />
    <span class="pattern-tile-name">{{ pattern.name }}</span>
    <span v-if="category" class="text-muted text-xs">{{ pattern.categoryName }}</span>
    <span class="pattern-tile-actions">
      <KitIconButton
        variant="success"
        size="small"
        :label="`Edit ${pattern.name}`"
        title="Edit its name or category"
        @click="emit('edit')"
      >
        <font-awesome-icon :icon="['fas', 'pen-to-square']" />
      </KitIconButton>
      <KitIconButton
        variant="danger"
        size="small"
        :label="`Delete ${pattern.name}`"
        title="Delete"
        @click="emit('delete')"
      >
        <font-awesome-icon :icon="['fas', 'trash']" />
      </KitIconButton>
    </span>
  </div>
</template>
