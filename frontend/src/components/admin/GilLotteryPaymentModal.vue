<script setup lang="ts">
/**
 * Records a payment against one gil lottery entry (admin). Only what is paid reaches
 * the pot and the draw, so this is where an entry starts to count.
 *
 * Entries merge per character and world, so one entry grows as a person buys more
 * tickets or tops their gil up. The payment box starts at all of it - paying in full
 * is the usual case at the booth - and can be dialled back for a part payment: so many
 * tickets, or so much gil, paid in all. A payment only moves forward; clearing it is
 * the undo.
 *
 * Rendered with `v-if` from GilLotteriesTab; emits `saved` after a successful write
 * and `close` otherwise.
 */
import { computed, ref } from 'vue'
import ModalOverlay from '@/components/common/ModalOverlay.vue'
import LoadingSpinner from '@/components/common/LoadingSpinner.vue'
import FormField from '@/components/common/ui/FormField.vue'
import {
  formatGil,
  gilLotteryHeld,
  gilLotteryMode,
  useGilLotteriesStore,
} from '@/stores/gilLotteries'
import { participantLabel } from '@/lib/participant'
import type { GilLottery, GilLotteryEntry } from '@/api/client'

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
  <ModalOverlay aria-label="Record payment" @close="emit('close')">
    <div class="flex-between mb-12">
      <h3>
        <font-awesome-icon :icon="['fad', 'coins']" />
        {{ participantLabel(entry.characterName, entry.world) }}
      </h3>
      <button type="button" class="btn-neutral btn-sm" @click="emit('close')">Close</button>
    </div>

    <ul class="stack mb-16">
      <li class="stack-row">
        <span class="stack-label">Entered</span>
        <strong>{{ gilLotteryHeld(lottery, entry) }}</strong>
        <span v-if="state === 'partial'" class="badge badge--warning">
          {{ formatGil(entry.paidAmount) }} paid, {{ formatGil(entry.due) }} outstanding
        </span>
        <span v-else-if="state === 'paid'" class="badge badge--success">Fully paid</span>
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
      <FormField
        v-if="held > 1"
        :label="single ? 'Gil Paid In All' : 'Tickets Paid For In All'"
        :help="`Out of ${single ? formatGil(held) : held}. Lower it to record a part payment.`"
      >
        <input
          v-model.number="paidTo"
          type="number"
          :min="alreadyPaid + 1"
          :max="held"
          step="1"
          :aria-label="single ? 'Gil paid in all' : 'Tickets paid for in all'"
        />
      </FormField>
      <p class="mb-12">
        {{ isPartPayment ? 'This payment' : 'Outstanding' }}:
        <strong class="text-highlight">{{ formatGil(payingNow) }} due</strong>
      </p>
      <div class="flex-toolbar">
        <button type="button" class="btn-confirm" :disabled="lotto.settlingEntry" @click="settle">
          <LoadingSpinner v-if="lotto.settlingEntry" label="Saving..." />
          <template v-else>
            <font-awesome-icon :icon="['fas', 'circle-check']" /> Mark Paid
          </template>
        </button>
        <button
          v-if="state === 'partial'"
          type="button"
          class="btn-danger"
          :disabled="lotto.settlingEntry"
          @click="clearPayment"
        >
          Clear Payment
        </button>
      </div>
    </template>

    <template v-else>
      <p class="text-muted mb-12">
        Clearing this takes the entry's gil back out of the pot and the entry out of the draw.
      </p>
      <button
        type="button"
        class="btn-danger"
        :disabled="lotto.settlingEntry"
        @click="clearPayment"
      >
        <LoadingSpinner v-if="lotto.settlingEntry" label="Saving..." />
        <template v-else>Mark Unpaid</template>
      </button>
    </template>
  </ModalOverlay>
</template>
