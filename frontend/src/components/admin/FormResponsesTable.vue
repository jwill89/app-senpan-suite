<script setup lang="ts">
/**
 * A form's responses: Submitted, then a column per question in the form's current
 * order, each answer read against the revision it answered (the server's reading, the
 * one the exports use too). Questions since removed are columns of their own, marked
 * "(removed)", behind a switch. A row opens the whole response, section by section.
 *
 * Search, paging, select boxes for Delete Selected, Delete All, and the two exports.
 */
import { computed, onMounted, ref, watch } from 'vue'
import LoadingSpinner from '@/components/common/LoadingSpinner.vue'
import ModalOverlay from '@/components/common/ModalOverlay.vue'
import DataTable, {
  type DataColumn,
  type DataTableView,
} from '@/components/common/ui/DataTable.vue'
import DataTableToolbar from '@/components/common/ui/DataTableToolbar.vue'
import EmptyState from '@/components/common/ui/EmptyState.vue'
import PaginationBar from '@/components/common/ui/PaginationBar.vue'
import SearchInput from '@/components/common/ui/SearchInput.vue'
import type { FormResponseColumn } from '@/api/client'
import { formatServerTimestamp } from '@/lib/datetime'
import { useFormsStore } from '@/stores/forms'

/** A response as a table row: its answers under `c_<key>`, so no key can clash. */
type Row = Record<string, string | number> & { id: number; submittedAt: string; revision: number }

const forms = useFormsStore()

const search = ref('')
const page = ref(1)
const view = ref<DataTableView>({ total: 0, totalPages: 1, facets: {} })
const selected = ref<(string | number)[]>([])
const showRemoved = ref(false)
const viewing = ref<Row | null>(null)

const allColumns = computed<FormResponseColumn[]>(() => forms.responses?.columns ?? [])
const hasRemoved = computed(() => allColumns.value.some((c) => c.removed))
const shownColumns = computed(() => allColumns.value.filter((c) => showRemoved.value || !c.removed))
const cellKey = (key: string): string => `c_${key}`
const columnLabel = (c: FormResponseColumn): string =>
  c.removed ? `(removed) ${c.label}` : c.label

const columns = computed<DataColumn[]>(() => [
  { key: 'submittedAt', label: 'Submitted', sortable: true },
  ...shownColumns.value.map((c) => ({
    key: cellKey(c.key),
    label: columnLabel(c),
    sortable: true,
  })),
  { key: 'actions', label: '', align: 'right', noExport: true },
])

const rows = computed<Row[]>(() =>
  (forms.responses?.responses ?? []).map((r) => {
    const row: Row = { id: r.id, submittedAt: r.submittedAt, revision: r.revision }
    for (const c of allColumns.value) {
      row[cellKey(c.key)] = r.cells[c.key] ?? ''
    }
    return row
  }),
)

/** Searches the answers shown and when each was sent. */
function matches(row: Row, q: string): boolean {
  return [
    formatServerTimestamp(row.submittedAt),
    ...shownColumns.value.map((c) => row[cellKey(c.key)]),
  ].some((v) =>
    String(v ?? '')
      .toLowerCase()
      .includes(q),
  )
}

/** The response being viewed, by section: each question it was asked and its answer. */
const viewedSections = computed(() => {
  const row = viewing.value
  if (!row) {
    return []
  }
  const out: { title: string; answers: { key: string; label: string; answer: string }[] }[] = []
  for (const c of allColumns.value) {
    const answer = String(row[cellKey(c.key)] ?? '')
    if (c.removed && !answer) {
      continue
    }
    let section = out.find((s) => s.title === c.section)
    if (!section) {
      section = { title: c.section, answers: [] }
      out.push(section)
    }
    section.answers.push({ key: c.key, label: columnLabel(c), answer })
  }
  return out
})

onMounted(() => {
  if (forms.selected && forms.responsesFor !== forms.selected.id) {
    void forms.loadResponses()
  }
})

// Selected rows that are no longer there (deleted, here or elsewhere) are let go.
watch(rows, (list) => {
  const ids = new Set(list.map((r) => r.id))
  selected.value = selected.value.filter((id) => ids.has(Number(id)))
})

async function deleteSelected(): Promise<void> {
  if (await forms.deleteResponses(selected.value.map(Number))) {
    selected.value = []
  }
}

async function deleteOne(row: Row): Promise<void> {
  if (await forms.deleteResponses([row.id])) {
    viewing.value = null
  }
}
</script>

<template>
  <div class="form-responses">
    <LoadingSpinner
      v-if="forms.responsesLoading && !forms.responses"
      block
      label="Loading responses..."
    />
    <template v-else>
      <DataTableToolbar :count="view.total" :total="rows.length" noun="response">
        <template #search>
          <SearchInput
            v-model="search"
            placeholder="Search responses..."
            aria-label="Search responses"
          />
        </template>
        <template #filters>
          <label v-if="hasRemoved" class="checkbox-inline">
            <input v-model="showRemoved" type="checkbox" />
            Show removed questions
          </label>
        </template>
        <template #actions>
          <button
            type="button"
            class="btn-view btn-sm"
            :disabled="!rows.length || !!forms.exporting"
            @click="forms.exportResponses('csv')"
          >
            <LoadingSpinner v-if="forms.exporting === 'csv'" label="Exporting..." />
            <template v-else><font-awesome-icon :icon="['fas', 'file-csv']" /> Export CSV</template>
          </button>
          <button
            type="button"
            class="btn-view btn-sm"
            :disabled="!rows.length || !!forms.exporting"
            @click="forms.exportResponses('xlsx')"
          >
            <LoadingSpinner v-if="forms.exporting === 'xlsx'" label="Exporting..." />
            <template v-else>
              <font-awesome-icon :icon="['fas', 'file-excel']" /> Export Excel
            </template>
          </button>
          <button
            type="button"
            class="btn-danger btn-sm"
            :disabled="!selected.length"
            @click="deleteSelected"
          >
            <font-awesome-icon :icon="['fas', 'trash']" /> Delete Selected
            <template v-if="selected.length">({{ selected.length }})</template>
          </button>
          <button
            type="button"
            class="btn-danger btn-sm"
            :disabled="!rows.length"
            @click="forms.deleteAllResponses()"
          >
            <font-awesome-icon :icon="['fas', 'trash']" /> Delete All
          </button>
        </template>
      </DataTableToolbar>

      <DataTable
        v-if="rows.length"
        v-model:page="page"
        v-model:selected="selected"
        :columns="columns"
        :rows="rows"
        row-key="id"
        :filter="search"
        :filter-fn="matches"
        :page-size="25"
        :default-sort="{ key: 'submittedAt', dir: 'desc' }"
        selectable
        @update:view="view = $event"
      >
        <template #cell-submittedAt="{ row }">
          <span class="nowrap">{{ formatServerTimestamp(row.submittedAt) }}</span>
        </template>
        <template #cell-actions="{ row }">
          <div class="row-actions">
            <button
              type="button"
              class="btn-view btn-sm"
              aria-label="View this response"
              title="View"
              @click="viewing = row"
            >
              <font-awesome-icon :icon="['fas', 'eye']" />
            </button>
          </div>
        </template>
        <template #empty>
          <EmptyState text="No responses match your search." />
        </template>
      </DataTable>
      <EmptyState v-else :icon="['fad', 'clipboard-list']" text="No responses yet." />
      <PaginationBar
        v-if="view.totalPages > 1"
        class="mt-12"
        :page="page"
        :total-pages="view.totalPages"
        @go="(p: number) => (page = p)"
      />
    </template>

    <ModalOverlay
      v-if="viewing"
      aria-label="A response"
      :box-style="{ maxWidth: '760px' }"
      @close="viewing = null"
    >
      <div class="sub-page-header">
        <h3>Response sent {{ formatServerTimestamp(viewing.submittedAt) }}</h3>
        <button type="button" class="btn-neutral btn-sm" @click="viewing = null">Close</button>
      </div>
      <p class="text-muted text-sm">Answered revision {{ viewing.revision }} of the questions.</p>
      <section v-for="s in viewedSections" :key="s.title" class="form-response-section">
        <h4 class="section-heading">{{ s.title }}</h4>
        <dl class="form-response-answers">
          <template v-for="a in s.answers" :key="a.key">
            <dt>{{ a.label }}</dt>
            <dd>
              <template v-if="a.answer">{{ a.answer }}</template>
              <span v-else class="text-muted">No answer</span>
            </dd>
          </template>
        </dl>
      </section>
      <div class="form-actions">
        <button type="button" class="btn-danger btn-sm" @click="deleteOne(viewing)">
          <font-awesome-icon :icon="['fas', 'trash']" /> Delete Response
        </button>
      </div>
    </ModalOverlay>
  </div>
</template>
