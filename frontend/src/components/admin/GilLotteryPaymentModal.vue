<script setup lang="ts">
/**
 * Records a payment against one gil lottery entry (admin). Only what is paid reaches
 * the pot and the draw, so this is where an entry starts to count.
 *
 * Entries merge per character and world, so one entry grows as a person buys more
 * tickets or tops their gil up. The payment box starts at all of it - paying in full
 * is the usual case at the booth - and can be dialed back for a part payment: so many
 * tickets, or so much gil, paid in all. A payment only moves forward; clearing it is
 * the undo.
 *
 * Rendered with `v-if` from GilLotteriesTab; emits `saved` after a successful write
 * and `close` otherwise.
 */
import { computed, ref } from 'vue'
import { KitButton, KitDialog, KitFormField, KitNumberField } from '@jwill89/shared-components-vue'
import {
  formatGil,
  gilLotteryHeld,
  gilLotteryMode,
  useGilLotteriesStore,
} from '@/stores/gilLotteries'
import { participantLabel } from '@/lib/participant'
import type { GilLottery, GilLotteryEntry } from '@/api/client'
import StatusText from '@/components/common/ui/StatusText.vue'

const props = defineProps<{ lottery: GilLottery; entry: GilLotteryEntry }>()
const emit = defineEmits<{ saved: []; close: [] }>()

const lotto = useGilLotteriesStore()

const single = computed(() => gilLotteryMode(props.lottery) === 'single')
/** What the entry holds, and has paid, in its unit (tickets, or gil). */
const held = computed(() => (single.value ? props.entry.gil : props.entry.tickets))
const alreadyPaid = computed(() => (single.value ? props.entry.paidGil : props.entry.paidTickets))
const state = computed(() => props.entry.paymentState)

/** How much of the entry is paid once this is recorded, in all. Starts at all of it. */
const paidTo = ref(held.value)

/** The box, normalized: past what is already paid, never past what it holds. */
const settled = computed(() =>
  Math.min(Math.max(Math.floor(paidTo.value) || held.value, alreadyPaid.value + 1), held.value),
)
const isPartPayment = computed(() => settled.value < held.value)
/** The gil this payment hands over. */
const payingNow = computed(() => {
  const more = settled.value - alreadyPaid.value
  return single.value ? more : more * props.lottery.ticketPrice
})

async function settle(): Promise<void> {
  if (await lotto.settleEntry(props.entry, isPartPayment.value ? settled.value : undefined)) {
    emit('saved')
  }
}

async function clearPayment(): Promise<void> {
  if (await lotto.unsettleEntry(props.entry)) {
    emit('saved')
  }
}
</script>

<template>
  <KitDialog
    open
    :title="participantLabel(entry.characterName, entry.world)"
    @update:open="emit('close')"
  >
    <ul class="stack mb-16">
      <li class="stack-row">
        <span class="stack-label">Entered</span>
        <strong>{{ gilLotteryHeld(lottery, entry) }}</strong>
        <StatusText v-if="state === 'partial'" tone="warning">
          {{ formatGil(entry.paidAmount) }} paid, {{ formatGil(entry.due) }} outstanding
        </StatusText>
        <StatusText v-else-if="state === 'paid'" tone="success">Fully paid</StatusText>
      </li>
      <li class="stack-row">
        <span class="stack-label">Paid into the pot</span>
        <strong>{{ formatGil(entry.paidAmount) }}</strong>
      </li>
      <li class="stack-row">
        <span class="stack-label">In the draw</span>
        <strong>{{ entry.chances }}</strong>
        <span v-if="single && entry.chances === 0 && lottery.minGil > 0" class="text-sm text-muted">
          counts once {{ formatGil(lottery.minGil) }} is paid
        </span>
      </li>
    </ul>

    <template v-if="state !== 'paid'">
      <KitFormField
        v-if="held > 1"
        v-slot="field"
        :label="single ? 'Gil Paid In All' : 'Tickets Paid For In All'"
        :hint="`Out of ${single ? formatGil(held) : held}. Lower it to record a part payment.`"
      >
        <KitNumberField
          v-bind="field"
          :model-value="paidTo"
          :min="alreadyPaid + 1"
          :max="held"
          @update:model-value="paidTo = $event ?? alreadyPaid + 1"
        />
      </KitFormField>
      <p class="mb-12">
        {{ isPartPayment ? 'This payment' : 'Outstanding' }}:
        <strong class="text-highlight">{{ formatGil(payingNow) }} due</strong>
      </p>
    </template>

    <template v-else>
      <p class="text-muted mb-12">
        Clearing this takes the entry's gil back out of the pot and the entry out of the draw.
      </p>
    </template>

    <template #footer>
      <template v-if="state !== 'paid'">
        <KitButton variant="success" :loading="lotto.settlingEntry" @click="settle">
          <template #icon><font-awesome-icon :icon="['fas', 'circle-check']" /></template> Mark Paid
        </KitButton>
        <KitButton
          v-if="state === 'partial'"
          variant="danger"
          :disabled="lotto.settlingEntry"
          @click="clearPayment"
        >
          Clear Payment
        </KitButton>
      </template>
      <template v-else>
        <KitButton variant="danger" :loading="lotto.settlingEntry" @click="clearPayment">
          Mark Unpaid
        </KitButton>
      </template>
    </template>
  </KitDialog>
</template>
