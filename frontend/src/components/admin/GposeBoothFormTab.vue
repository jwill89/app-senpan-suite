<script setup lang="ts">
/**
 * Admin gpose booth create/edit form, in the groups every system's form keeps
 * (docs/admin-ui.md): what it is, its dates and festival, how it takes sign-ups, the types
 * it offers (from the site's list), and the gposer.
 *
 * The sign-up type decides which fields exist at all:
 *   Basic Signup     - a most-sign-ups limit, then an optional waitlist.
 *   Timeslot Signup  - start times every N minutes inside the open times, each type taking
 *                      its own length, with an optional waitlist beside them.
 *
 * Hosted by the Gpose Booth manager (GposeBoothsTab): it emits `saved` on a successful save
 * and `cancel` to go back.
 */
import { computed, onMounted, useId } from 'vue'
import {
  KitButton,
  KitDatePicker,
  KitFormField,
  KitIconButton,
  KitMenu,
  KitMenuItem,
  KitNumberField,
  KitSegmentedControl,
  KitTextField,
} from '@jwill89/shared-components-vue'
import MarkdownEditor from '@/components/common/MarkdownEditor.vue'
import FestivalStallPicker from '@/components/common/ui/FestivalStallPicker.vue'
import FieldGroup from '@/components/common/ui/FieldGroup.vue'
import FormSection from '@/components/common/ui/FormSection.vue'
import ImagePicker from '@/components/common/ui/ImagePicker.vue'
import RecordForm from '@/components/common/ui/RecordForm.vue'
import { GPOSE_MAX_EXAMPLES, GPOSER_NAME, useGposeStore, type GposeMode } from '@/stores/gpose'

const emit = defineEmits<{ saved: []; cancel: [] }>()
const gpose = useGposeStore()

onMounted(() => gpose.loadFormSources())

const MODES: { value: GposeMode; label: string; help: string }[] = [
  {
    value: 'basic',
    label: 'Basic Signup',
    help: 'People sign up in order, and you work down the list.',
  },
  {
    value: 'timeslot',
    label: 'Timeslot Signup',
    help: 'People book a start time that fits their type, inside your open times.',
  },
]

const form = computed(() => gpose.boothForm)
const timeslot = computed(() => form.value?.mode === 'timeslot')
const modeHelp = computed(() => MODES.find((m) => m.value === form.value?.mode)?.help ?? '')

const problems = computed(() => {
  const windows = form.value?.windows ?? []
  return {
    title: form.value?.title.trim() ? '' : 'Give the booth a title.',
    types: form.value?.types.length ? '' : 'Offer at least one type.',
    windows:
      !timeslot.value || (windows.length && windows.every((w) => w.startAt && w.endAt))
        ? ''
        : 'Add at least one open time, each with a start and an end.',
  }
})
const typesProblem = useId()
const windowsProblem = useId()

// -- The types offered --------------------------------------------------------
/** The site's types the booth doesn't offer yet. */
const unused = computed(() =>
  gpose.types.filter((t) => !form.value?.types.some((offered) => offered.typeId === t.id)),
)

function typeName(id: number): string {
  return gpose.types.find((t) => t.id === id)?.name ?? 'Unknown type'
}

function addType(id: number): void {
  form.value?.types.push({ typeId: id, price: 0, minutes: 15 })
}

function setOccupant(id: number | null): void {
  if (form.value) {
    form.value.occupantId = id
  }
}

async function save(): Promise<void> {
  if (await gpose.saveBooth()) {
    emit('saved')
  }
}

function cancel(): void {
  gpose.cancelBoothForm()
  emit('cancel')
}
</script>

<template>
  <RecordForm
    v-if="form"
    v-slot="{ problems: shown }"
    :title="form.id ? 'Edit Gpose Booth' : 'New Gpose Booth'"
    :icon="['fad', 'camera-retro']"
    :form="form"
    save-label="Save Booth"
    :saving="gpose.saving"
    :problems="problems"
    @save="save"
    @cancel="cancel"
  >
    <FormSection title="Basics">
      <div class="form-columns form-columns--lead">
        <div class="form-stack">
          <KitFormField v-slot="field" label="Title" required :error="shown.title">
            <KitTextField v-bind="field" v-model="form.title" autocomplete="off" />
          </KitFormField>
          <KitFormField v-slot="field" label="Description" group>
            <MarkdownEditor
              v-bind="field"
              v-model="form.description"
              placeholder="What the booth offers, and how to pay"
            />
          </KitFormField>
        </div>
        <FieldGroup
          label="Example Gposes"
          hint="Shown to people signing up, in this order. The first is the booth's picture."
        >
          <ImagePicker
            v-model:list="form.examples"
            :max="GPOSE_MAX_EXAMPLES"
            item-label="Example gpose"
          />
        </FieldGroup>
      </div>
    </FormSection>

    <FormSection title="Dates" half>
      <KitFormField v-slot="field" label="Opens" hint="Empty: open as soon as it is saved." group>
        <KitDatePicker v-bind="field" v-model="form.availableFrom" time />
      </KitFormField>
      <KitFormField v-slot="field" label="Closes" hint="Empty: open until you close it." group>
        <KitDatePicker v-bind="field" v-model="form.availableTo" time />
      </KitFormField>
    </FormSection>

    <FormSection title="Festival" half>
      <FestivalStallPicker
        :maps="gpose.festivalMaps"
        :stalls="gpose.mapStalls"
        :festival-map-id="form.festivalMapId"
        :occupant-id="form.occupantId"
        festival-help="Shows the booth on that festival's page."
        stall-help="The stall's panel on the map links to the booth while it is open."
        @update:festival-map-id="gpose.setFestivalMap($event)"
        @update:occupant-id="setOccupant"
      />
    </FormSection>

    <FormSection title="Sign-ups">
      <KitFormField v-slot="field" label="Sign-up Type" :hint="modeHelp" group>
        <KitSegmentedControl v-bind="field" v-model="form.mode" :options="MODES" />
      </KitFormField>
      <div class="form-line">
        <KitFormField v-if="!timeslot" v-slot="field" label="Most Sign-ups">
          <KitNumberField
            v-bind="field"
            :model-value="form.maxSignups"
            :min="1"
            :max="1000"
            @update:model-value="form.maxSignups = $event ?? 1"
          />
        </KitFormField>
        <KitFormField v-else v-slot="field" label="Start Times Every" hint="In minutes.">
          <KitNumberField
            v-bind="field"
            :model-value="form.slotStep"
            :min="5"
            :max="240"
            :step="5"
            @update:model-value="form.slotStep = $event ?? 15"
          />
        </KitFormField>
        <KitFormField v-slot="field" label="Most on the Waitlist" hint="0 for no waitlist.">
          <KitNumberField
            v-bind="field"
            :model-value="form.maxWaitlist"
            :min="0"
            :max="1000"
            @update:model-value="form.maxWaitlist = $event ?? 0"
          />
        </KitFormField>
        <KitFormField v-slot="field" label="Sign-ups Per Person" hint="Waiting at once.">
          <KitNumberField
            v-bind="field"
            :model-value="form.perPerson"
            :min="1"
            :max="20"
            @update:model-value="form.perPerson = $event ?? 1"
          />
        </KitFormField>
      </div>
    </FormSection>

    <!-- When a timeslot booth is open: more than one closes it for part of the festival. -->
    <FormSection
      v-if="timeslot"
      title="Open Times"
      description="When people can book a gpose. Add more than one to close in between."
    >
      <div v-if="form.windows.length" class="record-rows">
        <div
          v-for="(w, i) in form.windows"
          :key="i"
          class="record-row record-row--times"
          role="group"
          :aria-label="`Open time ${i + 1}`"
        >
          <KitFormField v-slot="field" label="From" group>
            <KitDatePicker
              v-bind="field"
              v-model="w.startAt"
              time
              :invalid="!!shown.windows && !w.startAt"
              :described-by="shown.windows ? windowsProblem : undefined"
            />
          </KitFormField>
          <KitFormField v-slot="field" label="To" group>
            <KitDatePicker
              v-bind="field"
              v-model="w.endAt"
              time
              :invalid="!!shown.windows && !w.endAt"
              :described-by="shown.windows ? windowsProblem : undefined"
            />
          </KitFormField>
          <KitIconButton
            variant="danger"
            size="small"
            :label="`Remove open time ${i + 1}`"
            @click="form.windows.splice(i, 1)"
          >
            <font-awesome-icon :icon="['fas', 'trash']" />
          </KitIconButton>
        </div>
      </div>
      <p v-if="shown.windows" :id="windowsProblem" class="record-rows-problem">
        {{ shown.windows }}
      </p>
      <div>
        <KitButton
          variant="success"
          size="small"
          :data-missing="shown.windows && !form.windows.length ? '' : undefined"
          :aria-describedby="shown.windows ? windowsProblem : undefined"
          @click="form.windows.push({ startAt: '', endAt: '' })"
        >
          <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template>
          Add Open Time
        </KitButton>
      </div>
    </FormSection>

    <FormSection title="Types Offered">
      <div v-if="form.types.length" class="record-rows">
        <div
          v-for="(t, i) in form.types"
          :key="t.typeId"
          class="record-row"
          :class="timeslot ? 'record-row--timed' : 'record-row--type'"
          role="group"
          :aria-label="typeName(t.typeId)"
        >
          <span class="record-row-name">{{ typeName(t.typeId) }}</span>
          <KitFormField v-slot="field" label="Price (gil)">
            <KitNumberField
              v-bind="field"
              :model-value="t.price"
              :min="0"
              @update:model-value="t.price = $event ?? 0"
            />
          </KitFormField>
          <KitFormField v-if="timeslot" v-slot="field" label="Length (minutes)">
            <KitNumberField
              v-bind="field"
              :model-value="t.minutes"
              :min="1"
              :max="600"
              @update:model-value="t.minutes = $event ?? 15"
            />
          </KitFormField>
          <KitIconButton
            variant="danger"
            size="small"
            :label="`Remove ${typeName(t.typeId)}`"
            @click="form.types.splice(i, 1)"
          >
            <font-awesome-icon :icon="['fas', 'trash']" />
          </KitIconButton>
        </div>
      </div>
      <p v-if="shown.types" :id="typesProblem" class="record-rows-problem">{{ shown.types }}</p>
      <p v-if="!gpose.types.length && !gpose.typesLoading" class="text-muted text-sm m-0">
        There are no gpose types yet: add them from Manage Types, on the booths' list.
      </p>
      <div v-else-if="unused.length">
        <KitMenu label="Types to offer" align="start">
          <template #trigger>
            <KitButton
              variant="success"
              size="small"
              :data-missing="shown.types ? '' : undefined"
              :aria-describedby="shown.types ? typesProblem : undefined"
            >
              <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template>
              Add Type
            </KitButton>
          </template>
          <KitMenuItem v-for="t in unused" :key="t.id" @select="addType(t.id)">
            {{ t.name }}
          </KitMenuItem>
        </KitMenu>
      </div>
    </FormSection>

    <FormSection title="The Gposer">
      <div class="form-columns">
        <div class="form-stack">
          <KitFormField
            v-slot="field"
            label="Gposer Name"
            :hint="`Named to visitors. Empty: ${GPOSER_NAME}.`"
          >
            <KitTextField
              v-bind="field"
              v-model="form.gposerName"
              :maxlength="100"
              :placeholder="GPOSER_NAME"
              autocomplete="off"
            />
          </KitFormField>
          <KitFormField
            v-slot="field"
            label="Discord Webhook"
            hint="The channel each gpose is posted to as well. Empty: none."
          >
            <KitTextField
              v-bind="field"
              v-model="form.webhookUrl"
              type="url"
              :maxlength="500"
              placeholder="https://discord.com/api/webhooks/..."
              autocomplete="off"
            />
          </KitFormField>
        </div>
        <KitFormField
          v-slot="field"
          label="Your Turn Details"
          hint="Shown to a visitor from when they're called up, or their time is near."
          group
        >
          <MarkdownEditor
            v-bind="field"
            v-model="form.turnDetails"
            short
            placeholder="What to do when it's their turn"
          />
        </KitFormField>
      </div>
    </FormSection>
  </RecordForm>
</template>
