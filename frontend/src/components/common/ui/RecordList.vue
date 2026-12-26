<script setup lang="ts" generic="T extends AdminRecord">
/**
 * The page every system whose items open and close lists them on: the header with Copy
 * Link and New, one search, then the current items and the closed ones in tables of the
 * same shape (docs/admin-ui.md). It draws what every system has: the item with its
 * picture, where it stands, its dates (or, `undated`, when it was made; or the system's own
 * `when`) and its actions.
 * A system adds its own columns, a line under each title, a `RecordActions` for each row, and
 * in `tools` what it manages beside its items (a booth's types), which goes ahead of New.
 *
 * A title opens its item. Below 54rem the tables draw as cards, and the actions take
 * their words (records.css holds the same width).
 */
import { computed, ref } from 'vue'
import { useRouter, type RouteLocationRaw } from 'vue-router'
import type { IconPrefix } from '@fortawesome/fontawesome-svg-core'
import { KitButton, KitDataTable, type KitColumn } from '@jwill89/shared-components-vue'
import ManagerView from './ManagerView.vue'
import MomentText from './MomentText.vue'
import RecordStatus from './RecordStatus.vue'
import SearchInput from './SearchInput.vue'
import { assetUrl } from '@/lib/assets'
import { dayLabel, parseServerTimestamp, windowLabel } from '@/lib/datetime'
import { STANDINGS, standingOf, type AdminRecord } from '@/lib/records'
import { ACTIONS } from '@/lib/tables'
import { useUiStore } from '@/stores/ui'

const props = withDefaults(
  defineProps<{
    title: string
    icon: [IconPrefix, string]
    records: readonly T[]
    /** What the items are called, in lower case: "raffles". */
    noun: string
    /** The New button's words: "New Raffle". */
    newLabel: string
    /** The system's public list, which adds Copy Link. */
    page?: RouteLocationRaw
    loading?: boolean
    /** An item's picture ('' for none); without it, items have none. */
    image?: (record: T) => string
    /** The system's own columns, in both tables. */
    columns?: KitColumn<T>[]
    /** Its own columns in the closed table alone, ahead of those: the winner. */
    closedColumns?: KitColumn<T>[]
    /** The items have no dates of their own, so the lists say when each was made. */
    undated?: boolean
    /** The system's own column in the dates' place, for dates no one window holds. */
    when?: KitColumn<T>
  }>(),
  {
    page: undefined,
    loading: false,
    image: undefined,
    columns: () => [],
    closedColumns: () => [],
    undated: false,
    when: undefined,
  },
)

const emit = defineEmits<{ new: []; open: [record: T] }>()

const slots = defineSlots<
  {
    /** A line under an item's title: what it costs, how it works. */
    note?: (props: { row: T }) => unknown
    /** Its `RecordActions`. */
    actions: (props: { row: T }) => unknown
    /** The system's own buttons in the header, ahead of New. */
    tools?: () => unknown
  } & Record<string, ((props: { row: T }) => unknown) | undefined>
>()

const router = useRouter()
const ui = useUiStore()
const search = ref('')

/** What a moment sorts by; null for none, which goes last. */
function timeOf(moment: string | null | undefined): number | null {
  const time = parseServerTimestamp(moment)
  return Number.isNaN(time) ? null : time
}

const NAME: KitColumn<T> = {
  key: 'title',
  label: 'Title',
  rowHeader: true,
  sortable: true,
  text: (record) => record.title,
}
const STATUS: KitColumn<T> = {
  key: 'status',
  label: 'Status',
  sortable: true,
  text: (record) => STANDINGS[standingOf(record)].label,
}
const DATES: KitColumn<T> = {
  key: 'dates',
  label: 'Dates',
  sortable: true,
  text: (record) => windowLabel(record.availableFrom, record.availableTo),
  sortValue: (record) => timeOf(record.availableFrom),
}
const CREATED: KitColumn<T> = {
  key: 'createdAt',
  label: 'Created',
  sortable: true,
  text: (record) => dayLabel(record.createdAt),
  sortValue: (record) => timeOf(record.createdAt),
}

/** The slots that draw the system's own columns, handed on to the table. */
const ownCells = computed(() =>
  [...props.closedColumns, ...props.columns, ...(props.when ? [props.when] : [])]
    .map((column) => `cell-${column.key}`)
    .filter((name) => slots[name]),
)

const whenColumn = computed(() => props.when ?? (props.undated ? CREATED : DATES))
const tables = computed(() => [
  {
    key: 'current',
    title: `Current ${props.noun}`,
    icon: ['fad', 'clipboard-list'] as [IconPrefix, string],
    rows: props.records.filter((record) => record.status !== 'closed'),
    columns: [NAME, STATUS, ...props.columns, whenColumn.value, ACTIONS],
    empty: `No current ${props.noun}`,
    hint: `Press ${props.newLabel} to add one.`,
  },
  {
    key: 'closed',
    title: `Closed ${props.noun}`,
    icon: ['fad', 'lock'] as [IconPrefix, string],
    rows: props.records.filter((record) => record.status === 'closed'),
    columns: [NAME, ...props.closedColumns, ...props.columns, whenColumn.value, ACTIONS],
    empty: `No closed ${props.noun} yet`,
    hint: undefined,
  },
])

function copyLink(): void {
  if (props.page) {
    ui.copyToClipboard(window.location.origin + router.resolve(props.page).href, 'Link copied')
  }
}
</script>

<template>
  <ManagerView :title="title" :icon="icon">
    <template #actions>
      <KitButton
        v-if="page"
        size="small"
        :title="`Copy the link to the public ${noun} page`"
        @click="copyLink"
      >
        <template #icon><font-awesome-icon :icon="['fas', 'link']" /></template>
        Copy Link
      </KitButton>
      <slot name="tools" />
      <KitButton size="small" variant="success" @click="emit('new')">
        <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template>
        {{ newLabel }}
      </KitButton>
    </template>
    <template v-if="records.length" #toolbar>
      <SearchInput v-model="search" :label="`Search ${noun}`" />
    </template>

    <div class="record-list">
      <section v-for="table in tables" :key="table.key" :aria-labelledby="`record-${table.key}`">
        <h3 :id="`record-${table.key}`" class="section-heading">
          <font-awesome-icon :icon="table.icon" /> {{ table.title }}
        </h3>
        <KitDataTable
          :rows="table.rows"
          :columns="table.columns"
          row-key="id"
          :label="table.title"
          :search="search"
          :page-size="10"
          stack-below="54rem"
          :loading="loading"
          :empty-title="table.empty"
          :empty-message="table.hint"
          :no-match-title="`No ${table.key} ${noun} match the search`"
        >
          <template #cell-title="{ row }">
            <div class="record-list__item">
              <template v-if="image">
                <img
                  v-if="image(row)"
                  :src="assetUrl(image(row))"
                  class="record-list__image"
                  alt=""
                  loading="lazy"
                />
                <span v-else class="record-list__image record-list__image--none">
                  <font-awesome-icon :icon="['fad', 'image']" />
                </span>
              </template>
              <div class="record-list__words">
                <button type="button" class="record-open" @click="emit('open', row)">
                  {{ row.title }}
                </button>
                <span class="record-list__note"><slot name="note" :row="row" /></span>
              </div>
            </div>
          </template>
          <template #cell-status="{ row }"><RecordStatus :record="row" /></template>
          <template #cell-dates="{ row }">
            <MomentText :text="windowLabel(row.availableFrom, row.availableTo)" />
          </template>
          <template v-for="name in ownCells" :key="name" #[name]="{ row }">
            <slot :name="name" :row="row" />
          </template>
          <template #cell-actions="{ row }"><slot name="actions" :row="row" /></template>
        </KitDataTable>
      </section>
    </div>
  </ManagerView>
</template>
