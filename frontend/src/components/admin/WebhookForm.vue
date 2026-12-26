<script setup lang="ts">
/**
 * The one Discord channel a system posts everything to: the Webhook screen of Tea Rooms,
 * Affiliates and each book club.
 */
import { reactive } from 'vue'
import FormSection from '@/components/common/ui/FormSection.vue'
import RecordForm from '@/components/common/ui/RecordForm.vue'
import WebhookField from './WebhookField.vue'

const props = defineProps<{
  /** Whose webhook it is: "Tea Rooms". */
  system: string
  /** What is posted there, in a line. */
  note: string
  /** The webhook saved now; '' for none. */
  url: string
  saving: boolean
}>()
const emit = defineEmits<{ save: [url: string]; cancel: [] }>()

const form = reactive({ url: props.url })
</script>

<template>
  <RecordForm
    :title="`${system} Webhook`"
    :icon="['fab', 'discord']"
    :form="form"
    save-label="Save Webhook"
    :saving="saving"
    :problems="{}"
    @save="emit('save', form.url)"
    @cancel="emit('cancel')"
  >
    <FormSection title="Channel" :description="note">
      <WebhookField v-model="form.url" />
    </FormSection>
  </RecordForm>
</template>
