<script setup lang="ts">
/**
 * Admin raffle create/edit form, in the groups every system's form keeps (docs/admin-ui.md):
 * what it is, its dates and festival, how entering works, and what a player is told.
 *
 * The entry type decides which cost controls exist at all:
 *   Details Only        - no costs, no public sign-up form.
 *   Single Cost/Entry   - one price and a per-player maximum.
 *   Custom Cost/Entry   - a ladder of per-entry prices; its length IS the maximum.
 *
 * Hosted by the Raffles manager (RafflesTab): it emits `saved` on a successful save and
 * `cancel` to go back.
 */
import { computed, onMounted } from 'vue'
import {
  KitButton,
  KitDatePicker,
  KitFormField,
  KitIconButton,
  KitNumberField,
  KitSegmentedControl,
  KitTextField,
} from '@jwill89/shared-components-vue'
import MarkdownEditor from '@/components/common/MarkdownEditor.vue'
import FieldGroup from '@/components/common/ui/FieldGroup.vue'
import FestivalStallPicker from '@/components/common/ui/FestivalStallPicker.vue'
import FormSection from '@/components/common/ui/FormSection.vue'
import ImagePicker from '@/components/common/ui/ImagePicker.vue'
import RecordForm from '@/components/common/ui/RecordForm.vue'
import { useRafflesStore } from '@/stores/raffles'
import { RAFFLE_MODES, type RaffleMode } from '@/types/api'
import { RAFFLE_MAX_ENTRIES } from '@/lib/constants'

const emit = defineEmits<{ saved: []; cancel: [] }>()
const raffles = useRafflesStore()

onMounted(() => raffles.loadFormSources())

const form = computed(() => raffles.raffleForm)

const problems = computed(() => ({
  title: form.value?.title.trim() ? '' : 'Give the raffle a title.',
}))

const mode = computed<RaffleMode>({
  get: () => form.value?.entryMode ?? 'single',
  set: (value) => {
    if (form.value) {
      form.value.entryMode = value
    }
  },
})

/** What the chosen entry type means, shown under it. */
const modeHelp = computed(() => RAFFLE_MODES.find((m) => m.value === mode.value)?.help ?? '')

/** True once the ladder is as long as a player is allowed to buy. */
const ladderFull = computed(() => (form.value?.tierCosts.length ?? 0) >= RAFFLE_MAX_ENTRIES)

/** Running total of the custom ladder - what buying every entry costs. */
const tiersTotal = computed(() =>
  (form.value?.tierCosts ?? []).reduce((sum, c) => sum + (Number.isFinite(c) ? c : 0), 0),
)

/** Pin the raffle to one stall on the linked map (null -> not pinned). */
function setOccupant(id: number | null): void {
  if (form.value) {
    form.value.occupantId = id
  }
}

async function save(): Promise<void> {
  if (await raffles.saveRaffle()) {
    emit('saved')
  }
}

function cancel(): void {
  raffles.cancelRaffleForm()
  emit('cancel')
}
</script>

<template>
  <RecordForm
    v-if="form"
    v-slot="{ problems: shown }"
    :title="form.id ? 'Edit Raffle' : 'New Raffle'"
    :icon="['fad', 'ticket']"
    :form="form"
    save-label="Save Raffle"
    :saving="raffles.savingRaffle"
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
              placeholder="What the raffle is for, and what it gives away"
            />
          </KitFormField>
        </div>
        <FieldGroup label="Image" hint="The prize, shown on the raffle's card and page.">
          <ImagePicker v-model="form.prizeImage" />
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

    <!-- Files the raffle under a festival and, optionally, pins it to one stall, so the
         stall's panel on the public plan links to it. -->
    <FormSection title="Festival" half>
      <FestivalStallPicker
        :maps="raffles.festivalMaps"
        :stalls="raffles.mapStalls"
        :festival-map-id="form.festivalMapId"
        :occupant-id="form.occupantId"
        festival-help="Shows the raffle on that festival's page."
        stall-help="The stall running it: its panel on the map links to the raffle while it is open."
        @update:festival-map-id="raffles.setFestivalMap($event)"
        @update:occupant-id="setOccupant"
      />
    </FormSection>

    <FormSection title="Entries">
      <KitFormField v-slot="field" label="Entry Type" :hint="modeHelp" group>
        <KitSegmentedControl v-bind="field" v-model="mode" :options="RAFFLE_MODES" />
      </KitFormField>
      <!-- A custom ladder's length is the maximum, so only the other two ask for one. -->
      <div v-if="mode !== 'custom'" class="form-line">
        <KitFormField v-if="mode === 'single'" v-slot="field" label="Cost Per Entry" hint="In gil.">
          <KitNumberField
            v-bind="field"
            :model-value="form.costPerEntry"
            :min="0"
            @update:model-value="form.costPerEntry = $event ?? 0"
          />
        </KitFormField>
        <KitFormField
          v-slot="field"
          label="Max Entries Per Person"
          :hint="`Up to ${RAFFLE_MAX_ENTRIES}.`"
        >
          <KitNumberField
            v-bind="field"
            :model-value="form.maxEntries"
            :min="1"
            :max="RAFFLE_MAX_ENTRIES"
            @update:model-value="form.maxEntries = $event ?? 1"
          />
        </KitFormField>
      </div>
      <template v-else>
        <div class="form-line">
          <KitFormField
            v-for="(cost, i) in form.tierCosts"
            :key="i"
            v-slot="field"
            :label="`Cost of Entry ${i + 1}`"
          >
            <div class="form-repeat">
              <KitNumberField
                v-bind="field"
                :model-value="cost"
                :min="0"
                @update:model-value="form.tierCosts[i] = $event ?? 0"
              />
              <KitIconButton
                variant="danger"
                size="small"
                :label="`Remove entry ${i + 1}`"
                :disabled="form.tierCosts.length <= 1"
                @click="raffles.removeRaffleTier(i)"
              >
                <font-awesome-icon :icon="['fas', 'trash']" />
              </KitIconButton>
            </div>
          </KitFormField>
        </div>
        <div class="flex-toolbar">
          <KitButton
            variant="success"
            size="small"
            :disabled="ladderFull"
            :title="
              ladderFull ? `A player may buy at most ${RAFFLE_MAX_ENTRIES} entries` : undefined
            "
            @click="raffles.addRaffleTier()"
          >
            <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template>
            Add Entry Cost
          </KitButton>
          <span class="text-sm text-muted">
            A player may buy {{ form.tierCosts.length }}, for {{ tiersTotal.toLocaleString() }} gil
            in all.
          </span>
        </div>
      </template>
    </FormSection>

    <FormSection title="Signing Up">
      <div class="form-columns">
        <KitFormField v-slot="field" label="Rules" group>
          <MarkdownEditor v-bind="field" v-model="form.rules" placeholder="Rules" />
        </KitFormField>
        <KitFormField
          v-slot="field"
          label="Sign-up Instructions"
          :hint="
            mode === 'details'
              ? 'Shown on the raffle\'s page: this is how players enter.'
              : 'Shown after a player signs up: how to pay, and who to.'
          "
          group
        >
          <MarkdownEditor
            v-bind="field"
            v-model="form.signupInstructions"
            placeholder="Sign-up instructions"
          />
        </KitFormField>
      </div>
      <FieldGroup
        label="Where to Pay"
        hint="A screenshot of the place to go to pay, shown under the instructions."
      >
        <ImagePicker v-model="form.payImage" />
      </FieldGroup>
    </FormSection>
  </RecordForm>
</template>
