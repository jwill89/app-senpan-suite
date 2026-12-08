<script setup lang="ts">
/**
 * Admin Forms manager (Atelier Yao -> Forms), in the manager model the Raffles page
 * uses:
 *
 *   - list: "Current Forms" (open and draft) as cards with their status, responses
 *     and window, then a searchable, paginated "Closed Forms" table with View, Copy
 *     and Delete. New Form asks only the title, then opens the form.
 *   - a form's page: its link (Copy Link, New Link, Remove Link), Open or Close,
 *     Duplicate and Delete, then a switch between its Questions (the builder), its
 *     Responses and its Settings.
 *
 * Unsaved questions or settings are marked, and leaving the form - Back, another
 * page, or the browser tab - asks first. State and actions are the forms store's.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import LoadingSpinner from '@/components/common/LoadingSpinner.vue'
import ModalOverlay from '@/components/common/ModalOverlay.vue'
import AdminPanel from '@/components/common/ui/AdminPanel.vue'
import DataTable, {
  type DataColumn,
  type DataTableView,
} from '@/components/common/ui/DataTable.vue'
import DataTableToolbar from '@/components/common/ui/DataTableToolbar.vue'
import EmptyState from '@/components/common/ui/EmptyState.vue'
import FormActions from '@/components/common/ui/FormActions.vue'
import FormField from '@/components/common/ui/FormField.vue'
import ManagerView from '@/components/common/ui/ManagerView.vue'
import PaginationBar from '@/components/common/ui/PaginationBar.vue'
import SearchInput from '@/components/common/ui/SearchInput.vue'
import SubPageHeader from '@/components/common/ui/SubPageHeader.vue'
import FormBuilderCanvas from './FormBuilderCanvas.vue'
import FormResponsesTable from './FormResponsesTable.vue'
import FormSettingsPanel from './FormSettingsPanel.vue'
import type { Form } from '@/api/client'
import { windowLabel } from '@/lib/datetime'
import { formStatusLabel, responsesLabel, useFormsStore } from '@/stores/forms'
import { useUiStore } from '@/stores/ui'

const forms = useFormsStore()
const ui = useUiStore()

type View = 'questions' | 'responses' | 'settings'
const VIEWS: { value: View; label: string }[] = [
  { value: 'questions', label: 'Questions' },
  { value: 'responses', label: 'Responses' },
  { value: 'settings', label: 'Settings' },
]
const view = ref<View>('questions')

/** A view's button: the responses with their count. */
function viewLabel(v: View): string {
  const label = VIEWS.find((x) => x.value === v)?.label ?? v
  return v === 'responses' ? `${label} (${String(forms.selected?.responses ?? 0)})` : label
}

/** Whether a view holds changes not saved yet. */
function viewDirty(v: View): boolean {
  return (v === 'questions' && forms.questionsDirty) || (v === 'settings' && forms.settingsDirty)
}

const form = computed(() => forms.selected)
/** On a form's page while it is open or opening. */
const onForm = computed(() => !!forms.selected || forms.detailLoading)

// A different form opens on its questions.
watch(
  () => forms.selected?.id,
  (id, was) => {
    if (id !== was) {
      view.value = 'questions'
    }
  },
)

// -- The list ------------------------------------------------------------------------
const closedColumns: DataColumn[] = [
  { key: 'title', label: 'Title', sortable: true },
  { key: 'responses', label: 'Responses', align: 'right', sortable: true },
  { key: 'window', label: 'Window' },
  { key: 'actions', label: '', align: 'right', noExport: true },
]
const closedSearch = ref('')
const closedPage = ref(1)
const closedView = ref<DataTableView>({ total: 0, totalPages: 1, facets: {} })
const closedMatches = (f: Form, q: string): boolean => f.title.toLowerCase().includes(q)

function statusBadge(f: Pick<Form, 'status' | 'refusal'>): string {
  if (f.status === 'closed') {
    return 'badge--muted'
  }
  if (f.status === 'draft') {
    return 'badge--accent'
  }
  return f.refusal ? 'badge--warning' : 'badge--success'
}

// -- New Form --------------------------------------------------------------------------
const naming = ref(false)
const newTitle = ref('')

function openNew(): void {
  newTitle.value = ''
  naming.value = true
}

async function create(): Promise<void> {
  if (await forms.createForm(newTitle.value)) {
    naming.value = false
  }
}

// -- Leaving with unsaved changes -------------------------------------------------------
async function mayLeave(): Promise<boolean> {
  return (
    !forms.dirty ||
    ui.confirm('Leave this form? Its unsaved questions and settings are lost.', {
      title: 'Unsaved changes',
      confirmText: 'Leave',
    })
  )
}

async function backToList(): Promise<void> {
  if (await mayLeave()) {
    forms.closeForm()
  }
}

onBeforeRouteLeave(async () => {
  if (!(await mayLeave())) {
    return false
  }
  return true
})

function onBeforeUnload(e: BeforeUnloadEvent): void {
  if (forms.dirty) {
    e.preventDefault()
  }
}
onMounted(() => window.addEventListener('beforeunload', onBeforeUnload))
onBeforeUnmount(() => window.removeEventListener('beforeunload', onBeforeUnload))

// -- A form's actions ---------------------------------------------------------------------
async function openForm(f: Form): Promise<void> {
  await forms.openForm(f.id)
}

async function duplicate(id: number): Promise<void> {
  if (await mayLeave()) {
    await forms.duplicateForm(id)
  }
}

/** The status change the form's page offers, as its button says it. */
const statusAction = computed(() => {
  switch (form.value?.status) {
    case 'open':
      return { to: 'closed' as const, label: 'Close', icon: 'lock', title: 'Stop taking responses' }
    case 'closed':
      return {
        to: 'open' as const,
        label: 'Reopen',
        icon: 'lock-open',
        title: 'Take responses again',
      }
    default:
      return {
        to: 'open' as const,
        label: 'Open',
        icon: 'lock-open',
        title: 'Start taking responses',
      }
  }
})
</script>

<template>
  <div class="tab-body">
    <!-- -- A form's page --------------------------------------------------------------- -->
    <AdminPanel v-if="onForm">
      <LoadingSpinner v-if="!form" block label="Loading the form..." />
      <template v-else>
        <SubPageHeader @back="backToList">
          {{ form.title }}
          <span :class="['badge', statusBadge(form)]">{{ formStatusLabel(form) }}</span>
          <span v-if="forms.dirty" class="badge badge--warning">Unsaved changes</span>
        </SubPageHeader>

        <div class="flex-toolbar flex-end mb-16">
          <button
            type="button"
            class="btn-caution btn-sm"
            :title="statusAction.title"
            @click="forms.setStatus(statusAction.to)"
          >
            <font-awesome-icon :icon="['fas', statusAction.icon]" /> {{ statusAction.label }}
          </button>
          <button
            type="button"
            class="btn-view btn-sm"
            title="Make a draft copy of this form, without its responses or link"
            @click="duplicate(form.id)"
          >
            <font-awesome-icon :icon="['fas', 'copy']" /> Duplicate
          </button>
          <button type="button" class="btn-danger btn-sm" @click="forms.deleteForm(form)">
            <font-awesome-icon :icon="['fas', 'trash']" /> Delete
          </button>
        </div>

        <ul class="stack mb-16">
          <li class="stack-row">
            <span class="stack-label">Responses</span>
            {{ responsesLabel(form) }}
          </li>
          <li class="stack-row">
            <span class="stack-label">Window</span>
            {{ windowLabel(form.availableFrom, form.availableTo) }}
          </li>
        </ul>

        <!-- The link: copied again whenever, replaced, or taken away -->
        <div class="subpanel mb-16">
          <FormField v-if="form.link" label="Link" html-for="form-link">
            <div class="copy-field">
              <input
                id="form-link"
                class="copy-field-input"
                :value="form.link"
                readonly
                @focus="($event.target as HTMLInputElement).select()"
              />
              <button type="button" class="btn-view btn-sm" @click="forms.copyLink()">
                <font-awesome-icon :icon="['fas', 'copy']" /> Copy Link
              </button>
            </div>
          </FormField>
          <p v-else class="text-muted m-0 mb-12">
            No link yet. Whoever opens its link can answer the form while it is open; make one to
            share it.
          </p>
          <div class="flex-toolbar flex-toolbar--tight mt-12">
            <button type="button" class="btn-action btn-sm" @click="forms.makeLink()">
              <font-awesome-icon :icon="['fas', 'link']" />
              {{ form.hasLink ? 'New Link' : 'Make Link' }}
            </button>
            <button
              v-if="form.hasLink"
              type="button"
              class="btn-caution btn-sm"
              @click="forms.deleteLink()"
            >
              <font-awesome-icon :icon="['fas', 'link-slash']" /> Remove Link
            </button>
          </div>
        </div>

        <div class="toggle-group mb-16" role="group" aria-label="Show">
          <button
            v-for="v in VIEWS"
            :key="v.value"
            type="button"
            class="toggle-btn"
            :class="{ 'is-active': view === v.value }"
            :aria-pressed="view === v.value"
            @click="view = v.value"
          >
            {{ viewLabel(v.value) }}<span v-if="viewDirty(v.value)" aria-hidden="true"> *</span
            ><span v-if="viewDirty(v.value)" class="sr-only"> (unsaved changes)</span>
          </button>
        </div>

        <FormBuilderCanvas v-if="view === 'questions'" />
        <FormResponsesTable v-else-if="view === 'responses'" />
        <FormSettingsPanel v-else />
      </template>
    </AdminPanel>

    <!-- -- The list ------------------------------------------------------------------ -->
    <ManagerView v-else title="Forms" :icon="['fad', 'list-check']">
      <template #actions>
        <button type="button" class="btn-confirm btn-sm" @click="openNew">
          <font-awesome-icon :icon="['fas', 'plus']" /> New Form
        </button>
      </template>

      <LoadingSpinner
        v-if="forms.formsLoading && forms.forms.length === 0"
        block
        label="Loading forms..."
      />
      <template v-else>
        <h4 class="section-heading">
          <font-awesome-icon :icon="['fad', 'clipboard-list']" /> Current Forms
        </h4>
        <div v-if="forms.openForms.length" class="card-grid">
          <div
            v-for="f in forms.openForms"
            :key="f.id"
            class="media-card"
            role="button"
            tabindex="0"
            @click="openForm(f)"
            @keydown.enter="openForm(f)"
            @keydown.space.prevent="openForm(f)"
          >
            <div class="media-card-body">
              <span :class="['badge', statusBadge(f), 'mb-8']">{{ formStatusLabel(f) }}</span>
              <h3>{{ f.title }}</h3>
              <p class="text-sm">{{ responsesLabel(f) }}</p>
              <p class="text-sm text-muted">{{ windowLabel(f.availableFrom, f.availableTo) }}</p>
            </div>
          </div>
        </div>
        <EmptyState v-else text="No current forms." />

        <h4 class="section-heading mt-20">
          <font-awesome-icon :icon="['fad', 'lock']" /> Closed Forms
        </h4>
        <template v-if="forms.closedForms.length">
          <DataTableToolbar
            :count="closedView.total"
            :total="forms.closedForms.length"
            noun="closed form"
          >
            <template #search>
              <SearchInput
                v-model="closedSearch"
                placeholder="Search closed forms..."
                aria-label="Search closed forms"
              />
            </template>
          </DataTableToolbar>
          <DataTable
            v-model:page="closedPage"
            :columns="closedColumns"
            :rows="forms.closedForms"
            row-key="id"
            :filter="closedSearch"
            :filter-fn="closedMatches"
            :page-size="10"
            @update:view="closedView = $event"
          >
            <template #cell-window="{ row }">
              <span class="text-sm">{{ windowLabel(row.availableFrom, row.availableTo) }}</span>
            </template>
            <template #cell-actions="{ row }">
              <div class="row-actions">
                <button
                  type="button"
                  class="btn-view btn-sm"
                  :aria-label="`View ${row.title}`"
                  title="View"
                  @click="openForm(row)"
                >
                  <font-awesome-icon :icon="['fas', 'eye']" />
                </button>
                <button
                  type="button"
                  class="btn-view btn-sm"
                  :aria-label="`Copy ${row.title} to a new form`"
                  title="Copy to a new form"
                  @click="duplicate(row.id)"
                >
                  <font-awesome-icon :icon="['fas', 'copy']" />
                </button>
                <button
                  type="button"
                  class="btn-danger btn-sm"
                  :aria-label="`Delete ${row.title}`"
                  title="Delete"
                  @click="forms.deleteForm(row)"
                >
                  <font-awesome-icon :icon="['fas', 'trash']" />
                </button>
              </div>
            </template>
            <template #empty>
              <EmptyState text="No closed forms match your search." />
            </template>
          </DataTable>
          <PaginationBar
            v-if="closedView.totalPages > 1"
            class="mt-12"
            :page="closedPage"
            :total-pages="closedView.totalPages"
            @go="(p: number) => (closedPage = p)"
          />
        </template>
        <EmptyState v-else text="No closed forms yet." />
      </template>
    </ManagerView>

    <ModalOverlay v-if="naming" centered aria-label="New form" @close="naming = false">
      <form novalidate @submit.prevent="create">
        <h3 class="section-heading">New Form</h3>
        <FormField label="Title" required help="Everything else is set on the form's page.">
          <input v-model="newTitle" type="text" maxlength="200" aria-required="true" />
        </FormField>
        <FormActions>
          <button type="button" class="btn-neutral" @click="naming = false">Cancel</button>
          <button type="submit" class="btn-confirm" :disabled="!newTitle.trim() || forms.creating">
            <LoadingSpinner v-if="forms.creating" label="Making..." />
            <template v-else><font-awesome-icon :icon="['fas', 'plus']" /> Make Form</template>
          </button>
        </FormActions>
      </form>
    </ModalOverlay>
  </div>
</template>
