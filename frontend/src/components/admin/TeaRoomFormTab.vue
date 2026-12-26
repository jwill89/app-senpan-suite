<script setup lang="ts">
/**
 * Admin tea room create/edit form, in the groups every system's form keeps
 * (docs/admin-ui.md): what the room is, its price, where it stands, its lock, and what its
 * Discord post shows besides.
 *
 * Hosted by the Tea Rooms manager (TeaRoomsTab): it emits `saved` on a successful save and
 * `cancel` to go back.
 */
import { computed } from 'vue'
import {
  KitDatePicker,
  KitFormField,
  KitNumberField,
  KitTextField,
} from '@jwill89/shared-components-vue'
import MarkdownEditor from '@/components/common/MarkdownEditor.vue'
import FieldGroup from '@/components/common/ui/FieldGroup.vue'
import FormSection from '@/components/common/ui/FormSection.vue'
import ImagePicker from '@/components/common/ui/ImagePicker.vue'
import OptionRow from '@/components/common/ui/OptionRow.vue'
import RecordForm from '@/components/common/ui/RecordForm.vue'
import DiscordPostPreview from './DiscordPostPreview.vue'
import EmbedColorField from './EmbedColorField.vue'
import { teaRoomPost } from '@/lib/discordPosts'
import { useTeaRoomsStore } from '@/stores/teaRooms'

const emit = defineEmits<{ saved: []; cancel: [] }>()
const store = useTeaRoomsStore()

const form = computed(() => store.teaRoomForm)

const problems = computed(() => ({
  name: form.value?.name.trim() ? '' : 'Give the room a name.',
  roomNumber: form.value?.roomNumber.trim() ? '' : 'Give the room its number.',
}))

const discountHint = computed(() => {
  const half = Math.floor((form.value?.costPerHalfHour ?? 0) / 2)
  return half ? `Half price: ${half.toLocaleString()} gil per half hour.` : 'Half price.'
})

/** What Send would post of it. */
const post = computed(() => form.value && teaRoomPost(form.value, location.origin))

async function save(): Promise<void> {
  if (await store.saveTeaRoom()) {
    emit('saved')
  }
}

function cancel(): void {
  store.cancelTeaRoomForm()
  emit('cancel')
}
</script>

<template>
  <RecordForm
    v-if="form"
    v-slot="{ problems: shown }"
    :title="form.id ? 'Edit Tea Room' : 'New Tea Room'"
    :icon="['fad', 'booth-curtain']"
    :form="form"
    save-label="Save Tea Room"
    :saving="store.saving"
    :problems="problems"
    @save="save"
    @cancel="cancel"
  >
    <FormSection title="Basics">
      <div class="form-columns form-columns--lead">
        <div class="form-stack">
          <KitFormField v-slot="field" label="Name" required :error="shown.name">
            <KitTextField
              v-bind="field"
              v-model="form.name"
              placeholder="The Jasmine Room"
              autocomplete="off"
            />
          </KitFormField>
          <KitFormField v-slot="field" label="Subtitle" hint="Under the name, in any language.">
            <KitTextField
              v-bind="field"
              v-model="form.subtitle"
              placeholder="「 桃の森の床の間。」"
              autocomplete="off"
            />
          </KitFormField>
          <div class="form-line form-line--two">
            <KitFormField
              v-slot="field"
              label="Room Number"
              required
              hint="No other room may have it."
              :error="shown.roomNumber"
            >
              <KitTextField
                v-bind="field"
                v-model="form.roomNumber"
                placeholder="12"
                autocomplete="off"
              />
            </KitFormField>
            <KitFormField v-slot="field" label="Owner" hint="The character who owns the room.">
              <KitTextField v-bind="field" v-model="form.roomOwner" autocomplete="off" />
            </KitFormField>
          </div>
          <KitFormField v-slot="field" label="Description" group>
            <MarkdownEditor
              v-bind="field"
              v-model="form.description"
              dialect="discord"
              placeholder="What the room is like"
            />
          </KitFormField>
        </div>
        <FieldGroup label="Image">
          <ImagePicker v-model="form.image" value-key="url" />
        </FieldGroup>
      </div>
    </FormSection>

    <FormSection title="Price" half>
      <KitFormField v-slot="field" label="Cost per Half Hour" hint="In gil, before any discount.">
        <KitNumberField
          v-bind="field"
          :model-value="form.costPerHalfHour"
          :min="0"
          @update:model-value="form.costPerHalfHour = $event ?? 0"
        />
      </KitFormField>
      <OptionRow v-model="form.discounted" label="Discounted" :hint="discountHint" />
    </FormSection>

    <FormSection title="Status" half>
      <OptionRow
        v-model="form.open"
        label="Open"
        hint="The room is shown as open. Off: as closed."
      />
      <OptionRow
        v-model="form.seasonal"
        label="Seasonal"
        hint="The room is marked Seasonal. Off: Permanent."
      />
    </FormSection>

    <FormSection title="Lock" half>
      <OptionRow
        v-model="form.lockable"
        label="Lockable"
        hint="The room is marked as one that can be locked."
      />
      <OptionRow v-model="form.locked" label="Locked" hint="The room is locked now." />
      <div v-if="form.locked" class="option-fields">
        <KitFormField
          v-slot="field"
          label="Unlock At"
          hint="Empty: locked until someone unlocks it."
          group
        >
          <KitDatePicker v-bind="field" v-model="form.lockedUntil" time />
        </KitFormField>
      </div>
    </FormSection>

    <FormSection title="Discord Post" half>
      <KitFormField v-slot="field" label="Hashtags" hint="With spaces between them.">
        <KitTextField
          v-bind="field"
          v-model="form.hashtags"
          placeholder="cozy private vip"
          autocomplete="off"
        />
      </KitFormField>
      <EmbedColorField v-model="form.color" />
    </FormSection>

    <DiscordPostPreview v-if="post" :post="post" />
  </RecordForm>
</template>
