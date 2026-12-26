<script setup lang="ts">
/** A Discord role an announcement can tag: what it is called here, and its ID there. */
import { computed } from 'vue'
import { KitFormField, KitTextField } from '@jwill89/shared-components-vue'
import FormSection from '@/components/common/ui/FormSection.vue'
import RecordForm from '@/components/common/ui/RecordForm.vue'
import { useAnnouncementsStore } from '@/stores/announcements'

const emit = defineEmits<{ saved: []; cancel: [] }>()
const store = useAnnouncementsStore()

const form = computed(() => store.roleForm)
const problems = computed(() => ({
  name: form.value.name.trim() ? '' : 'Give the role a name.',
  roleId: /^\d+$/.test(form.value.roleId.trim()) ? '' : 'Give its Discord ID, digits only.',
}))

async function save(): Promise<void> {
  if (await store.saveRole()) {
    emit('saved')
  }
}
</script>

<template>
  <RecordForm
    v-slot="{ problems: shown }"
    :title="form.id ? 'Edit Role' : 'New Role'"
    :icon="['fad', 'at']"
    :form="form"
    save-label="Save Role"
    :saving="store.savingRole"
    :problems="problems"
    @save="save"
    @cancel="emit('cancel')"
  >
    <FormSection title="Basics">
      <div class="form-columns">
        <KitFormField v-slot="field" label="Name" required :error="shown.name">
          <KitTextField
            v-bind="field"
            v-model="form.name"
            placeholder="Event Crew"
            autocomplete="off"
          />
        </KitFormField>
        <KitFormField
          v-slot="field"
          label="Discord Role ID"
          required
          hint="In Discord, with Developer Mode on: right-click the role, Copy Role ID."
          :error="shown.roleId"
        >
          <KitTextField
            v-bind="field"
            v-model="form.roleId"
            inputmode="numeric"
            placeholder="123456789012345678"
            autocomplete="off"
          />
        </KitFormField>
      </div>
    </FormSection>
  </RecordForm>
</template>
