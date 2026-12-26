<script setup lang="ts" generic="T extends { id: number }">
/**
 * A manager's list that staff put in order by hand: each item a `ListRow` in the default
 * slot, moved by its handle, by the arrow keys on it, or by Up and Down. The order is saved
 * as soon as an item is let go. While a search or a filter hides some of the items the order
 * is held, since a place among the ones on show says nothing of the others.
 */
import { computed } from 'vue'
import { KitEmptyState, KitLoadingState, KitReorderList } from '@jwill89/shared-components-vue'

const props = defineProps<{
  /** The items the search and the filters leave. */
  shown: T[]
  /** What the items are called, in lower case: "tea rooms". */
  noun: string
  /** An item's name, for its buttons and for what is read as it moves. */
  rowLabel: (row: T) => string
  /** The New button's words, which the empty list points to. */
  newLabel: string
  loading?: boolean
}>()

const emit = defineEmits<{ reorder: [ids: number[]] }>()

defineSlots<{ default: (props: { row: T }) => unknown }>()

const rows = defineModel<T[]>({ required: true })
const whole = computed(() => props.shown.length === rows.value.length)

function take(next: T[]): void {
  rows.value = next
  emit(
    'reorder',
    next.map((row) => row.id),
  )
}
</script>

<template>
  <KitLoadingState v-if="loading && !rows.length" :label="`Loading ${noun}...`" />
  <KitEmptyState
    v-else-if="!rows.length"
    :title="`No ${noun} yet`"
    :message="`Press ${newLabel} to add one.`"
  />
  <KitEmptyState v-else-if="!shown.length" :title="`No ${noun} match the search`" />
  <template v-else>
    <p v-if="rows.length > 1" class="text-muted text-sm mb-12">
      <template v-if="whole">
        Move one by its handle, or with Up and Down. The order is saved as you go.
      </template>
      <template v-else>Show the whole list again to change its order.</template>
    </p>
    <KitReorderList
      :model-value="shown"
      class="ordered-list"
      :label="`The ${noun}, in order`"
      row-key="id"
      :row-label="rowLabel"
      :disabled="!whole || rows.length < 2"
      @update:model-value="take"
    >
      <template #row="{ row }"><slot :row="row" /></template>
    </KitReorderList>
  </template>
</template>
