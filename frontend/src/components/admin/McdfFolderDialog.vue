<script setup lang="ts">
/**
 * Names a folder of the MCDF Library: a new one (made in OneDrive at once, with its
 * view-only link), or a rename of `folder`, which renames it in OneDrive too. A name the
 * server refuses (taken, or a character OneDrive won't take) is shown beside the field.
 */
import { ref, useTemplateRef, onMounted } from 'vue'
import LoadingSpinner from '@/components/common/LoadingSpinner.vue'
import ModalOverlay from '@/components/common/ModalOverlay.vue'
import FormActions from '@/components/common/ui/FormActions.vue'
import FormField from '@/components/common/ui/FormField.vue'
import type { McdfFolder } from '@/api/client'
import { useMcdfStore } from '@/stores/mcdf'

const props = defineProps<{ folder?: McdfFolder }>()
const emit = defineEmits<{ close: []; made: [folder: McdfFolder] }>()

const mcdf = useMcdfStore()
const name = ref(props.folder?.name ?? '')
const problem = ref('')
const input = useTemplateRef<HTMLInputElement>('input')

/** The characters OneDrive refuses in a name. */
const REFUSED = /["*:<>?/\\|]/

onMounted(() => input.value?.focus())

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
  <ModalOverlay
    centered
    :aria-label="folder ? 'Rename folder' : 'New folder'"
    @close="emit('close')"
  >
    <form novalidate @submit.prevent="save">
      <h3 class="section-heading">{{ folder ? 'Rename Folder' : 'New Folder' }}</h3>
      <FormField
        label="Name"
        required
        html-for="mcdf-folder-name"
        :help="
          folder
            ? 'Renamed in OneDrive too; its links keep working.'
            : 'A character or a project. The folder is made in OneDrive at once.'
        "
      >
        <input
          id="mcdf-folder-name"
          ref="input"
          v-model="name"
          type="text"
          maxlength="100"
          autocomplete="off"
          aria-required="true"
          :aria-invalid="problem ? 'true' : undefined"
          :aria-describedby="problem ? 'mcdf-folder-name-problem' : undefined"
        />
        <p v-if="problem" id="mcdf-folder-name-problem" class="form-question-problem">
          {{ problem }}
        </p>
      </FormField>
      <FormActions>
        <button type="button" class="btn-neutral" @click="emit('close')">Cancel</button>
        <button type="submit" class="btn-confirm" :disabled="mcdf.saving">
          <LoadingSpinner v-if="mcdf.saving" label="Saving..." />
          <template v-else-if="folder">
            <font-awesome-icon :icon="['fas', 'floppy-disk']" /> Rename
          </template>
          <template v-else><font-awesome-icon :icon="['fas', 'plus']" /> Make Folder</template>
        </button>
      </FormActions>
    </form>
  </ModalOverlay>
</template>
