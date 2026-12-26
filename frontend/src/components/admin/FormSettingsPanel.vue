<script setup lang="ts">
/**
 * A form's settings, in the groups every system's form keeps (docs/admin-ui.md): its title,
 * the description above its questions and the confirmation shown once a response is sent,
 * then when it takes responses and the most it takes. Its status, questions and link are
 * changed elsewhere on its page. Saved together, apart from the questions.
 */
import { nextTick, useTemplateRef } from 'vue'
import {
  KitDatePicker,
  KitFormField,
  KitNumberField,
  KitSaveBar,
  KitTextField,
} from '@jwill89/shared-components-vue'
import MarkdownEditor from '@/components/common/MarkdownEditor.vue'
import FormSection from '@/components/common/ui/FormSection.vue'
import { useFormsStore } from '@/stores/forms'

const forms = useFormsStore()
const fields = useTemplateRef<HTMLDivElement>('fields')

/** Saves the settings, or goes to the first the save refused. */
async function save(): Promise<void> {
  if (!(await forms.saveSettings())) {
    await nextTick()
    fields.value?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }
}
</script>

<template>
  <div v-if="forms.settingsForm" ref="fields" class="record-form">
    <div class="record-form-groups">
      <FormSection title="Basics">
        <KitFormField v-slot="field" label="Title" required :error="forms.settingsProblems.title">
          <KitTextField
            v-bind="field"
            v-model="forms.settingsForm.title"
            :maxlength="200"
            autocomplete="off"
          />
        </KitFormField>
        <div class="form-columns">
          <KitFormField
            v-slot="field"
            label="Description"
            hint="Shown above the questions."
            :error="forms.settingsProblems.description"
            group
          >
            <MarkdownEditor
              v-bind="field"
              v-model="forms.settingsForm.description"
              :limit="10000"
            />
          </KitFormField>
          <KitFormField
            v-slot="field"
            label="Confirmation"
            hint="Shown once a response is sent. Empty: a plain thank-you."
            :error="forms.settingsProblems.confirmation"
            group
          >
            <MarkdownEditor
              v-bind="field"
              v-model="forms.settingsForm.confirmation"
              :limit="5000"
            />
          </KitFormField>
        </div>
      </FormSection>

      <FormSection
        title="Taking Responses"
        description="An open form takes responses between these dates, until it holds the most it takes."
      >
        <div class="form-columns">
          <KitFormField
            v-slot="field"
            label="Opens"
            hint="Empty: as soon as the form is open."
            :error="forms.settingsProblems.availableFrom"
            group
          >
            <KitDatePicker v-bind="field" v-model="forms.settingsForm.availableFrom" time />
          </KitFormField>
          <KitFormField
            v-slot="field"
            label="Closes"
            hint="Empty: open until you close it."
            :error="forms.settingsProblems.availableTo"
            group
          >
            <KitDatePicker v-bind="field" v-model="forms.settingsForm.availableTo" time />
          </KitFormField>
          <KitFormField
            v-slot="field"
            label="Most Responses"
            hint="0 for no limit."
            :error="forms.settingsProblems.maxResponses"
          >
            <KitNumberField
              v-bind="field"
              :model-value="forms.settingsForm.maxResponses"
              :min="0"
              @update:model-value="forms.settingsForm.maxResponses = $event ?? 0"
            />
          </KitFormField>
        </div>
      </FormSection>
    </div>
    <KitSaveBar
      :state="forms.savingSettings ? 'saving' : 'dirty'"
      :dirty-text="forms.settingsDirty ? 'You have unsaved changes.' : 'No changes yet.'"
      save-label="Save Settings"
      discard-label="Discard"
      @save="save"
      @discard="forms.discardSettings()"
    />
  </div>
</template>
