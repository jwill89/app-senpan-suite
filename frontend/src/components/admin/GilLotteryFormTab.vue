<script setup lang="ts">
/**
 * Admin gil lottery create/edit form, in the groups every system's form keeps
 * (docs/admin-ui.md): what it is, its dates and festival, its entry type with the amounts
 * that type uses, the pot and how it splits, and what a visitor is told.
 *
 * The entry type decides which amounts exist at all:
 *   Ticket Entry - a ticket price, and the most tickets one person may hold.
 *   Single Entry - the least and the most one person's entry may be.
 * Once a lottery has entries the server keeps its type and ticket price, since what
 * was paid is counted in them.
 *
 * Hosted by the manager (GilLotteriesTab): it emits `saved` on a successful save and
 * `cancel` to go back.
 */
import { computed, onMounted } from 'vue'
import {
  KitDatePicker,
  KitFormField,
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
import { formatGil, useGilLotteriesStore } from '@/stores/gilLotteries'
import { GIL_LOTTERY_MODES, type GilLotteryMode } from '@/types/api'

const emit = defineEmits<{ saved: []; cancel: [] }>()
const lotto = useGilLotteriesStore()

onMounted(() => lotto.loadFormSources())

const form = computed(() => lotto.lotteryForm)

const problems = computed(() => ({
  title: form.value?.title.trim() ? '' : 'Give the lottery a title.',
}))

const mode = computed<GilLotteryMode>({
  get: () => (form.value?.entryMode === 'single' ? 'single' : 'ticket'),
  set: (value) => {
    if (form.value) {
      form.value.entryMode = value
    }
  },
})
const modeHelp = computed(() => GIL_LOTTERY_MODES.find((m) => m.value === mode.value)?.help ?? '')

/** The winner's share; the house's is the rest, so the two always make 100. */
function setWinnerPercent(percent: number): void {
  if (form.value) {
    form.value.winnerPercent = percent
    form.value.housePercent = 100 - percent
  }
}

/** What the winner would take of the seed alone, as a feel for the split. */
const seedPrize = computed(() =>
  form.value ? Math.floor(((form.value.seedGil || 0) * (form.value.winnerPercent || 0)) / 100) : 0,
)

function setOccupant(id: number | null): void {
  if (form.value) {
    form.value.occupantId = id
  }
}

async function save(): Promise<void> {
  if (await lotto.saveLottery()) {
    emit('saved')
  }
}

function cancel(): void {
  lotto.cancelLotteryForm()
  emit('cancel')
}
</script>

<template>
  <RecordForm
    v-if="form"
    v-slot="{ problems: shown }"
    :title="form.id ? 'Edit Lottery' : 'New Lottery'"
    :icon="['fad', 'sack-dollar']"
    :form="form"
    save-label="Save Lottery"
    :saving="lotto.saving"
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
              placeholder="What the lottery is for"
            />
          </KitFormField>
        </div>
        <FieldGroup label="Image" hint="Shown on the lottery's card and page.">
          <ImagePicker v-model="form.image" />
        </FieldGroup>
      </div>
    </FormSection>

    <FormSection title="Dates" half>
      <KitFormField v-slot="field" label="Opens" hint="Empty: open as soon as it is saved." group>
        <KitDatePicker v-bind="field" v-model="form.availableFrom" time />
      </KitFormField>
      <KitFormField
        v-slot="field"
        label="Closes"
        hint="Empty: open until you close it. Staff can add entries until then."
        group
      >
        <KitDatePicker v-bind="field" v-model="form.availableTo" time />
      </KitFormField>
    </FormSection>

    <FormSection title="Festival" half>
      <FestivalStallPicker
        :maps="lotto.festivalMaps"
        :stalls="lotto.mapStalls"
        :festival-map-id="form.festivalMapId"
        :occupant-id="form.occupantId"
        festival-help="Shows the lottery and its pot on that festival's page."
        stall-help="The stall running it: its panel on the map links to the lottery while it is open."
        @update:festival-map-id="lotto.setFestivalMap($event)"
        @update:occupant-id="setOccupant"
      />
    </FormSection>

    <FormSection title="Entries" half>
      <KitFormField v-slot="field" label="Entry Type" :hint="modeHelp" group>
        <KitSegmentedControl v-bind="field" v-model="mode" :options="GIL_LOTTERY_MODES" />
      </KitFormField>
      <div v-if="mode === 'ticket'" class="form-line">
        <KitFormField v-slot="field" label="Ticket Price" hint="In gil.">
          <KitNumberField
            v-bind="field"
            :model-value="form.ticketPrice"
            :min="1"
            @update:model-value="form.ticketPrice = $event ?? 1"
          />
        </KitFormField>
        <KitFormField v-slot="field" label="Max Tickets Per Person" hint="0 for no limit.">
          <KitNumberField
            v-bind="field"
            :model-value="form.maxTickets"
            :min="0"
            :max="10000"
            @update:model-value="form.maxTickets = $event ?? 0"
          />
        </KitFormField>
      </div>
      <div v-else class="form-line">
        <KitFormField v-slot="field" label="Minimum Entry" hint="In gil.">
          <KitNumberField
            v-bind="field"
            :model-value="form.minGil"
            :min="0"
            @update:model-value="form.minGil = $event ?? 0"
          />
        </KitFormField>
        <KitFormField
          v-slot="field"
          label="Maximum Entry"
          hint="In gil, topping up included. 0 for no limit."
        >
          <KitNumberField
            v-bind="field"
            :model-value="form.maxGil"
            :min="0"
            @update:model-value="form.maxGil = $event ?? 0"
          />
        </KitFormField>
      </div>
    </FormSection>

    <FormSection title="The Pot" half>
      <KitFormField
        v-slot="field"
        label="Seed Gil"
        hint="What the venue starts the pot with, split with everything paid in."
      >
        <KitNumberField
          v-bind="field"
          :model-value="form.seedGil"
          :min="0"
          @update:model-value="form.seedGil = $event ?? 0"
        />
      </KitFormField>
      <div class="form-line">
        <KitFormField v-slot="field" label="Winner's Share (%)">
          <KitNumberField
            v-bind="field"
            :model-value="form.winnerPercent"
            :min="0"
            :max="100"
            @update:model-value="setWinnerPercent($event ?? 0)"
          />
        </KitFormField>
        <KitFormField v-slot="field" label="House's Share (%)">
          <KitNumberField
            v-bind="field"
            :model-value="form.housePercent"
            :min="0"
            :max="100"
            @update:model-value="setWinnerPercent(100 - ($event ?? 0))"
          />
        </KitFormField>
      </div>
      <p v-if="form.seedGil" class="text-sm text-muted">
        With the seed alone, the winner would take {{ formatGil(seedPrize) }}.
      </p>
    </FormSection>

    <FormSection title="Signing Up">
      <KitFormField
        v-slot="field"
        label="Sign-up Instructions"
        hint="Shown after a visitor signs up: how to pay, and who to. Nothing reaches the pot until a payment is recorded."
        group
      >
        <MarkdownEditor
          v-bind="field"
          v-model="form.signupInstructions"
          placeholder="Sign-up instructions"
        />
      </KitFormField>
      <FieldGroup
        label="Where to Pay"
        hint="A screenshot of the place to go to pay, shown under the instructions."
      >
        <ImagePicker v-model="form.payImage" />
      </FieldGroup>
    </FormSection>
  </RecordForm>
</template>
