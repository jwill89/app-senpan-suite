<script setup lang="ts">
/**
 * A player's Garapon: their remaining draws, the drum wheel (while the garapon is
 * open), the grand-prize showcase, the other prizes, the event details, and their
 * own draw record. Spinning the drum performs an authoritative draw; the win
 * reveals as the ball lands. After the garapon closes - or once draws run out -
 * the wheel disappears and the panel is a read-only record.
 *
 * It renders the garapon store's loaded public state, so the drawing page
 * (views/GaraponView) and the festival dashboard show one and the same drum. The
 * dashboard may load a drum with no player - the visitor has no drawing link on
 * this device - and then the panel is the prize list alone. Given the room (the
 * dashboard), the drum sits beside the prizes rather than above them.
 */
import { computed } from 'vue'
import { KitAlert, KitDataTable, type KitColumn } from '@jwill89/shared-components-vue'
import MarkdownText from '@/components/common/MarkdownText.vue'
import BallSwatch from '@/components/common/ui/BallSwatch.vue'
import MomentText from '@/components/common/ui/MomentText.vue'
import GaraponWheel from '@/components/player/GaraponWheel.vue'
import { useGaraponsStore } from '@/stores/garapons'
import { assetUrl } from '@/lib/assets'
import { formatServerTimestamp } from '@/lib/datetime'
import type { GaraponDrawResult } from '@/api/client'

const props = withDefaults(
  defineProps<{
    /** The drawing token: the capability the draw endpoint is called with. */
    token: string
    /** Show the garapon's own description; the dashboard leaves it out. */
    showDetails?: boolean
  }>(),
  { showDetails: true },
)

const emit = defineEmits<{
  /** A draw landed and was committed to the record. */
  drawn: [resp: GaraponDrawResult]
}>()

const garapons = useGaraponsStore()

const isClosed = computed(() => garapons.publicGarapon?.status === 'closed')

/** Called by the wheel when the player taps it: clears the prior win + draws. */
function onDraw(): Promise<GaraponDrawResult | null> {
  garapons.lastWin = null
  return garapons.draw(props.token)
}

/** Called by the wheel once the ball lands: commit the win to the record. */
function onSettled(resp: GaraponDrawResult): void {
  garapons.commitDraw(resp)
  emit('drawn', resp)
}

/** Whether there is a drum or a standing to show beside the prizes. */
const hasStage = computed(() => !!garapons.publicPlayer || isClosed.value || !!garapons.lastWin)

/** The visitor's own draws, each keyed by its place, since a draw has no id of its own. */
const draws = computed(() => garapons.publicDraws.map((draw, place) => ({ ...draw, place })))

const BALL = { key: 'ball', label: 'Ball', align: 'center', sortable: false } as const
const PRIZE_COLUMNS: KitColumn<(typeof garapons.otherPrizes)[number]>[] = [
  BALL,
  { key: 'name', label: 'Prize', sortable: false, rowHeader: true },
]
const DRAW_COLUMNS: KitColumn<(typeof draws.value)[number]>[] = [
  BALL,
  { key: 'prizeName', label: 'Prize', sortable: false, rowHeader: true },
  { key: 'drawnAt', label: 'When', align: 'end', sortable: false },
]

function when(ts: string | null): string {
  return ts ? formatServerTimestamp(ts) : ''
}
</script>

<template>
  <div v-if="garapons.publicGarapon" :class="{ 'two-pane': hasStage }">
    <div class="two-pane-grid">
      <div v-if="hasStage" class="two-pane-main">
        <!-- Whose link this is -->
        <p v-if="garapons.publicPlayer" class="lead-line">
          <font-awesome-icon :icon="['fad', 'user']" /> Drawing for
          <strong>{{ garapons.publicPlayer.playerName }}</strong>
        </p>

        <!-- Status / remaining draws. With no player there is no allowance to state:
         the dashboard shows a drum before the visitor has a link for it. -->
        <p v-if="garapons.publicPlayer || isClosed" class="lead-line lead-line--tally">
          <template v-if="isClosed">
            <font-awesome-icon :icon="['fad', 'lock']" /> This garapon has closed.
          </template>
          <template v-else-if="garapons.drawsRemaining > 0">
            <strong>{{ garapons.drawsRemaining }}</strong> of
            {{ garapons.publicPlayer?.maxDraws }} draw{{
              garapons.publicPlayer?.maxDraws === 1 ? '' : 's'
            }}
            remaining
          </template>
          <template v-else>
            <font-awesome-icon :icon="['fad', 'circle-check']" /> You've used all your draws.
          </template>
        </p>

        <!-- Congratulations banner -->
        <KitAlert v-if="garapons.lastWin" tone="success" live title="Congratulations!">
          <template #icon><font-awesome-icon :icon="['fad', 'champagne-glasses']" /></template>
          You've won <BallSwatch :color="garapons.lastWin.ballColor" />
          <strong>{{ garapons.lastWin.prizeName }}</strong>.
        </KitAlert>

        <!-- The drum (open + a link to draw with) -->
        <div v-if="!isClosed && garapons.publicPlayer" class="garapon-wheel-wrap">
          <GaraponWheel :disabled="!garapons.canDraw" :perform-draw="onDraw" @settled="onSettled" />
        </div>
      </div>

      <div class="two-pane-aside">
        <!-- Grand prize showcase -->
        <div v-if="garapons.grandPrize" class="mb-16">
          <h2 class="section-heading">
            <font-awesome-icon :icon="['fad', 'trophy']" /> Grand Prize
          </h2>
          <div class="garapon-grand">
            <img
              v-if="garapons.publicGarapon.grandPrizeImage"
              :src="assetUrl(garapons.publicGarapon.grandPrizeImage)"
              class="garapon-grand-img"
              alt="Grand prize"
            />
            <div class="garapon-grand-meta">
              <BallSwatch :color="garapons.grandPrize.ballColor" size="lg" />
              <span class="garapon-grand-name">{{ garapons.grandPrize.name }}</span>
            </div>
          </div>
        </div>

        <!-- Details (markdown) -->
        <MarkdownText
          v-if="showDetails && garapons.publicGarapon.details"
          class="game-details mb-16"
          :source="garapons.publicGarapon.details"
        />

        <!-- Other prizes -->
        <div v-if="garapons.otherPrizes.length" class="mb-16">
          <h2 class="section-heading">
            <font-awesome-icon :icon="['fad', 'gift']" /> Other Prizes
          </h2>
          <KitDataTable
            :rows="garapons.otherPrizes"
            :columns="PRIZE_COLUMNS"
            row-key="id"
            label="Other prizes"
          >
            <template #cell-ball="{ row }"><BallSwatch :color="row.ballColor" /></template>
          </KitDataTable>
        </div>

        <!-- Player's record -->
        <div v-if="garapons.publicDraws.length" class="mb-16">
          <h2 class="section-heading">
            <font-awesome-icon :icon="['fad', 'clipboard-list']" /> Your Prizes
          </h2>
          <KitDataTable :rows="draws" :columns="DRAW_COLUMNS" row-key="place" label="Your prizes">
            <template #cell-ball="{ row }"><BallSwatch :color="row.ballColor" /></template>
            <template #cell-drawnAt="{ row }">
              <MomentText :text="when(row.drawnAt)" />
            </template>
          </KitDataTable>
        </div>
      </div>
    </div>
  </div>
</template>
