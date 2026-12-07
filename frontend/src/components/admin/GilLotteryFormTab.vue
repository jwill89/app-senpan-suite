<script setup lang="ts">
/**
 * Admin Gil Lottery create/edit form: what it is and how to pay (Markdown), where to
 * pay, the festival and stall it is filed under, its entry type and the amounts that
 * type uses, the seed, how the pot splits, and when visitors may enter.
 *
 * The entry type decides which amounts exist at all:
 *   Ticket Entry - a ticket price, and the most tickets one person may hold.
 *   Single Entry - the least and the most one person's entry may be.
 * Once a lottery has entries the server keeps its type and ticket price, since what
 * was paid is counted in them.
 *
 * Hosted as a Back sub-page of the manager (GilLotteriesTab): it emits `saved` on a
 * successful save and `cancel` to go back.
 */
import { computed, onMounted } from 'vue'
import LoadingSpinner from '@/components/common/LoadingSpinner.vue'
import MarkdownEditor from '@/components/common/MarkdownEditor.vue'
import AdminPanel from '@/components/common/ui/AdminPanel.vue'
import SubPageHeader from '@/components/common/ui/SubPageHeader.vue'
import FormField from '@/components/common/ui/FormField.vue'
import FormSection from '@/components/common/ui/FormSection.vue'
import FormRow from '@/components/common/ui/FormRow.vue'
import FormActions from '@/components/common/ui/FormActions.vue'
import ImagePicker from '@/components/common/ui/ImagePicker.vue'
import FestivalStallPicker from '@/components/common/ui/FestivalStallPicker.vue'
import { formatGil, useGilLotteriesStore } from '@/stores/gilLotteries'
import { GIL_LOTTERY_MODES, type GilLotteryMode } from '@/types/api'

const emit = defineEmits<{ saved: []; cancel: [] }>()
const lotto = useGilLotteriesStore()

onMounted(() => lotto.loadFormSources())

const form = computed(() => lotto.lotteryForm)
const mode = computed<GilLotteryMode>(() =>
  form.value?.entryMode === 'single' ? 'single' : 'ticket',
)
const modeHelp = computed(() => GIL_LOTTERY_MODES.find((m) => m.value === mode.value)?.help ?? '')

function setMode(value: GilLotteryMode): void {
  if (form.value) {
    form.value.entryMode = value
  }
}

/** Setting one share sets the other, so the two always make 100. */
function setWinnerPercent(value: number): void {
  if (form.value && Number.isFinite(value)) {
    const pct = Math.min(Math.max(Math.round(value), 0), 100)
    form.value.winnerPercent = pct
    form.value.housePercent = 100 - pct
  }
}
function setHousePercent(value: number): void {
  if (form.value && Number.isFinite(value)) {
    const pct = Math.min(Math.max(Math.round(value), 0), 100)
    form.value.housePercent = pct
    form.value.winnerPercent = 100 - pct
  }
}

const sharesTotal = computed(() =>
  form.value ? (form.value.winnerPercent || 0) + (form.value.housePercent || 0) : 0,
)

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
  <AdminPanel>
    <SubPageHeader
      :icon="['fad', 'plus']"
      :title="`${form && form.id ? 'Edit' : 'New'} Gil Lottery`"
      @back="cancel"
    />
    <template v-if="form">
      <FormSection title="Lottery">
        <FormField label="Title" required>
          <input v-model="form.title" placeholder="Lottery Title" aria-label="Lottery title" />
        </FormField>
        <FormField label="Description">
          <MarkdownEditor
            v-model="form.description"
            min-height="120px"
            placeholder="Description (supports markdown - bold, italics, lists, links...)"
          />
        </FormField>
        <FormField
          label="Lottery Image"
          help="Shown on the lottery's card, here and on the public list of lotteries. Pick from any image category."
        >
          <ImagePicker v-model="form.image" />
        </FormField>
        <FestivalStallPicker
          :maps="lotto.festivalMaps"
          :stalls="lotto.mapStalls"
          :festival-map-id="form.festivalMapId"
          :occupant-id="form.occupantId"
          festival-help="Optional. Shows the lottery and its pot on that festival's dashboard."
          stall-help="Optional. The stall running it - its panel on the map links here while the lottery is open and inside its dates."
          @update:festival-map-id="lotto.setFestivalMap($event)"
          @update:occupant-id="setOccupant"
        />
      </FormSection>

      <FormSection title="Signing Up">
        <FormRow>
          <FormField label="Available From" help="When visitors may start entering.">
            <input v-model="form.availableFrom" type="datetime-local" aria-label="Available from" />
          </FormField>
          <FormField
            label="Available To"
            help="When visitors stop entering. Staff can still add entries until it closes."
          >
            <input v-model="form.availableTo" type="datetime-local" aria-label="Available to" />
          </FormField>
        </FormRow>
        <FormField
          label="Sign-Up Instructions"
          help="Shown after a visitor signs up: how to pay, and who to trade the gil to. Nothing reaches the pot until a payment is recorded."
        >
          <MarkdownEditor
            v-model="form.signupInstructions"
            min-height="120px"
            placeholder="Sign-up instructions (supports markdown)"
          />
        </FormField>
        <FormField
          label="Where to Pay"
          help="Usually a screenshot of where in the area to go to pay. Shown beneath the sign-up instructions."
        >
          <ImagePicker v-model="form.payImage" />
        </FormField>
      </FormSection>

      <FormSection title="Entries and Pot">
        <!-- Entry type: decides which amounts below exist at all. -->
        <FormField label="Entry Type" :help="modeHelp">
          <div class="toggle-group">
            <button
              v-for="m in GIL_LOTTERY_MODES"
              :key="m.value"
              type="button"
              class="toggle-btn"
              :class="{ 'is-active': mode === m.value }"
              :aria-pressed="mode === m.value"
              @click="setMode(m.value)"
            >
              {{ m.label }}
            </button>
          </div>
        </FormField>
        <FormRow v-if="mode === 'ticket'">
          <FormField label="Ticket Price" help="In gil. What every ticket adds to the pot.">
            <input
              v-model.number="form.ticketPrice"
              type="number"
              min="1"
              step="1"
              aria-label="Ticket price"
            />
          </FormField>
          <FormField label="Max Tickets Per Person" help="0 for no limit.">
            <input
              v-model.number="form.maxTickets"
              type="number"
              min="0"
              max="10000"
              step="1"
              aria-label="Max tickets per person"
            />
          </FormField>
        </FormRow>
        <FormRow v-else>
          <FormField label="Minimum Entry" help="In gil. The least one person may enter with.">
            <input
              v-model.number="form.minGil"
              type="number"
              min="0"
              step="1"
              aria-label="Minimum entry"
            />
          </FormField>
          <FormField
            label="Maximum Entry"
            help="In gil. The most one person's entry may come to, topping up included; 0 for no limit."
          >
            <input
              v-model.number="form.maxGil"
              type="number"
              min="0"
              step="1"
              aria-label="Maximum entry"
            />
          </FormField>
        </FormRow>
        <FormField
          label="Seed Gil"
          help="What the venue starts the pot with. It is split with everything paid in."
        >
          <input
            v-model.number="form.seedGil"
            type="number"
            min="0"
            step="1"
            aria-label="Seed gil"
          />
        </FormField>
        <FormRow>
          <FormField label="Winner's Share (%)">
            <input
              :value="form.winnerPercent"
              type="number"
              min="0"
              max="100"
              step="1"
              aria-label="Winner's share in percent"
              @input="setWinnerPercent(($event.target as HTMLInputElement).valueAsNumber)"
            />
          </FormField>
          <FormField label="House's Share (%)">
            <input
              :value="form.housePercent"
              type="number"
              min="0"
              max="100"
              step="1"
              aria-label="House's share in percent"
              @input="setHousePercent(($event.target as HTMLInputElement).valueAsNumber)"
            />
          </FormField>
        </FormRow>
        <p v-if="sharesTotal !== 100" class="form-alert form-alert-danger" role="alert">
          The two shares must add up to 100%; they add up to {{ sharesTotal }}%.
        </p>
        <p v-else-if="form.seedGil" class="text-sm text-muted">
          With the seed alone, the winner would take {{ formatGil(seedPrize) }}.
        </p>
      </FormSection>

      <FormActions align="start">
        <button type="button" class="btn-neutral" :disabled="lotto.saving" @click="cancel">
          Cancel
        </button>
        <button
          type="button"
          class="btn-confirm"
          :disabled="!form.title.trim() || sharesTotal !== 100 || lotto.saving"
          @click="save"
        >
          <LoadingSpinner v-if="lotto.saving" label="Saving..." />
          <template v-else>Save Lottery</template>
        </button>
      </FormActions>
    </template>
  </AdminPanel>
</template>
