<script setup lang="ts">
/**
 * A form's settings: its title, the description above its questions, the confirmation
 * shown once a response is sent, when it takes responses, and the most it takes. Its
 * status, questions and link are changed elsewhere on its page. Saved together, apart
 * from the questions.
 */
import LoadingSpinner from '@/components/common/LoadingSpinner.vue'
import MarkdownEditor from '@/components/common/MarkdownEditor.vue'
import FormActions from '@/components/common/ui/FormActions.vue'
import FormField from '@/components/common/ui/FormField.vue'
import FormRow from '@/components/common/ui/FormRow.vue'
import FormSection from '@/components/common/ui/FormSection.vue'
import { useFormsStore } from '@/stores/forms'

const forms = useFormsStore()
</script>

<template>
  <form
    v-if="forms.settingsForm"
    class="form-settings"
    novalidate
    @submit.prevent="forms.saveSettings()"
  >
    <FormSection title="Wording">
      <FormField label="Title" required>
        <input
          v-model="forms.settingsForm.title"
          type="text"
          maxlength="200"
          aria-required="true"
          :aria-invalid="forms.settingsProblems.title ? 'true' : undefined"
          :aria-describedby="
            forms.settingsProblems.title ? 'form-settings-title-problem' : undefined
          "
        />
        <p
          v-if="forms.settingsProblems.title"
          id="form-settings-title-problem"
          class="form-question-problem"
        >
          {{ forms.settingsProblems.title }}
        </p>
      </FormField>
      <FormField
        label="Description"
        help="Shown above the questions. Markdown; leave empty for none."
      >
        <MarkdownEditor v-model="forms.settingsForm.description" min-height="100px" />
      </FormField>
      <FormField
        label="Confirmation"
        help="Shown once a response is sent. Markdown; leave empty for a plain thank-you."
      >
        <MarkdownEditor v-model="forms.settingsForm.confirmation" min-height="80px" />
      </FormField>
    </FormSection>

    <FormSection
      title="Taking Responses"
      description="An open form takes responses inside this window, until it holds the most it takes."
    >
      <FormRow>
        <FormField label="Opens" help="Empty to take responses as soon as it is open.">
          <input
            v-model="forms.settingsForm.availableFrom"
            type="datetime-local"
            :aria-invalid="forms.settingsProblems.availableFrom ? 'true' : undefined"
            :aria-describedby="
              forms.settingsProblems.availableFrom
                ? 'form-settings-availableFrom-problem'
                : undefined
            "
          />
          <p
            v-if="forms.settingsProblems.availableFrom"
            id="form-settings-availableFrom-problem"
            class="form-question-problem"
          >
            {{ forms.settingsProblems.availableFrom }}
          </p>
        </FormField>
        <FormField label="Closes" help="Empty for no end.">
          <input
            v-model="forms.settingsForm.availableTo"
            type="datetime-local"
            :aria-invalid="forms.settingsProblems.availableTo ? 'true' : undefined"
            :aria-describedby="
              forms.settingsProblems.availableTo ? 'form-settings-availableTo-problem' : undefined
            "
          />
          <p
            v-if="forms.settingsProblems.availableTo"
            id="form-settings-availableTo-problem"
            class="form-question-problem"
          >
            {{ forms.settingsProblems.availableTo }}
          </p>
        </FormField>
      </FormRow>
      <FormField label="Most responses" help="0 for no limit.">
        <input
          v-model.number="forms.settingsForm.maxResponses"
          type="number"
          min="0"
          step="1"
          class="max-w-160"
          :aria-invalid="forms.settingsProblems.maxResponses ? 'true' : undefined"
          :aria-describedby="
            forms.settingsProblems.maxResponses ? 'form-settings-maxResponses-problem' : undefined
          "
        />
        <p
          v-if="forms.settingsProblems.maxResponses"
          id="form-settings-maxResponses-problem"
          class="form-question-problem"
        >
          {{ forms.settingsProblems.maxResponses }}
        </p>
      </FormField>
    </FormSection>

    <FormActions>
      <span v-if="forms.settingsDirty" class="badge badge--warning">Unsaved changes</span>
      <button
        type="submit"
        class="btn-confirm"
        :disabled="!forms.settingsDirty || forms.savingSettings"
      >
        <LoadingSpinner v-if="forms.savingSettings" label="Saving..." />
        <template v-else>
          <font-awesome-icon :icon="['fas', 'floppy-disk']" /> Save Settings
        </template>
      </button>
    </FormActions>
  </form>
</template>
