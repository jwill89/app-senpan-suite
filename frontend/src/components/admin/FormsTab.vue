<script setup lang="ts">
/**
 * Admin Atelier Yao -> Forms, in the layout every system whose items open and close keeps
 * (docs/admin-ui.md), but for one thing: a form's page is where it is edited, so it has no
 * form of its own to open, and New Form asks only its title.
 *
 *   - list: the current forms, drafts among them, and the closed ones, with every action on
 *     its row.
 *   - a form's page: its responses, dates and link, then its Questions (the builder), its
 *     Responses and its Settings, a tab each.
 *
 * Unsaved questions or settings are marked, and leaving the form - Back, another page, or
 * the browser tab - asks first. State and actions are the forms store's.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import {
  KitButton,
  KitDescriptionItem,
  KitDescriptionList,
  KitDialog,
  KitFormField,
  KitLoadingState,
  KitTabs,
  KitTextField,
  type KitColumn,
  type KitTab,
} from '@jwill89/shared-components-vue'
import AdminPanel from '@/components/common/ui/AdminPanel.vue'
import RecordActions from '@/components/common/ui/RecordActions.vue'
import RecordList from '@/components/common/ui/RecordList.vue'
import RecordStatus from '@/components/common/ui/RecordStatus.vue'
import SubPageHeader from '@/components/common/ui/SubPageHeader.vue'
import StatusText from '@/components/common/ui/StatusText.vue'
import FormBuilderCanvas from './FormBuilderCanvas.vue'
import FormResponsesTable from './FormResponsesTable.vue'
import FormSettingsPanel from './FormSettingsPanel.vue'
import type { Form } from '@/api/client'
import { windowLabel } from '@/lib/datetime'
import { responsesLabel, useFormsStore } from '@/stores/forms'
import { useUiStore } from '@/stores/ui'

const forms = useFormsStore()
const ui = useUiStore()

const form = computed(() => forms.selected)
/** On a form's page while it is open or opening. */
const onForm = computed(() => !!forms.selected || forms.detailLoading)

// -- A form's views -------------------------------------------------------------------
type View = 'questions' | 'responses' | 'settings'
const view = ref<View>('questions')

/** The views, a part with changes not saved yet saying so. */
const views = computed<KitTab<View>[]>(() => [
  { key: 'questions', label: forms.questionsDirty ? 'Questions (unsaved)' : 'Questions' },
  { key: 'responses', label: 'Responses', count: form.value?.responses ?? 0 },
  { key: 'settings', label: forms.settingsDirty ? 'Settings (unsaved)' : 'Settings' },
])

// A different form opens on its questions.
watch(
  () => forms.selected?.id,
  (id, was) => {
    if (id !== was) {
      view.value = 'questions'
    }
  },
)

// -- The list ---------------------------------------------------------------------------
const columns: KitColumn<Form>[] = [
  {
    key: 'responses',
    label: 'Responses',
    sortable: true,
    align: 'end',
    text: (f) =>
      f.maxResponses ? `${String(f.responses)} of ${String(f.maxResponses)}` : String(f.responses),
    sortValue: (f) => f.responses,
  },
]

function linkLabel(f: Form): string {
  return f.hasLink ? 'Copy Link' : 'Make Link'
}

// -- New Form -----------------------------------------------------------------------------
const naming = ref(false)
const newTitle = ref('')
const tried = ref(false)

function openNew(): void {
  newTitle.value = ''
  tried.value = false
  naming.value = true
}

async function create(): Promise<void> {
  tried.value = true
  if (newTitle.value.trim() && (await forms.createForm(newTitle.value))) {
    naming.value = false
  }
}

// -- Leaving with unsaved changes ----------------------------------------------------------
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

/** Copies a form into a new draft, which opens. */
async function duplicate(f: Form): Promise<void> {
  if (await mayLeave()) {
    await forms.duplicateForm(f.id)
  }
}
</script>

<template>
  <div class="tab-body">
    <!-- -- A form's page --------------------------------------------------------------- -->
    <AdminPanel v-if="onForm">
      <KitLoadingState v-if="!form" label="Loading the form..." />
      <template v-else>
        <SubPageHeader :title="form.title" @back="backToList">
          <template #status>
            <RecordStatus :record="form" />
            <StatusText v-if="forms.dirty" tone="warning">Unsaved changes</StatusText>
          </template>
        </SubPageHeader>
        <RecordActions
          class="mb-16"
          :record="form"
          :link-label="linkLabel(form)"
          edited-here
          @duplicate="duplicate(form)"
          @link="forms.copyLink(form)"
          @set-closed="forms.setFormClosed(form, $event)"
          @delete="forms.deleteForm(form)"
        />

        <KitDescriptionList class="mb-16">
          <KitDescriptionItem term="Responses">{{ responsesLabel(form) }}</KitDescriptionItem>
          <KitDescriptionItem term="Dates">
            {{ windowLabel(form.availableFrom, form.availableTo) }}
          </KitDescriptionItem>
          <KitDescriptionItem v-if="!form.link" term="Link">
            None yet. Whoever opens its link can answer the form while it is open.
          </KitDescriptionItem>
        </KitDescriptionList>

        <KitFormField
          v-if="form.link"
          v-slot="field"
          class="mb-16 record-link"
          label="Link"
          hint="Whoever opens it can answer the form while it is open. A new one stops this one working."
        >
          <div class="copy-line">
            <KitTextField v-bind="field" :model-value="form.link" readonly />
            <KitButton @click="forms.makeLink(form)">
              <template #icon><font-awesome-icon :icon="['fas', 'link']" /></template>
              New Link
            </KitButton>
            <KitButton variant="warning" @click="forms.deleteLink(form)">
              <template #icon><font-awesome-icon :icon="['fas', 'link-slash']" /></template>
              Remove Link
            </KitButton>
          </div>
        </KitFormField>

        <KitTabs v-model="view" :tabs="views" label="The form's parts">
          <template #questions><FormBuilderCanvas /></template>
          <template #responses><FormResponsesTable /></template>
          <template #settings><FormSettingsPanel /></template>
        </KitTabs>
      </template>
    </AdminPanel>

    <!-- -- The list ------------------------------------------------------------------ -->
    <RecordList
      v-else
      title="Forms"
      :icon="['fad', 'list-check']"
      noun="forms"
      new-label="New Form"
      :records="forms.forms"
      :loading="forms.formsLoading && !forms.forms.length"
      :columns="columns"
      @new="openNew"
      @open="forms.openForm($event.id)"
    >
      <template #actions="{ row }">
        <RecordActions
          row
          :record="row"
          :link-label="linkLabel(row)"
          @edit="forms.openForm(row.id)"
          @duplicate="duplicate(row)"
          @link="forms.copyLink(row)"
          @set-closed="forms.setFormClosed(row, $event)"
          @delete="forms.deleteForm(row)"
        />
      </template>
    </RecordList>

    <KitDialog
      v-model:open="naming"
      title="New Form"
      description="Everything else is set on the form's page."
      submit-label="Make Form"
      :busy="forms.creating"
      @submit="create"
    >
      <KitFormField
        v-slot="field"
        label="Title"
        required
        :error="tried && !newTitle.trim() ? 'Give the form a title.' : undefined"
      >
        <KitTextField v-bind="field" v-model="newTitle" :maxlength="200" autocomplete="off" />
      </KitFormField>
    </KitDialog>
  </div>
</template>
