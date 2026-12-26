<script setup lang="ts">
/** The Discord webhook of the channel something is posted to. */
import { KitFormField, KitTextField } from '@jwill89/shared-components-vue'

const model = defineModel<string>({ required: true })
</script>

<template>
  <KitFormField
    v-slot="field"
    label="Discord Webhook"
    hint="In Discord: Channel Settings, Integrations, Webhooks, New Webhook, Copy Webhook URL. Empty: nothing is posted."
  >
    <KitTextField
      v-bind="field"
      v-model="model"
      type="url"
      placeholder="https://discord.com/api/webhooks/..."
      autocomplete="off"
    />
  </KitFormField>
</template>
