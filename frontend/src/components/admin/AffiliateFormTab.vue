<script setup lang="ts">
/**
 * Admin affiliate create/edit form, in the groups every system's form keeps
 * (docs/admin-ui.md): what the establishment is, when it is open, whose it is and where, and
 * what its Discord post shows besides.
 *
 * Hosted by the Affiliates manager (AffiliatesTab): it emits `saved` on a successful save and
 * `cancel` to go back.
 */
import { computed, useId } from 'vue'
import {
  KitButton,
  KitFormField,
  KitIconButton,
  KitTextField,
  KitTimeField,
} from '@jwill89/shared-components-vue'
import MarkdownEditor from '@/components/common/MarkdownEditor.vue'
import FieldGroup from '@/components/common/ui/FieldGroup.vue'
import FormSection from '@/components/common/ui/FormSection.vue'
import ImagePicker from '@/components/common/ui/ImagePicker.vue'
import RecordForm from '@/components/common/ui/RecordForm.vue'
import DiscordPostPreview from './DiscordPostPreview.vue'
import EmbedColorField from './EmbedColorField.vue'
import TimeZoneSelect from './TimeZoneSelect.vue'
import { affiliatePost } from '@/lib/discordPosts'
import { useAffiliatesStore, type AffiliateHourForm } from '@/stores/affiliates'

const emit = defineEmits<{ saved: []; cancel: [] }>()
const affiliates = useAffiliatesStore()

const form = computed(() => affiliates.affiliateForm)
const hoursProblem = useId()

/** Whether a row of hours says something but not when it opens, which the server would drop. */
function opensMissing(hour: AffiliateHourForm): boolean {
  return !hour.start && !!(hour.label.trim() || hour.end)
}

const problems = computed(() => ({
  name: form.value?.name.trim() ? '' : 'Give the affiliate a name.',
  hours: form.value?.hours.some(opensMissing)
    ? 'Give each one the time it opens, or remove it.'
    : '',
  owners: form.value?.owners.some((owner) => owner.value.trim()) ? '' : 'Name at least one owner.',
}))

/** What Send would post of it. */
const post = computed(() => form.value && affiliatePost(form.value, location.origin))

async function save(): Promise<void> {
  if (await affiliates.saveAffiliate()) {
    emit('saved')
  }
}

function cancel(): void {
  affiliates.cancelAffiliateForm()
  emit('cancel')
}
</script>

<template>
  <RecordForm
    v-if="form"
    v-slot="{ problems: shown }"
    :title="form.id ? 'Edit Affiliate' : 'New Affiliate'"
    :icon="['fad', 'handshake']"
    :form="form"
    save-label="Save Affiliate"
    :saving="affiliates.savingAffiliate"
    :problems="problems"
    @save="save"
    @cancel="cancel"
  >
    <FormSection title="Basics">
      <div class="form-columns form-columns--lead">
        <div class="form-stack">
          <KitFormField v-slot="field" label="Name" required :error="shown.name">
            <KitTextField v-bind="field" v-model="form.name" autocomplete="off" />
          </KitFormField>
          <KitFormField v-slot="field" label="Subtitle" hint="Under the name, in any language.">
            <KitTextField
              v-bind="field"
              v-model="form.subtitle"
              placeholder="「 桃の森の床の間。」"
              autocomplete="off"
            />
          </KitFormField>
          <KitFormField v-slot="field" label="Description" group>
            <MarkdownEditor
              v-bind="field"
              v-model="form.details"
              dialect="discord"
              placeholder="What the establishment is, and what it offers"
            />
          </KitFormField>
        </div>
        <FieldGroup label="Logo" hint="Small, in the corner of its Discord post.">
          <ImagePicker v-model="form.logo" />
        </FieldGroup>
      </div>
      <FieldGroup label="Screenshot" hint="Large, under its Discord post.">
        <ImagePicker v-model="form.screenshot" />
      </FieldGroup>
    </FormSection>

    <FormSection title="Opening Hours">
      <div class="form-columns form-columns--lead">
        <div class="form-stack">
          <div v-if="form.hours.length" class="record-rows">
            <div
              v-for="(hour, i) in form.hours"
              :key="hour._uid"
              class="record-row record-row--hours"
              role="group"
              :aria-label="hour.label.trim() || `Hours ${i + 1}`"
            >
              <KitFormField v-slot="field" label="Label">
                <KitTextField
                  v-bind="field"
                  v-model="hour.label"
                  placeholder="Mon-Fri"
                  autocomplete="off"
                />
              </KitFormField>
              <KitFormField v-slot="field" label="Opens" group>
                <KitTimeField
                  v-bind="field"
                  v-model="hour.start"
                  :invalid="!!shown.hours && opensMissing(hour)"
                  :described-by="shown.hours ? hoursProblem : undefined"
                />
              </KitFormField>
              <KitFormField v-slot="field" label="Closes" group>
                <KitTimeField v-bind="field" v-model="hour.end" />
              </KitFormField>
              <KitIconButton
                variant="danger"
                size="small"
                :label="`Remove ${hour.label.trim() || `hours ${i + 1}`}`"
                @click="affiliates.removeHour(i)"
              >
                <font-awesome-icon :icon="['fas', 'trash']" />
              </KitIconButton>
            </div>
          </div>
          <p v-if="shown.hours" :id="hoursProblem" class="record-rows-problem">
            {{ shown.hours }}
          </p>
          <div>
            <KitButton variant="success" size="small" @click="affiliates.addHour()">
              <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template>
              Add Hours
            </KitButton>
          </div>
        </div>
        <KitFormField v-slot="field" label="Time Zone" hint="The clock its hours are on.">
          <TimeZoneSelect v-bind="field" v-model="form.timezone" />
        </KitFormField>
      </div>
    </FormSection>

    <FormSection title="Owners and Location" half>
      <KitFormField v-slot="field" label="Location">
        <KitTextField v-bind="field" v-model="form.location" autocomplete="off" />
      </KitFormField>
      <FieldGroup label="Owners" required :error="shown.owners">
        <div class="record-rows">
          <div v-for="(owner, i) in form.owners" :key="owner._uid" class="form-repeat">
            <KitTextField
              v-model="owner.value"
              :aria-label="`Owner ${i + 1}`"
              :invalid="!!shown.owners"
              autocomplete="off"
            />
            <KitIconButton
              variant="danger"
              size="small"
              :label="`Remove ${owner.value.trim() || `owner ${i + 1}`}`"
              :disabled="form.owners.length <= 1"
              @click="affiliates.removeOwner(i)"
            >
              <font-awesome-icon :icon="['fas', 'trash']" />
            </KitIconButton>
          </div>
          <div>
            <KitButton variant="success" size="small" @click="affiliates.addOwner()">
              <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template>
              Add Owner
            </KitButton>
          </div>
        </div>
      </FieldGroup>
    </FormSection>

    <FormSection title="Discord Post" half>
      <KitFormField v-slot="field" label="Discord Link" hint="Linked from the post.">
        <KitTextField
          v-bind="field"
          v-model="form.discordLink"
          type="url"
          placeholder="https://discord.gg/..."
          autocomplete="off"
        />
      </KitFormField>
      <KitFormField v-slot="field" label="Carrd Link" hint="Linked from the post.">
        <KitTextField
          v-bind="field"
          v-model="form.carrdLink"
          type="url"
          placeholder="https://example.carrd.co"
          autocomplete="off"
        />
      </KitFormField>
      <EmbedColorField v-model="form.embedColor" />
    </FormSection>

    <DiscordPostPreview v-if="post" :post="post" />
  </RecordForm>
</template>
