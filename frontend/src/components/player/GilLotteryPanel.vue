<script setup lang="ts">
/**
 * One gil lottery as a visitor sees it: the pot and what the winner takes, how to
 * enter, where they stand, the winner once confirmed, and - while it runs - an entry
 * form. The lottery's own page and the festival dashboard both render it, and both
 * keep its pot live from their stream.
 *
 * Entries merge on character and world, so the form adds to an entry the visitor
 * already holds. On the dashboard the visitor is already known and the form doesn't
 * ask who they are. Nothing reaches the pot until staff record the payment, which is
 * why the confirmation says what to pay and how.
 */
import { computed, ref, useTemplateRef, watch } from 'vue'
import LoadingSpinner from '@/components/common/LoadingSpinner.vue'
import MarkdownText from '@/components/common/MarkdownText.vue'
import TurnstileWidget from '@/components/common/TurnstileWidget.vue'
import FormField from '@/components/common/ui/FormField.vue'
import FormSection from '@/components/common/ui/FormSection.vue'
import WorldPicker from '@/components/common/ui/WorldPicker.vue'
import {
  formatGil,
  gilLotteryChancesLabel,
  gilLotteryCostLabel,
  gilLotteryHeld,
  gilLotteryMode,
  gilLotteryRoomLeft,
  gilLotterySplitLabel,
  useGilLotteriesStore,
} from '@/stores/gilLotteries'
import { assetUrl } from '@/lib/assets'
import { formatServerTimestamp } from '@/lib/datetime'
import { participantLabel } from '@/lib/participant'
import type { GilLotteryEnterResult, GilLotteryStanding, PublicGilLottery } from '@/api/client'

const props = withDefaults(
  defineProps<{
    lottery: PublicGilLottery
    /** The visitor's own entry; null when they have none (or aren't known). */
    entry: GilLotteryStanding | null
    /** Who the visitor is, when the page knows: it fills the form in. */
    visitorName?: string
    visitorWorld?: string
    /** The visitor can't be changed here (the dashboard says who they are). */
    fixedVisitor?: boolean
    /** Cloudflare Turnstile site key ('' = the check is off). */
    turnstileSiteKey: string
    /**
     * The title's heading level: 4 under the dashboard's section heading, 3 right under
     * the lottery page's own title, so the outline never skips a level.
     */
    headingLevel?: 3 | 4
    /**
     * Shows the lottery's image as a thumbnail beside its title, as the dashboard's raffle
     * cards show their prize. The lottery's own page shows it full size above instead.
     */
    thumbnail?: boolean
  }>(),
  { visitorName: '', visitorWorld: '', fixedVisitor: false, headingLevel: 4, thumbnail: true },
)

const emit = defineEmits<{
  entered: [result: GilLotteryEnterResult, name: string, world: string]
}>()

/** Payment wording and badge tint, as on the raffles. */
const PAYMENT_LABELS: Record<string, { text: string; badge: string }> = {
  paid: { text: 'Paid', badge: 'badge--success' },
  partial: { text: 'Partly paid', badge: 'badge--warning' },
  unpaid: { text: 'Not paid yet', badge: 'badge--muted' },
}

const store = useGilLotteriesStore()

const single = computed(() => gilLotteryMode(props.lottery) === 'single')
const knownVisitor = computed(
  () => props.fixedVisitor && !!props.visitorName && !!props.visitorWorld,
)
const held = computed(() => (single.value ? props.entry?.gil : props.entry?.tickets) ?? 0)
const room = computed(() => gilLotteryRoomLeft(props.lottery, held.value))
/** The room left when the lottery limits it; null for no limit. */
const roomCap = computed(() => (Number.isFinite(room.value) ? room.value : null))
/** The least a visitor may add: a first single entry must reach the minimum. */
const least = computed(() =>
  single.value && held.value === 0 ? Math.max(props.lottery.minGil, 1) : 1,
)
const payment = computed(() =>
  props.entry ? (PAYMENT_LABELS[props.entry.paymentState] ?? null) : null,
)
const isWinner = computed(() => {
  const w = props.lottery.winner
  return (
    !!w &&
    !!props.entry &&
    w.characterName.toLowerCase() === props.entry.characterName.toLowerCase() &&
    w.world.toLowerCase() === props.entry.world.toLowerCase()
  )
})

/** The latest entry made here, to say what to pay. */
const confirmation = ref<GilLotteryEnterResult | null>(null)
const formOpen = ref(false)
/** The form's heading, a level under the panel's title, worded as the button that opens it. */
const formLevel = computed<4 | 5>(() => (props.headingLevel === 3 ? 4 : 5))
const formTitle = computed(() =>
  props.entry ? (single.value ? 'Add to My Entry' : 'Buy More Tickets') : 'Enter This Lottery',
)
const name = ref(props.visitorName)
const world = ref(props.visitorWorld)
const amount = ref(least.value)
const turnstileToken = ref('')
const turnstile = useTemplateRef<InstanceType<typeof TurnstileWidget>>('turnstile')

watch(
  () => [props.visitorName, props.visitorWorld] as const,
  ([n, w]) => {
    if (props.fixedVisitor || !name.value) {
      name.value = n
    }
    if (props.fixedVisitor || !world.value) {
      world.value = w
    }
  },
)

/** The amount actually sent: a whole number between the least and the room left. */
const clamped = computed(() =>
  Math.min(Math.max(least.value, Math.floor(amount.value || least.value)), room.value),
)
const cost = computed(() =>
  single.value ? clamped.value : clamped.value * props.lottery.ticketPrice,
)
const ready = computed(
  () =>
    !!name.value.trim() &&
    !!world.value.trim() &&
    room.value >= least.value &&
    (!props.turnstileSiteKey || !!turnstileToken.value),
)

function toggleForm(): void {
  formOpen.value = !formOpen.value
  amount.value = least.value
  turnstileToken.value = ''
}

async function submit(): Promise<void> {
  const n = name.value.trim()
  const w = world.value.trim()
  const result = await store.enter(props.lottery, {
    characterName: n,
    world: w,
    amount: clamped.value,
    turnstileToken: turnstileToken.value,
  })
  // The token is single-use, either way.
  turnstileToken.value = ''
  turnstile.value?.reset()
  if (result) {
    confirmation.value = result
    formOpen.value = false
    emit('entered', result, n, w)
  }
}
</script>

<template>
  <article :id="`gil-lottery-${lottery.id}`" class="festival-raffle card card--padded">
    <div class="festival-raffle-head">
      <img
        v-if="thumbnail && lottery.image"
        :src="assetUrl(lottery.image)"
        class="festival-raffle-prize"
        alt="Lottery"
      />
      <div>
        <component :is="`h${headingLevel}`" class="festival-raffle-title">
          <font-awesome-icon :icon="['fad', 'sack-dollar']" /> {{ lottery.title }}
          <span v-if="lottery.running" class="status-badge status-badge-open">running</span>
          <span v-else-if="lottery.status === 'closed'" class="status-badge status-badge-closed">
            closed
          </span>
        </component>
        <p v-if="lottery.stallName" class="text-sm text-muted m-0">
          <font-awesome-icon :icon="['fad', 'store']" /> {{ lottery.stallName }}
        </p>
      </div>
    </div>

    <!-- The pot, live. -->
    <div class="gil-lottery-pot" role="status" aria-live="polite">
      <span class="text-sm text-muted">{{
        lottery.status === 'closed' ? 'Final pot' : 'Pot'
      }}</span>
      <strong class="gil-lottery-pot-amount">{{ formatGil(lottery.pot) }}</strong>
      <span class="text-sm">
        The winner takes <strong>{{ formatGil(lottery.prize) }}</strong> ({{
          lottery.winnerPercent
        }}%)
      </span>
      <span class="text-sm text-muted">
        {{ gilLotteryChancesLabel(lottery) }} in the draw - {{ gilLotterySplitLabel(lottery) }}
      </span>
    </div>

    <p class="text-sm m-0">
      <strong>{{ gilLotteryCostLabel(lottery) }}</strong>
      <template v-if="!single && lottery.maxTickets">
        - up to {{ lottery.maxTickets }} {{ lottery.maxTickets === 1 ? 'ticket' : 'tickets' }} each
      </template>
      <template v-if="single"> - one entry each, one chance whatever you add</template>
      <template v-if="lottery.availableTo && lottery.running">
        - open until {{ formatServerTimestamp(lottery.availableTo) }}
      </template>
    </p>

    <!-- The visitor's own entry. -->
    <p v-if="entry" class="festival-raffle-mine">
      <span>
        You've entered <strong>{{ gilLotteryHeld(lottery, entry) }}</strong>
      </span>
      <span v-if="payment" :class="['badge', payment.badge]">{{ payment.text }}</span>
      <span v-if="entry.due > 0" class="text-sm">{{ formatGil(entry.due) }} to pay</span>
    </p>

    <!-- Drawn and confirmed. -->
    <div v-if="isWinner" class="callout">
      <font-awesome-icon :icon="['fad', 'champagne-glasses']" /> You won
      {{ formatGil(lottery.prize) }}!
    </div>
    <p v-else-if="lottery.winner" class="text-sm m-0">
      <font-awesome-icon :icon="['fad', 'trophy']" /> Won by
      <strong>{{ participantLabel(lottery.winner.characterName, lottery.winner.world) }}</strong>
    </p>

    <!-- Just entered here: what to pay, and how. -->
    <div v-if="confirmation" class="festival-raffle-confirmation">
      <p class="m-0">
        <font-awesome-icon :icon="['fad', 'circle-check']" /> {{ confirmation.message }}
      </p>
      <p v-if="confirmation.entry.due > 0" class="text-lg text-highlight m-0">
        <strong>Amount due:</strong> {{ formatGil(confirmation.entry.due) }}
      </p>
      <p class="text-sm m-0">It joins the pot once staff record your payment.</p>
      <MarkdownText
        v-if="confirmation.signupInstructions"
        class="game-details"
        :source="confirmation.signupInstructions"
      />
      <figure v-if="lottery.payImage" class="captioned-figure">
        <figcaption>Where to pay</figcaption>
        <img :src="assetUrl(lottery.payImage)" alt="Where to pay" />
      </figure>
    </div>

    <details v-if="lottery.description" class="festival-raffle-about">
      <summary>About this lottery</summary>
      <MarkdownText class="game-details" :source="lottery.description" />
    </details>

    <!-- Entering. -->
    <template v-if="lottery.running">
      <p v-if="room < least" class="text-sm text-muted m-0">
        Your entry is as large as this lottery allows.
      </p>
      <button v-else-if="!formOpen" type="button" class="btn-action btn-sm" @click="toggleForm">
        <font-awesome-icon :icon="['fas', 'ticket']" />
        {{ entry ? (single ? 'Add to my entry' : 'Buy more tickets') : 'Enter this lottery' }}
      </button>

      <form v-else class="festival-dash-form" @submit.prevent="submit">
        <FormSection :title="formTitle" :level="formLevel">
          <p v-if="knownVisitor" class="text-sm m-0">
            Entering as <strong>{{ participantLabel(visitorName, visitorWorld) }}</strong>
          </p>
          <template v-else>
            <FormField label="Character Name">
              <input v-model="name" autocomplete="off" />
            </FormField>
            <WorldPicker v-model="world" />
          </template>
          <label class="field">
            <span class="field-label">
              <template v-if="single">
                Gil to {{ entry ? 'add' : 'enter' }}
                <template v-if="roomCap !== null"> (up to {{ roomCap.toLocaleString() }})</template>
              </template>
              <template v-else>
                Tickets
                <template v-if="roomCap !== null"> (up to {{ roomCap }})</template>
              </template>
            </span>
            <input
              v-model.number="amount"
              type="number"
              :min="least"
              :max="roomCap ?? undefined"
              step="1"
            />
          </label>
          <p class="m-0"><strong>To pay:</strong> {{ formatGil(cost) }}</p>
          <TurnstileWidget
            v-if="turnstileSiteKey"
            ref="turnstile"
            :site-key="turnstileSiteKey"
            @verified="turnstileToken = $event"
            @expired="turnstileToken = ''"
            @error="turnstileToken = ''"
          />
          <div class="form-actions">
            <button type="submit" class="btn-confirm" :disabled="!ready || store.entering">
              <LoadingSpinner v-if="store.entering" label="Entering..." />
              <template v-else>Enter</template>
            </button>
            <button type="button" class="btn-neutral" @click="toggleForm">Cancel</button>
          </div>
        </FormSection>
      </form>
    </template>
    <p v-else-if="lottery.status === 'closed' && !lottery.winner" class="text-sm text-muted m-0">
      This lottery is closed.
    </p>
  </article>
</template>
