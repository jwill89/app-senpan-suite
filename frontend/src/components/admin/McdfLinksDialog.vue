<script setup lang="ts">
/**
 * One folder's links, in a dialog from its row on the MCDF Library page: its upload
 * links (each with its label, when it was made and last used, the MCDFs it brought, an
 * Accepting Uploads switch, Copy Link and Revoke), New Link, and the folder's view-only
 * link in OneDrive, which staff copy or replace.
 */
import { computed, ref } from 'vue'
import LoadingSpinner from '@/components/common/LoadingSpinner.vue'
import ModalOverlay from '@/components/common/ModalOverlay.vue'
import DataTable, { type DataColumn } from '@/components/common/ui/DataTable.vue'
import EmptyState from '@/components/common/ui/EmptyState.vue'
import FormActions from '@/components/common/ui/FormActions.vue'
import FormField from '@/components/common/ui/FormField.vue'
import type { McdfFolder, McdfUploadLink } from '@/api/client'
import { formatServerTimestamp } from '@/lib/datetime'
import { useMcdfStore } from '@/stores/mcdf'

const props = defineProps<{ folder: McdfFolder }>()
const emit = defineEmits<{ close: [] }>()

const mcdf = useMcdfStore()

const columns: DataColumn[] = [
  { key: 'label', label: 'Label', sortable: true },
  { key: 'createdAt', label: 'Made', sortable: true },
  { key: 'lastUsedAt', label: 'Last used', sortable: true },
  { key: 'files', label: 'MCDFs', sortable: true, align: 'right' },
  { key: 'uploadsOpen', label: 'Accepting uploads' },
  { key: 'actions', label: '', align: 'right' },
]

const label = ref('')
const labelProblem = ref('')
/** The link just made, shown to copy. */
const made = ref<McdfUploadLink | null>(null)

const labelTaken = computed(() =>
  props.folder.links.some((l) => l.label.toLowerCase() === label.value.trim().toLowerCase()),
)

async function makeLink(): Promise<void> {
  const text = label.value.trim()
  if (!text) {
    labelProblem.value = 'Give the link a label, such as who it is for.'
    return
  }
  labelProblem.value = ''
  const out = await mcdf.createLink(props.folder.id, text)
  if ('problem' in out) {
    labelProblem.value = out.problem
    return
  }
  made.value = out
  label.value = ''
}

function selectAll(e: FocusEvent): void {
  ;(e.target as HTMLInputElement).select()
}
</script>

<template>
  <ModalOverlay
    :aria-label="`Links of ${folder.name}`"
    :box-style="{ maxWidth: '920px', width: '95vw' }"
    @close="emit('close')"
  >
    <h3 class="section-heading">
      <font-awesome-icon :icon="['fad', 'link']" /> Links: {{ folder.name }}
    </h3>

    <h4 class="section-heading">Upload Links</h4>
    <p class="text-muted text-sm">
      Whoever holds an upload link can send MCDFs into this folder, and nothing else: they never see
      what is in it. Make one link per person, so each MCDF says whose link brought it.
    </p>
    <DataTable :columns="columns" :rows="folder.links" row-key="id">
      <template #cell-createdAt="{ row }">
        <span class="text-sm">{{ formatServerTimestamp(row.createdAt) }}</span>
      </template>
      <template #cell-lastUsedAt="{ row }">
        <span class="text-sm">{{
          row.lastUsedAt ? formatServerTimestamp(row.lastUsedAt) : 'Never'
        }}</span>
      </template>
      <template #cell-uploadsOpen="{ row }">
        <button
          type="button"
          class="switch"
          role="switch"
          :class="{ 'is-on': row.uploadsOpen }"
          :aria-checked="row.uploadsOpen"
          :aria-label="`${row.label} accepts uploads`"
          :disabled="mcdf.saving"
          @click="mcdf.updateLink(row, { uploadsOpen: !row.uploadsOpen })"
        >
          <span class="switch-knob"></span>
        </button>
      </template>
      <template #cell-actions="{ row }">
        <div class="row-actions">
          <button
            type="button"
            class="btn-view btn-sm"
            :aria-label="`Copy ${row.label}'s link`"
            :title="
              row.link ? 'Copy Link' : 'Made under another seal key: revoke it and make a new one'
            "
            :disabled="!row.link"
            @click="mcdf.copyLink(row)"
          >
            <font-awesome-icon :icon="['fas', 'copy']" />
          </button>
          <button
            type="button"
            class="btn-danger btn-sm"
            :aria-label="`Revoke ${row.label}`"
            title="Revoke"
            @click="mcdf.revokeLink(row)"
          >
            <font-awesome-icon :icon="['fas', 'link-slash']" />
          </button>
        </div>
      </template>
      <template #empty>
        <EmptyState text="No upload links yet." />
      </template>
    </DataTable>

    <form class="mt-16" novalidate @submit.prevent="makeLink">
      <FormField
        label="New link's label"
        html-for="mcdf-link-label"
        :help="
          labelTaken
            ? 'Another link has this label: it can, but the two will read alike.'
            : 'Who it is for, kept with each MCDF it brings.'
        "
      >
        <input
          id="mcdf-link-label"
          v-model="label"
          type="text"
          maxlength="100"
          autocomplete="off"
          :aria-invalid="labelProblem ? 'true' : undefined"
          :aria-describedby="labelProblem ? 'mcdf-link-label-problem' : undefined"
        />
        <p v-if="labelProblem" id="mcdf-link-label-problem" class="form-question-problem">
          {{ labelProblem }}
        </p>
      </FormField>
      <FormActions align="start">
        <button type="submit" class="btn-confirm btn-sm" :disabled="mcdf.saving">
          <LoadingSpinner v-if="mcdf.saving" label="Making..." />
          <template v-else><font-awesome-icon :icon="['fas', 'plus']" /> New Link</template>
        </button>
      </FormActions>
    </form>
    <FormField v-if="made?.link" :label="`${made.label}'s link`" html-for="mcdf-link-made">
      <div class="copy-field">
        <input
          id="mcdf-link-made"
          class="copy-field-input"
          :value="made.link"
          readonly
          @focus="selectAll"
        />
        <button type="button" class="btn-view" @click="mcdf.copyLink(made)">
          <font-awesome-icon :icon="['fas', 'copy']" /> Copy
        </button>
      </div>
    </FormField>

    <h4 class="section-heading mt-20">Folder Link</h4>
    <p class="text-muted text-sm">
      The folder's view-only link opens it in OneDrive, outside the app: anyone holding it can view
      and download every MCDF and screenshot in it. Keep it among staff, and make a new one if it is
      passed on.
    </p>
    <p v-if="folder.shareMissing" class="form-alert form-alert-warning">
      <font-awesome-icon :icon="['fas', 'triangle-exclamation']" class="form-alert-icon" />
      <span>The daily check found this folder's link removed in OneDrive. Make a new one.</span>
    </p>
    <FormField v-if="folder.shareLink" label="Folder link" html-for="mcdf-folder-link">
      <div class="copy-field">
        <input
          id="mcdf-folder-link"
          class="copy-field-input"
          :value="folder.shareLink"
          readonly
          @focus="selectAll"
        />
        <button type="button" class="btn-view" @click="mcdf.copyShareLink(folder)">
          <font-awesome-icon :icon="['fas', 'copy']" /> Copy
        </button>
      </div>
    </FormField>
    <FormActions align="between">
      <button
        type="button"
        class="btn-action btn-sm"
        :disabled="!mcdf.available"
        @click="mcdf.makeShareLink(folder)"
      >
        <font-awesome-icon :icon="['fas', 'link']" />
        {{ folder.shareLink ? 'New Folder Link' : 'Make Folder Link' }}
      </button>
      <button type="button" class="btn-neutral" @click="emit('close')">Close</button>
    </FormActions>
  </ModalOverlay>
</template>
