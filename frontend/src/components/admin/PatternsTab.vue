<script setup lang="ts">
/**
 * Admin Patterns manager - one tab (under Bingo) in the standard manager model:
 *
 *   - list: patterns grouped by category, each category open or closed, its
 *     patterns put in order by hand, with a search box + category filter. A search
 *     shows the matching patterns alone. Edit renames one or moves it to another
 *     category.
 *   - "+ New Pattern": the 5x5 grid editor on a Back sub-page.
 *   - "Manage Categories": category create / rename / delete / reorder sub-page.
 *
 * All state + actions come from the patterns store.
 */
import { computed, ref } from 'vue'
import {
  KitButton,
  KitDataTable,
  KitDialog,
  KitDisclosure,
  KitEmptyState,
  KitFormField,
  KitIconButton,
  KitLoadingState,
  KitReorderList,
  KitSelect,
  KitTextField,
  type KitColumn,
} from '@jwill89/shared-components-vue'
import ManagerView from '@/components/common/ui/ManagerView.vue'
import SubPageHeader from '@/components/common/ui/SubPageHeader.vue'
import SearchInput from '@/components/common/ui/SearchInput.vue'
import FieldGroup from '@/components/common/ui/FieldGroup.vue'
import FormSection from '@/components/common/ui/FormSection.vue'
import RecordForm from '@/components/common/ui/RecordForm.vue'
import OrderArrowsSwitch from '@/components/common/ui/OrderArrowsSwitch.vue'
import PatternCard from './PatternCard.vue'
import { useOrderArrows } from '@/composables/useOrderArrows'
import { usePatternsStore } from '@/stores/patterns'
import type { Pattern, PatternCategory } from '@/api/client'
import { ACTIONS } from '@/lib/tables'

const patterns = usePatternsStore()
const arrows = useOrderArrows()

type Screen = 'list' | 'new' | 'categories' | 'category-form'
const screen = ref<Screen>('list')

const categoryColumns: KitColumn<PatternCategory>[] = [
  { key: 'name', label: 'Category', rowHeader: true },
  ACTIONS,
]

/**
 * Position choices for the category form: "At the beginning", then "After <cat>"
 * for every other category (the last one = at the end). Editing adds a leading
 * "Keep current position".
 */
const categoryPositionOptions = computed(() => {
  const opts: { value: string; label: string }[] = []
  if (patterns.categoryForm.id !== 0) {
    opts.push({ value: 'keep', label: 'Keep current position' })
  }
  opts.push({ value: 'start', label: 'At the beginning' })
  for (const c of patterns.categories) {
    if (c.id === patterns.categoryForm.id) {
      continue
    }
    opts.push({ value: `after:${c.id}`, label: `After ${c.name}` })
  }
  return opts
})

function goNewCategory(): void {
  patterns.startNewCategory()
  screen.value = 'category-form'
}
function goEditCategory(cat: PatternCategory): void {
  patterns.startEditCategory(cat)
  screen.value = 'category-form'
}
async function saveCategory(): Promise<void> {
  if (await patterns.saveCategoryForm()) {
    screen.value = 'categories'
  }
}

/** True when a text search is active - switches the body to a flat result list. */
const searching = computed(() => patterns.patternSearchQuery.trim().length > 0)

/** Groups for the grouped (no-search) view, limited by the category filter. */
const visibleGroups = computed(() =>
  patterns.patternCategoryFilter
    ? patterns.patternsByCategory.filter((g) => g.category.id === patterns.patternCategoryFilter)
    : patterns.patternsByCategory,
)

function goNew(): void {
  patterns.clearPatternEditor()
  screen.value = 'new'
}
/** The new pattern as its form shows it, and what it still wants. */
const newPattern = computed(() => ({
  name: patterns.newPatternName,
  category: patterns.newPatternCategoryId,
  grid: patterns.newPatternGrid,
}))
const newProblems = computed(() => ({
  name: patterns.newPatternName.trim() ? '' : 'Give the pattern a name.',
  squares: patterns.newPatternGrid.flat().some(Boolean) ? '' : 'Press at least one square.',
}))
async function saveNew(): Promise<void> {
  if (await patterns.savePattern()) {
    screen.value = 'list'
  }
}

// -- Editing one ---------------------------------------------------------------
const editing = ref<Pattern | null>(null)
const editName = ref('')
const editCategory = ref(0)
const editProblem = ref('')
const saving = ref(false)

function openEdit(p: Pattern): void {
  editing.value = p
  editName.value = p.name
  editCategory.value = p.categoryId
  editProblem.value = ''
}
async function saveEdit(): Promise<void> {
  const p = editing.value
  editProblem.value = editName.value.trim() ? '' : 'Give the pattern a name.'
  if (!p || editProblem.value) {
    return
  }
  saving.value = true
  if (await patterns.updatePattern(p.id, editName.value.trim(), editCategory.value)) {
    editing.value = null
  }
  saving.value = false
}
</script>

<template>
  <div class="tab-body">
    <!-- -- List ------------------------------------------------------------ -->
    <ManagerView v-if="screen === 'list'" title="Patterns" :icon="['fad', 'grid']">
      <template #actions>
        <KitButton size="small" @click="screen = 'categories'">
          <template #icon><font-awesome-icon :icon="['fad', 'folder-open']" /></template> Manage
          Categories
        </KitButton>
        <KitButton variant="success" size="small" @click="goNew">
          <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template> New Pattern
        </KitButton>
      </template>

      <template #toolbar>
        <SearchInput v-model="patterns.patternSearchQuery" label="Search patterns" />
        <KitFormField v-slot="field" label="Category" class="manager-filter"
          ><KitSelect
            :model-value="patterns.patternCategoryFilter ?? 0"
            v-bind="field"
            :options="[
              { value: 0, label: 'All categories' },
              ...patterns.categories.map((c) => ({ value: c.id, label: c.name })),
            ]"
            @update:model-value="patterns.patternCategoryFilter = $event || null"
        /></KitFormField>
        <span class="text-muted text-xs push-right">
          {{ patterns.patterns.length }} pattern{{ patterns.patterns.length === 1 ? '' : 's' }}
        </span>
      </template>

      <KitLoadingState
        v-if="patterns.patternsLoading && patterns.patterns.length === 0"
        label="Loading patterns..."
      />

      <KitEmptyState
        v-else-if="patterns.patterns.length === 0"
        title="No patterns yet"
        message="Press New Pattern to add one."
      />

      <!-- Search results -->
      <template v-else-if="searching">
        <div v-if="patterns.gameFilteredPatterns.length" class="pattern-tiles">
          <PatternCard
            v-for="p in patterns.gameFilteredPatterns"
            :key="p.id"
            :pattern="p"
            category
            @edit="openEdit(p)"
            @delete="patterns.confirmDeletePattern(p.id)"
          />
        </div>
        <KitEmptyState v-else title="No patterns match the search" />
      </template>

      <!-- By category, each put in order by hand -->
      <template v-else>
        <div class="flex-toolbar mb-12">
          <KitButton size="small" @click="patterns.togglePatternsCollapsed()">
            <template #icon
              ><font-awesome-icon
                :icon="['fas', patterns.patternsCollapsed ? 'chevron-right' : 'chevron-down']"
            /></template>
            {{ patterns.patternsCollapsed ? 'Show all' : 'Hide all' }}
          </KitButton>
          <OrderArrowsSwitch class="push-right" />
        </div>

        <KitDisclosure
          v-for="group in visibleGroups"
          :key="group.category.id"
          class="pattern-group"
          :summary="`${group.category.name} (${group.patterns.length})`"
          :heading-level="3"
          :open="!patterns.isCategoryCollapsed(group.category.id)"
          @update:open="patterns.toggleCategoryCollapsed(group.category.id)"
        >
          <KitReorderList
            v-if="group.patterns.length"
            :model-value="group.patterns"
            layout="grid"
            hide-switch
            :arrows="arrows"
            class="pattern-tiles"
            :label="`${group.category.name}, in order`"
            row-key="id"
            row-label="name"
            @update:model-value="patterns.reorderCategory(group.category.id, $event)"
          >
            <template #row="{ row }">
              <PatternCard
                :pattern="row"
                @edit="openEdit(row)"
                @delete="patterns.confirmDeletePattern(row.id)"
              />
            </template>
          </KitReorderList>
          <p v-else class="text-muted text-sm m-0">No patterns in this category yet.</p>
        </KitDisclosure>
      </template>
    </ManagerView>

    <!-- -- New pattern ----------------------------------------------------- -->
    <RecordForm
      v-else-if="screen === 'new'"
      v-slot="{ problems }"
      title="New Pattern"
      :icon="['fad', 'plus']"
      :form="newPattern"
      save-label="Save Pattern"
      :saving="patterns.savingPattern"
      :problems="newProblems"
      @save="saveNew"
      @cancel="screen = 'list'"
    >
      <FormSection title="Basics">
        <div class="form-columns">
          <KitFormField v-slot="field" label="Name" required :error="problems.name">
            <KitTextField
              v-bind="field"
              v-model="patterns.newPatternName"
              placeholder="Diagonal"
              maxlength="100"
              autocomplete="off"
            />
          </KitFormField>
          <KitFormField v-slot="field" label="Category">
            <KitSelect
              v-bind="field"
              :model-value="patterns.newPatternCategoryId ?? undefined"
              :options="patterns.categories.map((c) => ({ value: c.id, label: c.name }))"
              @update:model-value="patterns.newPatternCategoryId = $event"
            />
          </KitFormField>
        </div>
      </FormSection>
      <FormSection title="Squares" description="Press the squares a card needs to win.">
        <FieldGroup label="Winning Squares" required :error="problems.squares">
          <div class="pattern-editor-grid">
            <template v-for="(row, ri) in patterns.newPatternGrid" :key="ri">
              <button
                v-for="(cell, ci) in row"
                :key="ci"
                type="button"
                :class="['pattern-editor-cell', cell ? 'is-on' : '']"
                :aria-label="`Row ${ri + 1}, column ${ci + 1}`"
                :aria-pressed="cell"
                @click="patterns.toggleNewPatternCell(ri, ci)"
              ></button>
            </template>
          </div>
          <KitButton size="small" @click="patterns.clearNewPatternGrid()">
            <template #icon><font-awesome-icon :icon="['fas', 'eraser']" /></template> Clear the
            Squares
          </KitButton>
        </FieldGroup>
      </FormSection>
    </RecordForm>

    <!-- -- Manage categories (table) --------------------------------------- -->
    <div v-else-if="screen === 'categories'" class="admin-panel">
      <SubPageHeader
        title="Manage Categories"
        :icon="['fad', 'folder-open']"
        @back="screen = 'list'"
      />
      <div class="flex-toolbar flex-end mb-16">
        <KitButton variant="success" size="small" @click="goNewCategory">
          <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template> New Category
        </KitButton>
      </div>
      <KitDataTable
        :rows="patterns.categories"
        :columns="categoryColumns"
        row-key="id"
        label="Pattern categories"
        :loading="patterns.patternsLoading"
        empty-title="No categories yet"
      >
        <template #cell-actions="{ row }">
          <div class="record-buttons">
            <KitIconButton
              variant="success"
              size="small"
              :label="`Edit ${row.name}`"
              title="Edit"
              @click="goEditCategory(row)"
            >
              <font-awesome-icon :icon="['fas', 'pen-to-square']" />
            </KitIconButton>
            <KitIconButton
              variant="danger"
              size="small"
              :label="`Delete ${row.name}`"
              title="Delete"
              :disabled="patterns.categories.length <= 1"
              @click="patterns.confirmDeleteCategory(row.id)"
            >
              <font-awesome-icon :icon="['fas', 'trash']" />
            </KitIconButton>
          </div>
        </template>
      </KitDataTable>
    </div>

    <!-- -- Category form (add / edit) -------------------------------------- -->
    <RecordForm
      v-else
      v-slot="{ problems }"
      :title="patterns.categoryForm.id ? 'Edit Category' : 'New Category'"
      :icon="['fad', 'folder-open']"
      :form="patterns.categoryForm"
      save-label="Save Category"
      :saving="patterns.savingCategory"
      :problems="{ name: patterns.categoryForm.name.trim() ? '' : 'Give the category a name.' }"
      @save="saveCategory"
      @cancel="screen = 'categories'"
    >
      <FormSection title="Basics">
        <div class="form-columns">
          <KitFormField v-slot="field" label="Name" required :error="problems.name">
            <KitTextField v-bind="field" v-model="patterns.categoryForm.name" autocomplete="off" />
          </KitFormField>
          <KitFormField v-slot="field" label="Position">
            <KitSelect
              v-bind="field"
              v-model="patterns.categoryForm.position"
              :options="categoryPositionOptions"
            />
          </KitFormField>
        </div>
      </FormSection>
    </RecordForm>

    <KitDialog
      v-if="editing"
      open
      width="narrow"
      :title="`Edit ${editing.name}`"
      submit-label="Save"
      :busy="saving"
      @submit="saveEdit"
      @update:open="editing = null"
    >
      <div class="form-stack">
        <KitFormField v-slot="field" label="Name" required :error="editProblem">
          <KitTextField v-bind="field" v-model="editName" maxlength="100" autocomplete="off" />
        </KitFormField>
        <KitFormField
          v-slot="field"
          label="Category"
          hint="Another one takes it in after the patterns it has."
        >
          <KitSelect
            v-bind="field"
            v-model="editCategory"
            :options="patterns.categories.map((c) => ({ value: c.id, label: c.name }))"
          />
        </KitFormField>
      </div>
    </KitDialog>
  </div>
</template>
