<script setup lang="ts">
/**
 * One of a festival's raffles on the festival dashboard: what it is, whether it is
 * running, the visitor's own entry and how far it is paid, the winner once drawn,
 * and - while it runs - an entry form under the visitor's name.
 *
 * Entries merge on character + world, which is why the form has no name field: it
 * always enters as the visitor the dashboard knows, so buying more tickets adds to
 * the entry they already hold rather than starting a second one.
 */
import { computed, ref, useTemplateRef } from 'vue'
import {
  KitAlert,
  KitButton,
  KitDisclosure,
  KitFormField,
  KitNumberField,
  KitTurnstileWidget,
} from '@jwill89/shared-components-vue'
import MarkdownText from '@/components/common/MarkdownText.vue'
import StatusText from '@/components/common/ui/StatusText.vue'
import { useFestivalDashboardStore } from '@/stores/festivalDashboard'
import { raffleAcceptsSignups, raffleCostLabel, raffleEntryCost } from '@/stores/raffles'
import { assetUrl } from '@/lib/assets'
import { participantLabel } from '@/lib/participant'
import { PAYMENTS, STANDINGS } from '@/lib/records'
import type { FestivalRaffle } from '@/api/client'

const props = defineProps<{
  row: FestivalRaffle
  /** Cloudflare Turnstile site key ('' = the check is off). */
  turnstileSiteKey: string
}>()

const store = useFestivalDashboardStore()

const raffle = computed(() => props.row.raffle)
/** The raffle's pricing, in the shape the store's helpers read. */
const priced = computed(() => ({
  entryMode: raffle.value.entryMode,
  costPerEntry: raffle.value.costPerEntry,
  tierCosts: raffle.value.tierCosts,
}))
const held = computed(() => props.row.entry?.numEntries ?? 0)
/** Entries the visitor may still add: the allowance is per player, in total. */
const remaining = computed(() => Math.max(0, raffle.value.maxEntries - held.value))
const takesSignups = computed(() => raffleAcceptsSignups(priced.value))
const costLabel = computed(() => raffleCostLabel(priced.value))
const confirmation = computed(() => store.entered[raffle.value.id] ?? null)
const payment = computed(() =>
  props.row.entry ? (PAYMENTS[props.row.entry.paymentState] ?? null) : null,
)

const formOpen = ref(false)
const count = ref(1)
const turnstileToken = ref('')
const turnstile = useTemplateRef<InstanceType<typeof KitTurnstileWidget>>('turnstile')

/** The count actually sent: a whole number inside what the visitor may still add. */
const clamped = computed(() =>
  Math.min(Math.max(1, Math.floor(count.value || 1)), Math.max(1, remaining.value)),
)
/**
 * What the new tickets cost. Measured from the tickets already held, because on a
 * tiered raffle a 3rd ticket costs its own rung, not the 1st's.
 */
const addedCost = computed(
  () =>
    raffleEntryCost(priced.value, held.value + clamped.value) -
    raffleEntryCost(priced.value, held.value),
)

function toggleForm(): void {
  formOpen.value = !formOpen.value
  count.value = 1
  turnstileToken.value = ''
}

async function submit(): Promise<void> {
  const ok = await store.enterRaffle(raffle.value.id, clamped.value, turnstileToken.value)
  if (ok) {
    formOpen.value = false
    return
  }
  // The token is single-use, so a refused attempt needs a fresh one.
  turnstileToken.value = ''
  turnstile.value?.reset()
}
</script>

<template>
  <article :id="`festival-raffle-${raffle.id}`" class="festival-raffle card card--padded">
    <div class="festival-raffle-head">
      <img
        v-if="raffle.prizeImage"
        :src="assetUrl(raffle.prizeImage)"
        class="festival-raffle-prize"
        alt="Prize"
      />
      <div>
        <h3 class="festival-raffle-title">
          {{ raffle.title }}
          <StatusText v-if="row.running" tone="success" :icon="STANDINGS.open.icon">
            Running
          </StatusText>
          <StatusText v-else :icon="STANDINGS.closed.icon">Closed</StatusText>
        </h3>
        <p v-if="raffle.stallName" class="text-sm text-muted m-0">
          <font-awesome-icon :icon="['fad', 'store']" /> {{ raffle.stallName }}
        </p>
        <p class="text-sm text-muted m-0">
          <template v-if="costLabel">{{ costLabel }} - </template>{{ row.totalEntries }}
          {{ row.totalEntries === 1 ? 'entry' : 'entries' }} so far
        </p>
      </div>
    </div>

    <!-- The visitor's own standing in it. -->
    <p v-if="row.entry" class="festival-raffle-mine">
      <span>
        You hold <strong>{{ row.entry.numEntries }}</strong>
        {{ row.entry.numEntries === 1 ? 'entry' : 'entries' }}
      </span>
      <StatusText v-if="payment" :tone="payment.tone">
        {{ payment.label }}
        <template v-if="row.entry.paymentState === 'partial'">
          ({{ row.entry.paidEntries }}/{{ row.entry.numEntries }})
        </template>
      </StatusText>
    </p>

    <!-- Drawn. -->
    <KitAlert v-if="row.isWinner" tone="success" title="You won this raffle!"
      ><template #icon><font-awesome-icon :icon="['fad', 'champagne-glasses']" /></template
    ></KitAlert>
    <p v-else-if="row.winner" class="text-sm m-0">
      <font-awesome-icon :icon="['fad', 'trophy']" /> Won by
      <strong>{{ participantLabel(row.winner.characterName, row.winner.world) }}</strong>
    </p>

    <!-- Just entered here: what to send, and where. -->
    <div v-if="confirmation" class="festival-raffle-confirmation">
      <p class="m-0">
        <font-awesome-icon :icon="['fad', 'circle-check']" /> {{ confirmation.message }}
      </p>
      <p v-if="confirmation.amountDue > 0" class="text-lg text-highlight m-0">
        <strong>Amount due:</strong> {{ confirmation.amountDue.toLocaleString() }} gil
      </p>
      <MarkdownText
        v-if="confirmation.signupInstructions"
        class="game-details"
        :source="confirmation.signupInstructions"
      />
      <figure v-if="raffle.payImage" class="captioned-figure">
        <figcaption>Where to pay</figcaption>
        <img :src="assetUrl(raffle.payImage)" alt="Where to pay" />
      </figure>
    </div>

    <KitDisclosure
      v-if="raffle.description || raffle.rules || (!takesSignups && raffle.signupInstructions)"
      summary="About this raffle"
    >
      <MarkdownText v-if="raffle.description" class="game-details" :source="raffle.description" />
      <template v-if="raffle.rules">
        <h4 class="section-heading">Rules</h4>
        <MarkdownText class="game-details" :source="raffle.rules" />
      </template>
      <!-- A details-only raffle is entered elsewhere: these ARE how to enter. -->
      <template v-if="!takesSignups && raffle.signupInstructions">
        <h4 class="section-heading">How to enter</h4>
        <MarkdownText class="game-details" :source="raffle.signupInstructions" />
      </template>
    </KitDisclosure>

    <!-- Entering. -->
    <template v-if="row.running && takesSignups">
      <p v-if="!store.visitorName" class="text-sm text-muted m-0">
        Please enter your name at the top of the page to enter.
      </p>
      <p v-else-if="remaining === 0" class="text-sm text-muted m-0">
        You hold the most entries this raffle allows.
      </p>
      <KitButton v-else-if="!formOpen" variant="primary" size="small" @click="toggleForm">
        <template #icon><font-awesome-icon :icon="['fas', 'ticket']" /></template>
        {{ row.entry ? 'Add entries' : 'Enter this raffle' }}
      </KitButton>

      <form v-else class="festival-dash-form" @submit.prevent="submit">
        <p class="text-sm m-0">
          Entering as <strong>{{ store.visitorName }} @ {{ store.visitorWorld }}</strong>
        </p>
        <KitFormField
          v-if="remaining > 1"
          v-slot="field"
          :label="`Entries to add (up to ${remaining})`"
        >
          <KitNumberField
            v-bind="field"
            :model-value="count"
            :min="1"
            :max="remaining"
            @update:model-value="count = $event ?? 1"
          />
        </KitFormField>
        <p v-if="addedCost > 0" class="m-0">
          <strong>Cost:</strong> {{ addedCost.toLocaleString() }} gil
        </p>
        <KitTurnstileWidget
          v-if="turnstileSiteKey"
          ref="turnstile"
          v-model="turnstileToken"
          :site-key="turnstileSiteKey"
        />
        <div class="form-actions">
          <KitButton
            type="submit"
            variant="success"
            :loading="store.busy"
            :disabled="store.busy || (!!turnstileSiteKey && !turnstileToken)"
          >
            Enter
          </KitButton>
          <KitButton @click="toggleForm">Cancel</KitButton>
        </div>
      </form>
    </template>
  </article>
</template>
