<script setup lang="ts">
/**
 * Admin Gpose Booth create/edit form: the booth's title and description, how it takes
 * sign-ups, when visitors may sign up, the types it offers (from the site's list) with
 * their prices and - for a timeslot booth - their lengths, the open times, the festival
 * and stall it is filed under, and the example gposes shown to the people signing up,
 * picked from the image library as every other picture field is.
 *
 *   Basic Signup     - a most-sign-ups limit, then an optional waitlist.
 *   Timeslot Signup  - start times every N minutes inside the open times, each type
 *                      taking its own length, with an optional waitlist beside them.
 *
 * Hosted as a Back sub-page of the Gpose Booth manager: it emits `saved` on a
 * successful save and `cancel` to return to the list.
 */
import { computed, onMounted } from 'vue'
import LoadingSpinner from '@/components/common/LoadingSpinner.vue'
import MarkdownEditor from '@/components/common/MarkdownEditor.vue'
import AdminPanel from '@/components/common/ui/AdminPanel.vue'
import SubPageHeader from '@/components/common/ui/SubPageHeader.vue'
import FormField from '@/components/common/ui/FormField.vue'
import FormSection from '@/components/common/ui/FormSection.vue'
import FestivalStallPicker from '@/components/common/ui/FestivalStallPicker.vue'
import FormRow from '@/components/common/ui/FormRow.vue'
import FormActions from '@/components/common/ui/FormActions.vue'
import EmptyState from '@/components/common/ui/EmptyState.vue'
import ImagePicker from '@/components/common/ui/ImagePicker.vue'
import { GPOSE_MAX_EXAMPLES, useGposeStore, type GposeMode } from '@/stores/gpose'

const emit = defineEmits<{ saved: []; cancel: [] }>()
const gpose = useGposeStore()

onMounted(() => gpose.loadFormSources())

const MODES: { value: GposeMode; label: string; help: string }[] = [
  {
    value: 'basic',
    label: 'Basic Signup',
    help: 'People sign up in order up to the most you take, then join the waitlist. You work down the list.',
  },
  {
    value: 'timeslot',
    label: 'Timeslot Signup',
    help: 'People book a start time that fits their type inside your open times. The waitlist fills a slot someone misses.',
  },
]

const form = computed(() => gpose.boothForm)
const timeslot = computed(() => form.value?.mode === 'timeslot')
const modeHelp = computed(() => MODES.find((m) => m.value === form.value?.mode)?.help ?? '')

/** The site's types the booth doesn't offer yet, for the Add picker. */
const unused = computed(() =>
  gpose.types.filter((t) => !form.value?.types.some((bt) => bt.typeId === t.id)),
)

function typeName(id: number): string {
  return gpose.types.find((t) => t.id === id)?.name ?? 'Unknown type'
}

/** Adds the picked type, and puts the picker back on its prompt for the next one. */
function addType(select: HTMLSelectElement): void {
  const id = Number(select.value)
  if (form.value && id) {
    form.value.types.push({ typeId: id, price: 0, minutes: 15 })
  }
  select.value = ''
}

function removeType(i: number): void {
  form.value?.types.splice(i, 1)
}

function addWindow(): void {
  form.value?.windows.push({ startAt: '', endAt: '' })
}

function removeWindow(i: number): void {
  form.value?.windows.splice(i, 1)
}

function setOccupant(id: number | null): void {
  if (form.value) {
    form.value.occupantId = id
  }
}

const canSave = computed(
  () =>
    !!form.value?.title.trim() &&
    form.value.types.length > 0 &&
    (!timeslot.value || form.value.windows.length > 0),
)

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
  <AdminPanel>
    <SubPageHeader
      :icon="['fad', 'camera-retro']"
      :title="`${form && form.id ? 'Edit' : 'New'} Gpose Booth`"
      @back="cancel"
    />
    <template v-if="form">
      <FormSection title="Booth">
        <FormField label="Title" required>
          <input v-model="form.title" placeholder="Booth title" aria-label="Booth title" />
        </FormField>
        <FormField label="Description" help="Shown to visitors - a good place to say how to pay.">
          <MarkdownEditor
            v-model="form.description"
            min-height="120px"
            placeholder="Description (supports markdown)"
          />
        </FormField>
        <!-- Festival Map: files the booth under a festival and, optionally, pins it to a
             stall so the public plan links to it. -->
        <FestivalStallPicker
          :maps="gpose.festivalMaps"
          :stalls="gpose.mapStalls"
          :festival-map-id="form.festivalMapId"
          :occupant-id="form.occupantId"
          festival-help="Optional. Shows the booth on that festival's dashboard."
          stall-help="Optional. The stall's panel on the map links to the booth while it is open."
          @update:festival-map-id="gpose.setFestivalMap($event)"
          @update:occupant-id="setOccupant"
        />
      </FormSection>

      <FormSection title="Gposes">
        <FormField
          label="Gposer Name"
          help="Who takes the gposes, named to visitors. Left blank, it's Yao Shi."
        >
          <input
            v-model="form.gposerName"
            maxlength="100"
            placeholder="Yao Shi"
            aria-label="Gposer name"
          />
        </FormField>
        <!-- Example gposes: shown to people signing up, so they can see what they get. -->
        <FormField
          label="Example Gposes"
          :help="`Shown to people signing up, in this order: up to ${GPOSE_MAX_EXAMPLES} pictures from the image library.`"
        >
          <ImagePicker
            v-model:list="form.examples"
            :max="GPOSE_MAX_EXAMPLES"
            item-label="Example gpose"
          />
        </FormField>
        <FormField
          label="Your Turn Details"
          help="Shown to visitors on their festival dashboard once they're called up (or their slot is near), until their gpose is done or they leave the line. Leave it empty to show nothing."
        >
          <MarkdownEditor
            v-model="form.turnDetails"
            min-height="100px"
            placeholder="What to do when it's their turn (supports markdown)"
          />
        </FormField>
        <FormField
          label="Discord Webhook"
          help="Each gpose uploaded for a sign-up is posted to this channel as well. Leave it empty to post nowhere."
        >
          <input
            v-model="form.webhookUrl"
            type="url"
            maxlength="500"
            placeholder="https://discord.com/api/webhooks/..."
            autocomplete="off"
          />
        </FormField>
      </FormSection>

      <FormSection title="Sign-ups">
        <FormField label="Sign-up Type" :help="modeHelp">
          <div class="toggle-group">
            <button
              v-for="m in MODES"
              :key="m.value"
              type="button"
              class="toggle-btn"
              :class="{ 'is-active': form.mode === m.value }"
              :aria-pressed="form.mode === m.value"
              @click="form.mode = m.value"
            >
              {{ m.label }}
            </button>
          </div>
        </FormField>

        <FormRow>
          <FormField v-if="!timeslot" label="Most Sign-ups" help="How many people the booth takes.">
            <input v-model.number="form.maxSignups" type="number" min="1" max="1000" />
          </FormField>
          <FormField v-else label="Start Times Every" help="Minutes between the times offered.">
            <input v-model.number="form.slotStep" type="number" min="5" max="240" step="5" />
          </FormField>
          <FormField label="Waitlist" help="The most on the waitlist; 0 for no waitlist.">
            <input v-model.number="form.maxWaitlist" type="number" min="0" max="1000" />
          </FormField>
          <FormField
            label="Sign-ups Per Person"
            help="How many one character may have waiting at once."
          >
            <input v-model.number="form.perPerson" type="number" min="1" max="20" />
          </FormField>
        </FormRow>

        <!-- When visitors may sign up, as a raffle's window. -->
        <FormRow>
          <FormField
            label="Available From"
            help="When visitors may start signing up. Until then, they don't see the booth."
          >
            <input v-model="form.availableFrom" type="datetime-local" aria-label="Available from" />
          </FormField>
          <FormField
            label="Available To"
            help="When visitors stop signing up. People already in line still see their place until you close the booth."
          >
            <input v-model="form.availableTo" type="datetime-local" aria-label="Available to" />
          </FormField>
        </FormRow>

        <!-- The types the booth offers. -->
        <FormField
          label="Types Offered"
          :help="
            timeslot
              ? 'Each type with its price (0 for none) and how long one takes.'
              : 'Each type with its price in gil (0 for none).'
          "
        >
          <EmptyState
            v-if="!gpose.types.length && !gpose.typesLoading"
            text="There are no gpose types yet. Add them from Manage Types."
          />
          <div class="stack">
            <div v-for="(t, i) in form.types" :key="t.typeId" class="stack-row">
              <span class="field-label field-label--inline flex-2 min-w-120">{{
                typeName(t.typeId)
              }}</span>
              <input
                v-model.number="t.price"
                type="number"
                min="0"
                step="1"
                class="flex-1 min-w-100"
                :aria-label="`Price of ${typeName(t.typeId)} in gil`"
              />
              <input
                v-if="timeslot"
                v-model.number="t.minutes"
                type="number"
                min="1"
                max="600"
                class="flex-fixed-96"
                :aria-label="`Minutes one ${typeName(t.typeId)} gpose takes`"
              />
              <span v-if="timeslot" class="text-sm text-muted">min</span>
              <button
                type="button"
                class="btn-danger btn-sm"
                :aria-label="`Remove ${typeName(t.typeId)}`"
                title="Remove this type"
                @click="removeType(i)"
              >
                <font-awesome-icon :icon="['fas', 'trash']" />
              </button>
            </div>
          </div>
          <select
            v-if="unused.length"
            class="mt-8"
            value=""
            aria-label="Add a type"
            @change="addType($event.target as HTMLSelectElement)"
          >
            <option value="">+ Add a type...</option>
            <option v-for="t in unused" :key="t.id" :value="t.id">{{ t.name }}</option>
          </select>
        </FormField>

        <!-- When a timeslot booth is open. -->
        <FormField
          v-if="timeslot"
          label="Open Times"
          help="When the booth is open, in your local time. Add more than one to close for part of the festival."
        >
          <div class="stack">
            <div v-for="(w, i) in form.windows" :key="i" class="stack-row">
              <input
                v-model="w.startAt"
                type="datetime-local"
                class="flex-1 min-w-160"
                :aria-label="`Open time ${i + 1} starts`"
              />
              <span class="text-sm text-muted">to</span>
              <input
                v-model="w.endAt"
                type="datetime-local"
                class="flex-1 min-w-160"
                :aria-label="`Open time ${i + 1} ends`"
              />
              <button
                type="button"
                class="btn-danger btn-sm"
                :aria-label="`Remove open time ${i + 1}`"
                title="Remove this open time"
                @click="removeWindow(i)"
              >
                <font-awesome-icon :icon="['fas', 'trash']" />
              </button>
            </div>
          </div>
          <button type="button" class="btn-confirm btn-sm mt-8" @click="addWindow">
            <font-awesome-icon :icon="['fas', 'plus']" /> Add Open Time
          </button>
        </FormField>
      </FormSection>

      <FormActions align="start">
        <button type="button" class="btn-neutral" :disabled="gpose.saving" @click="cancel">
          Cancel
        </button>
        <button
          type="button"
          class="btn-confirm"
          :disabled="!canSave || gpose.saving"
          @click="save"
        >
          <LoadingSpinner v-if="gpose.saving" label="Saving..." />
          <template v-else>Save Booth</template>
        </button>
      </FormActions>
    </template>
  </AdminPanel>
</template>
