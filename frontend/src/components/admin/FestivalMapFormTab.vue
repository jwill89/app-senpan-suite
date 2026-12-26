<script setup lang="ts">
/**
 * Admin Festival Map create/edit form, in the groups every system's form keeps
 * (docs/admin-ui.md): what the festival is with its bare floor plan, when it runs, and its
 * stalls, dragged, resized and turned on the plan, with the picked one's settings under it
 * (MapStallSettings).
 *
 * Hosted by the Festival Map manager (FestivalMapsTab): it emits `saved` on a successful save
 * and `cancel` to go back.
 */
import { computed, ref } from 'vue'
import { KitButton, KitFormField, KitTextField } from '@jwill89/shared-components-vue'
import MarkdownEditor from '@/components/common/MarkdownEditor.vue'
import FieldGroup from '@/components/common/ui/FieldGroup.vue'
import FormSection from '@/components/common/ui/FormSection.vue'
import ImagePicker from '@/components/common/ui/ImagePicker.vue'
import RecordForm from '@/components/common/ui/RecordForm.vue'
import EventTimesField from './EventTimesField.vue'
import MapStallEditor from './MapStallEditor.vue'
import MapStallSettings from './MapStallSettings.vue'
import { timesProblem } from '@/lib/eventTimes'
import { STALL_TYPES } from '@/lib/festivalmap'
import { occupantNeeds, useFestivalMapsStore } from '@/stores/festivalMaps'
import type { FestivalStallForm, StallType } from '@/types/api'
import type { Placement } from '@/api/client'

const emit = defineEmits<{ saved: []; cancel: [] }>()
const store = useFestivalMapsStore()

const form = computed(() => store.mapForm)
const stalls = computed(() => form.value?.stalls ?? [])

/** `_uid` of the stall being edited (null = none picked). */
const pickedUid = ref<number | null>(null)
const picked = computed(() => stalls.value.findIndex((s) => s._uid === pickedUid.value))

/** What a stall is called: its first occupant's title or affiliate, else its number. */
function stallName(stall: FestivalStallForm, i: number): string {
  const [first] = stall.occupants
  const affiliate = store.affiliates.find((a) => a.id === first?.affiliateId)?.name
  return first?.title.trim() || affiliate || `Stall ${i + 1}`
}

function unfinished(stall: FestivalStallForm): boolean {
  return stall.occupants.some((o) => occupantNeeds(o) || timesProblem(o.times))
}

const problems = computed(() => ({
  title: form.value?.title.trim() ? '' : 'Give the festival a title.',
  times: timesProblem(form.value?.times ?? []),
  stalls: stalls.value
    .map((stall, i) => (unfinished(stall) ? stallName(stall, i) : ''))
    .filter(Boolean)
    .join(', '),
}))

/** Save went to the first field in error: a stall's only show once it is picked. */
function pickUnfinished(): void {
  const current = stalls.value[picked.value]
  if (!current || !unfinished(current)) {
    pickedUid.value = stalls.value.find(unfinished)?._uid ?? pickedUid.value
  }
}

function applyUpdate(uid: number, placement: Placement): void {
  const stall = stalls.value.find((s) => s._uid === uid)
  if (stall) {
    Object.assign(stall.placement, placement)
  }
}

function addStall(type: StallType): void {
  pickedUid.value = store.addStall(type)?._uid ?? null
}

function removeStall(): void {
  store.removeStall(picked.value)
  pickedUid.value = null
}

async function save(): Promise<void> {
  if (await store.saveMap()) {
    emit('saved')
  }
}

function cancel(): void {
  store.cancelMapForm()
  emit('cancel')
}
</script>

<template>
  <RecordForm
    v-if="form"
    v-slot="{ problems: shown }"
    :title="form.id ? 'Edit Festival Map' : 'New Festival Map'"
    :icon="['fad', 'map-location-dot']"
    :form="form"
    save-label="Save Map"
    :saving="store.savingMap"
    :problems="problems"
    @save="save"
    @cancel="cancel"
    @refused="pickUnfinished"
  >
    <FormSection title="Basics">
      <div class="form-columns form-columns--lead">
        <div class="form-stack">
          <KitFormField v-slot="field" label="Title" required :error="shown.title">
            <KitTextField
              v-bind="field"
              v-model="form.title"
              placeholder="Obon Matsuri 2027"
              autocomplete="off"
            />
          </KitFormField>
          <KitFormField
            v-slot="field"
            label="Shortcode"
            hint="A readable link, such as /festival-maps/obon-2027. Letters, numbers and dashes. The numbered link keeps working too."
          >
            <KitTextField
              v-bind="field"
              v-model="form.slug"
              placeholder="obon-2027"
              autocapitalize="none"
              autocomplete="off"
              spellcheck="false"
            />
          </KitFormField>
          <KitFormField v-slot="field" label="Description" group>
            <MarkdownEditor
              v-bind="field"
              v-model="form.description"
              placeholder="What the festival is"
            />
          </KitFormField>
        </div>
        <FieldGroup
          label="Base Map"
          hint="The bare floor plan; the stalls are drawn over it. Publishing needs one."
        >
          <ImagePicker v-model="form.mapImage" />
        </FieldGroup>
      </div>
    </FormSection>

    <FormSection
      title="Dates"
      description="When the festival runs, one for each day or session. An end can be left empty."
    >
      <EventTimesField
        v-model="form.times"
        noun="Date"
        add-label="Add Date"
        :problem="shown.times"
      />
    </FormSection>

    <FormSection :title="`Stalls (${stalls.length})`">
      <div class="form-adds">
        <KitButton
          v-for="t in STALL_TYPES"
          :key="t.value"
          variant="success"
          size="small"
          @click="addStall(t.value)"
        >
          <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template>
          Add {{ t.label }}
        </KitButton>
      </div>
      <MapStallEditor
        :map-image="form.mapImage"
        :stalls="form.stalls"
        :selected-uid="pickedUid"
        @select="pickedUid = $event"
        @update="applyUpdate"
      />
      <p v-if="shown.stalls" class="record-rows-problem">
        Something is missing in: {{ shown.stalls }}. Pick each on the plan to finish it.
      </p>
      <MapStallSettings
        v-if="stalls[picked]"
        :key="pickedUid ?? 0"
        :index="picked"
        :name="stallName(stalls[picked]!, picked)"
        :tried="!!shown.stalls"
        @remove="removeStall"
      />
      <p v-else class="text-muted text-sm m-0">
        {{
          stalls.length
            ? 'Pick a stall on the plan to move it and fill in who is there.'
            : 'Add a stall, then drag it into place on the plan.'
        }}
      </p>
    </FormSection>
  </RecordForm>
</template>
