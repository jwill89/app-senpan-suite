<script setup lang="ts">
/** Where a kind of announcement is posted: its name and its channel's Discord webhook. */
import { computed } from 'vue'
import { KitFormField, KitTextField } from '@jwill89/shared-components-vue'
import FormSection from '@/components/common/ui/FormSection.vue'
import RecordForm from '@/components/common/ui/RecordForm.vue'
import WebhookField from './WebhookField.vue'
import { useAnnouncementsStore } from '@/stores/announcements'

const emit = defineEmits<{ saved: []; cancel: [] }>()
const store = useAnnouncementsStore()

const form = computed(() => store.typeForm)
const problems = computed(() => ({
  name: form.value.name.trim() ? '' : 'Give the type a name.',
}))

async function save(): Promise<void> {
  if (await store.saveType()) {
    emit('saved')
  }
}
</script>

<template>
  <RecordForm
    v-slot="{ problems: shown }"
    :title="form.id ? 'Edit Type' : 'New Type'"
    :icon="['fad', 'folder-open']"
    :form="form"
    save-label="Save Type"
    :saving="store.savingType"
    :problems="problems"
    @save="save"
    @cancel="emit('cancel')"
  >
    <FormSection title="Basics">
      <KitFormField v-slot="field" label="Name" required :error="shown.name">
        <KitTextField
          v-bind="field"
          v-model="form.name"
          placeholder="Events Channel"
          autocomplete="off"
        />
      </KitFormField>
      <WebhookField v-model="form.webhookUrl" />
    </FormSection>
  </RecordForm>
</template>
