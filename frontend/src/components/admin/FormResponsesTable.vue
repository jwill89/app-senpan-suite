<script setup lang="ts">
/**
 * A form's responses: Submitted, then a column per question in the form's current
 * order, each answer read against the revision it answered (the server's reading, the
 * one the exports use too). Questions since removed are columns of their own, marked
 * "(removed)", behind a switch. Its date opens the whole response, section by section.
 *
 * Search, paging, select boxes for Delete Selected, Delete All, and the two exports.
 */
import { computed, onMounted, ref, watch } from 'vue'
import {
  KitButton,
  KitCheckbox,
  KitDataTable,
  KitDescriptionItem,
  KitDescriptionList,
  KitDialog,
  type KitColumn,
  type KitSort,
} from '@jwill89/shared-components-vue'
import MomentText from '@/components/common/ui/MomentText.vue'
import type { FormResponseRow, FormResponseColumn } from '@/api/client'
import { momentLabel } from '@/lib/datetime'
import { momentColumn } from '@/lib/tables'
import { useFormsStore } from '@/stores/forms'

const forms = useFormsStore()

const sort = ref<KitSort | null>({ key: 'submittedAt', direction: 'descending' })
const selected = ref<(string | number)[]>([])
const showRemoved = ref(false)
const viewing = ref<FormResponseRow | null>(null)

const rows = computed<FormResponseRow[]>(() => forms.responses?.responses ?? [])
const allColumns = computed<FormResponseColumn[]>(() => forms.responses?.columns ?? [])
const hasRemoved = computed(() => allColumns.value.some((c) => c.removed))
const columnLabel = (c: FormResponseColumn): string =>
  c.removed ? `(removed) ${c.label}` : c.label

/** The questions' columns are keyed apart from the table's own, so no question's key can clash. */
const columns = computed<KitColumn<FormResponseRow>[]>(() => [
  {
    ...momentColumn<FormResponseRow>('submittedAt', 'Submitted', (r) => r.submittedAt),
    rowHeader: true,
  },
  ...allColumns.value
    .filter((c) => showRemoved.value || !c.removed)
    .map((c) => ({
      key: `c_${c.key}`,
      label: columnLabel(c),
      sortable: true,
      text: (r: FormResponseRow) => r.cells[c.key] ?? '',
    })),
])

/** The response being viewed, by section: each question it was asked and its answer. */
const viewedSections = computed(() => {
  const response = viewing.value
  if (!response) {
    return []
  }
  const out: { title: string; answers: { key: string; label: string; answer: string }[] }[] = []
  for (const c of allColumns.value) {
    const answer = response.cells[c.key] ?? ''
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

async function deleteOne(response: FormResponseRow): Promise<void> {
  if (await forms.deleteResponses([response.id])) {
    viewing.value = null
  }
}
</script>

<template>
  <div class="record-sections">
    <section class="form-stack form-responses">
      <div class="form-adds">
        <KitButton
          size="small"
          :disabled="!rows.length || !!forms.exporting"
          @click="forms.exportResponses('csv')"
        >
          <template #icon><font-awesome-icon :icon="['fas', 'file-csv']" /></template>
          {{ forms.exporting === 'csv' ? 'Exporting...' : 'Export CSV' }}
        </KitButton>
        <KitButton
          size="small"
          :disabled="!rows.length || !!forms.exporting"
          @click="forms.exportResponses('xlsx')"
        >
          <template #icon><font-awesome-icon :icon="['fas', 'file-excel']" /></template>
          {{ forms.exporting === 'xlsx' ? 'Exporting...' : 'Export Excel' }}
        </KitButton>
        <KitButton
          size="small"
          variant="danger"
          :disabled="!selected.length"
          @click="deleteSelected"
        >
          <template #icon><font-awesome-icon :icon="['fas', 'trash']" /></template>
          Delete Selected<template v-if="selected.length"> ({{ selected.length }})</template>
        </KitButton>
        <KitButton
          size="small"
          variant="danger"
          :disabled="!rows.length"
          @click="forms.deleteAllResponses()"
        >
          <template #icon><font-awesome-icon :icon="['fas', 'trash']" /></template>
          Delete All
        </KitButton>
        <KitCheckbox v-if="hasRemoved" v-model="showRemoved">Show removed questions</KitCheckbox>
      </div>

      <KitDataTable
        v-model:sort="sort"
        v-model:selected="selected"
        :rows="rows"
        :columns="columns"
        row-key="id"
        label="Responses"
        searchable
        search-label="Search responses"
        selectable
        :row-label="(r) => `the response sent ${momentLabel(r.submittedAt)}`"
        :page-size="25"
        stack-below="40rem"
        :loading="forms.responsesLoading && !forms.responses"
        loading-label="Loading responses..."
        empty-title="No responses yet"
        empty-message="Each one shows here as it is sent."
        no-match-title="No responses match your search"
      >
        <template #cell-submittedAt="{ row }">
          <button type="button" class="record-open" @click="viewing = row">
            <MomentText :text="momentLabel(row.submittedAt)" />
          </button>
        </template>
      </KitDataTable>
    </section>

    <KitDialog
      v-if="viewing"
      open
      width="wide"
      :title="`Response Sent ${momentLabel(viewing.submittedAt)}`"
      :description="`Answered revision ${String(viewing.revision)} of the questions.`"
      @update:open="!$event && (viewing = null)"
    >
      <div class="form-stack">
        <section v-for="s in viewedSections" :key="s.title">
          <h3 class="section-heading">{{ s.title }}</h3>
          <KitDescriptionList>
            <KitDescriptionItem v-for="a in s.answers" :key="a.key" :term="a.label">
              <span v-if="a.answer" class="form-response-answer">{{ a.answer }}</span>
              <span v-else class="text-muted">No answer</span>
            </KitDescriptionItem>
          </KitDescriptionList>
        </section>
      </div>
      <template #footer>
        <KitButton variant="danger" @click="deleteOne(viewing)">
          <template #icon><font-awesome-icon :icon="['fas', 'trash']" /></template>
          Delete Response
        </KitButton>
        <KitButton @click="viewing = null">Close</KitButton>
      </template>
    </KitDialog>
  </div>
</template>
