<script setup lang="ts">
/**
 * Shared win-pattern picker - one toolbar row (search + category filter + Select
 * All + Hide/Show All) over a grouped, collapsible checkbox grid that flattens
 * while searching. Used by the New Game setup (GameTab) and the Game Preset
 * editor (PresetsTab), so the two stay identical by construction.
 *
 * `v-model` is the selected pattern-id array. "Select All" acts only on the
 * patterns actually *displayed* - it respects the category filter, the search,
 * and collapsed categories - so patterns hidden by any of those keep their
 * current selection (`patterns.displayedPatterns`).
 *
 * Search/filter/collapse state lives in the patterns store (shared with the
 * Patterns manager), so the picker is purely presentational over it.
 */
import { computed } from 'vue'
import {
  KitButton,
  KitDisclosure,
  KitEmptyState,
  KitFormField,
  KitSelect,
} from '@jwill89/shared-components-vue'
import PatternMini from '@/components/common/PatternMini.vue'
import SearchInput from './SearchInput.vue'
import { usePatternsStore } from '@/stores/patterns'

const model = defineModel<number[]>({ required: true })
const patterns = usePatternsStore()

/** A text search flattens the grid to matching patterns (no category groups). */
const searching = computed(() => patterns.patternSearchQuery.trim().length > 0)

/** Non-empty category groups for the grouped view, limited by the category filter. */
const visibleGroups = computed(() =>
  (patterns.patternCategoryFilter
    ? patterns.patternsByCategory.filter((g) => g.category.id === patterns.patternCategoryFilter)
    : patterns.patternsByCategory
  ).filter((g) => g.patterns.length > 0),
)

/** True when every currently-displayed pattern is already selected. */
const allDisplayedSelected = computed(
  () =>
    patterns.displayedPatterns.length > 0 &&
    patterns.displayedPatterns.every((p) => model.value.includes(p.id)),
)

/** Select / deselect exactly the displayed patterns (others keep their status). */
function toggleSelectAll(): void {
  const ids = patterns.displayedPatterns.map((p) => p.id)
  if (allDisplayedSelected.value) {
    const remove = new Set(ids)
    model.value = model.value.filter((id) => !remove.has(id))
  } else {
    model.value = [...new Set([...model.value, ...ids])]
  }
}
</script>

<template>
  <div class="pattern-picker">
    <div class="flex-toolbar mb-12">
      <SearchInput v-model="patterns.patternSearchQuery" label="Search patterns" />
      <KitFormField v-slot="field" label="Category" class="manager-filter"
        ><KitSelect
          :model-value="patterns.patternCategoryFilter ?? 0"
          v-bind="field"
          :options="[
            { value: 0, label: 'All Categories' },
            ...patterns.categories.map((c) => ({ value: c.id, label: c.name })),
          ]"
          @update:model-value="patterns.patternCategoryFilter = $event || null"
      /></KitFormField>
      <KitButton
        size="small"
        :disabled="patterns.displayedPatterns.length === 0"
        :title="
          allDisplayedSelected
            ? 'Deselect the patterns shown below (others stay selected)'
            : 'Select the patterns shown below (others keep their status)'
        "
        @click="toggleSelectAll"
      >
        <template #icon><font-awesome-icon :icon="['fas', 'circle-check']" /></template>
        {{ allDisplayedSelected ? 'Deselect All' : 'Select All' }}
      </KitButton>
      <KitButton v-if="!searching" size="small" @click="patterns.togglePatternsCollapsed()">
        <template #icon
          ><font-awesome-icon
            :icon="['fas', patterns.patternsCollapsed ? 'chevron-right' : 'chevron-down']"
        /></template>
        {{ patterns.patternsCollapsed ? 'Show all' : 'Hide all' }}
      </KitButton>
    </div>

    <!-- Flat search results -->
    <div v-if="searching" class="pattern-picker__checks">
      <label
        v-for="p in patterns.gameFilteredPatterns"
        :key="p.id"
        :class="['pattern-picker__check', model.includes(p.id) ? 'is-selected' : '']"
      >
        <input v-model="model" type="checkbox" :value="p.id" class="sr-only" />
        <span class="pattern-picker__dot"></span>
        <PatternMini :pattern-data="p.patternData" size="pattern-mini--sm" />
        <span class="pattern-picker__check-name">{{ p.name }}</span>
        <span class="pattern-picker__check-cat">{{ p.categoryName }}</span>
      </label>
    </div>

    <!-- Grouped, collapsible -->
    <template v-else>
      <KitEmptyState
        v-if="visibleGroups.length === 0"
        title="No patterns match the current filter."
      />
      <KitDisclosure
        v-for="group in visibleGroups"
        :key="group.category.id"
        class="pattern-group"
        :summary="`${group.category.name} (${group.patterns.length})`"
        :heading-level="3"
        :open="!patterns.isCategoryCollapsed(group.category.id)"
        @update:open="patterns.toggleCategoryCollapsed(group.category.id)"
      >
        <div class="pattern-picker__checks">
          <label
            v-for="p in group.patterns"
            :key="p.id"
            :class="['pattern-picker__check', model.includes(p.id) ? 'is-selected' : '']"
          >
            <input v-model="model" type="checkbox" :value="p.id" class="sr-only" />
            <span class="pattern-picker__dot"></span>
            <PatternMini :pattern-data="p.patternData" size="pattern-mini--sm" />
            <span class="pattern-picker__check-name">{{ p.name }}</span>
          </label>
        </div>
      </KitDisclosure>
    </template>
  </div>
</template>
