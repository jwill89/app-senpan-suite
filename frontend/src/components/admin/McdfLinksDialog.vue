<script setup lang="ts">
/**
 * One folder's links, in a dialog from its row on the MCDF Library page: its upload
 * links (each with its label, when it was made and last used, the MCDFs it brought, an
 * Accepting Uploads switch, Copy Link and Revoke), New Link, and the folder's view-only
 * link in OneDrive, which staff copy or replace.
 */
import { computed, ref } from 'vue'
import {
  KitAlert,
  KitButton,
  KitDataTable,
  KitDialog,
  KitFormField,
  KitIconButton,
  KitSwitch,
  KitTextField,
  type KitColumn,
} from '@jwill89/shared-components-vue'
import MomentText from '@/components/common/ui/MomentText.vue'
import type { McdfFolder, McdfUploadLink } from '@/api/client'
import { momentLabel } from '@/lib/datetime'
import { useMcdfStore } from '@/stores/mcdf'
import { ACTIONS, momentColumn } from '@/lib/tables'

const props = defineProps<{ folder: McdfFolder }>()
const emit = defineEmits<{ close: [] }>()

const mcdf = useMcdfStore()

const columns: KitColumn<McdfUploadLink>[] = [
  { key: 'label', label: 'Label', sortable: true, rowHeader: true },
  momentColumn('createdAt', 'Made', (l) => l.createdAt),
  {
    ...momentColumn<McdfUploadLink>('lastUsedAt', 'Last used', (l) => l.lastUsedAt),
    text: (l) => momentLabel(l.lastUsedAt) || 'Never',
  },
  { key: 'files', label: 'MCDFs', sortable: true, align: 'end' },
  { key: 'uploadsOpen', label: 'Accepting uploads' },
  ACTIONS,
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
  <KitDialog open width="widest" :title="`Links: ${folder.name}`" @update:open="emit('close')">
    <h3 class="section-heading">Upload Links</h3>
    <p class="text-muted text-sm">
      Whoever holds an upload link can send MCDFs into this folder, and nothing else: they never see
      what is in it. Make one link per person, so each MCDF says whose link brought it.
    </p>
    <KitDataTable
      :rows="folder.links"
      :columns="columns"
      row-key="id"
      label="Upload links"
      stack-below="46rem"
      empty-title="No upload links yet"
    >
      <template #cell-createdAt="{ row }">
        <MomentText :text="momentLabel(row.createdAt)" />
      </template>
      <template #cell-lastUsedAt="{ row }">
        <MomentText :text="momentLabel(row.lastUsedAt) || 'Never'" />
      </template>
      <template #cell-uploadsOpen="{ row }">
        <KitSwitch
          :model-value="row.uploadsOpen"
          :aria-label="`${row.label} accepts uploads`"
          :disabled="mcdf.saving"
          @update:model-value="mcdf.updateLink(row, { uploadsOpen: $event })"
        />
      </template>
      <template #cell-actions="{ row }">
        <div class="record-buttons">
          <KitIconButton
            size="small"
            :label="`Copy ${row.label}'s link`"
            :title="
              row.link ? 'Copy Link' : 'Made under another seal key: revoke it and make a new one'
            "
            :disabled="!row.link"
            @click="mcdf.copyLink(row)"
          >
            <font-awesome-icon :icon="['fas', 'copy']" />
          </KitIconButton>
          <KitIconButton
            variant="danger"
            size="small"
            :label="`Revoke ${row.label}`"
            title="Revoke"
            @click="mcdf.revokeLink(row)"
          >
            <font-awesome-icon :icon="['fas', 'link-slash']" />
          </KitIconButton>
        </div>
      </template>
    </KitDataTable>

    <form class="mt-16" novalidate @submit.prevent="makeLink">
      <KitFormField
        v-slot="field"
        label="New link's label"
        required
        :error="labelProblem"
        :hint="
          labelTaken
            ? 'Another link has this label: it can, but the two will read alike.'
            : 'Who it is for, kept with each MCDF it brings.'
        "
      >
        <KitTextField v-bind="field" v-model="label" maxlength="100" autocomplete="off" />
      </KitFormField>
      <div class="form-actions form-actions--start">
        <KitButton type="submit" variant="success" size="small" :loading="mcdf.saving">
          <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template> New Link
        </KitButton>
      </div>
    </form>
    <KitFormField
      v-if="made?.link"
      id="mcdf-link-made"
      v-slot="field"
      :label="`${made.label}'s link`"
    >
      <KitTextField v-bind="field" :model-value="made.link" readonly @focus="selectAll"
        ><template #button
          ><KitButton @click="mcdf.copyLink(made)">
            <template #icon><font-awesome-icon :icon="['fas', 'copy']" /></template> Copy
          </KitButton></template
        ></KitTextField
      >
    </KitFormField>

    <h3 class="section-heading mt-20">Folder Link</h3>
    <p class="text-muted text-sm">
      The folder's view-only link opens it in OneDrive, outside the app: anyone holding it can view
      and download every MCDF and screenshot in it. Keep it among staff, and make a new one if it is
      passed on.
    </p>
    <KitAlert v-if="folder.shareMissing" tone="warning">
      The daily check found this folder's link removed in OneDrive. Make a new one.
    </KitAlert>
    <KitFormField v-if="folder.shareLink" id="mcdf-folder-link" v-slot="field" label="Folder link">
      <KitTextField v-bind="field" :model-value="folder.shareLink" readonly @focus="selectAll"
        ><template #button
          ><KitButton @click="mcdf.copyShareLink(folder)">
            <template #icon><font-awesome-icon :icon="['fas', 'copy']" /></template> Copy
          </KitButton></template
        ></KitTextField
      >
    </KitFormField>
    <div>
      <KitButton size="small" :disabled="!mcdf.available" @click="mcdf.makeShareLink(folder)">
        <template #icon><font-awesome-icon :icon="['fas', 'link']" /></template>
        {{ folder.shareLink ? 'New Folder Link' : 'Make Folder Link' }}
      </KitButton>
    </div>
    <template #footer><KitButton @click="emit('close')">Close</KitButton></template>
  </KitDialog>
</template>
