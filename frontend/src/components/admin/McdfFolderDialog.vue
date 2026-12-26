<script setup lang="ts">
/**
 * Names a folder of the MCDF Library: a new one (made in OneDrive at once, with its
 * view-only link), or a rename of `folder`, which renames it in OneDrive too. A name the
 * server refuses (taken, or a character OneDrive won't take) is shown beside the field.
 */
import { ref } from 'vue'
import { KitDialog, KitFormField, KitTextField } from '@jwill89/shared-components-vue'
import type { McdfFolder } from '@/api/client'
import { useMcdfStore } from '@/stores/mcdf'

const props = defineProps<{ folder?: McdfFolder }>()
const emit = defineEmits<{ close: []; made: [folder: McdfFolder] }>()

const mcdf = useMcdfStore()
const name = ref(props.folder?.name ?? '')
const problem = ref('')

/** The characters OneDrive refuses in a name. */
const REFUSED = /["*:<>?/\\|]/

async function save(): Promise<void> {
  const text = name.value.trim()
  if (!text) {
    problem.value = 'Give the folder a name.'
    return
  }
  if (REFUSED.test(text)) {
    problem.value = 'OneDrive takes no " * : < > ? / \\ | in a name.'
    return
  }
  problem.value = ''
  if (props.folder) {
    if (text === props.folder.name) {
      emit('close')
      return
    }
    problem.value = await mcdf.renameFolder(props.folder.id, text)
    if (!problem.value) {
      emit('close')
    }
    return
  }
  const out = await mcdf.createFolder(text)
  if ('problem' in out) {
    problem.value = out.problem
    return
  }
  emit('made', out)
}
</script>

<template>
  <KitDialog
    open
    width="narrow"
    :title="folder ? 'Rename Folder' : 'New Folder'"
    :submit-label="folder ? 'Rename' : 'Make Folder'"
    :busy="mcdf.saving"
    @submit="save"
    @update:open="emit('close')"
  >
    <KitFormField
      v-slot="field"
      label="Name"
      required
      :error="problem"
      :hint="
        folder
          ? 'Renamed in OneDrive too; its links keep working.'
          : 'A character or a project. The folder is made in OneDrive at once.'
      "
    >
      <KitTextField v-bind="field" v-model="name" maxlength="100" autocomplete="off" />
    </KitFormField>
  </KitDialog>
</template>
