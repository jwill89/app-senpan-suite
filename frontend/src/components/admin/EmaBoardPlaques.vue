<script setup lang="ts">
/**
 * A board's plaques, as staff work them. They stay workable once the board closes.
 *
 *   - Waiting for Review: the plaques designed on the site, each opening larger for a closer
 *     look. Approving posts one to its day's Discord channel and deletes the stored image;
 *     rejecting just deletes it, and frees the day for another try.
 *   - Artist Requests: what visitors asked the artist for, the finished ones hidden until
 *     asked for. A finished plaque is posted from here, or marked complete when the artist
 *     posted it by hand.
 *   - Every Plaque: the board's whole record.
 */
import { computed, ref, watch } from 'vue'
import {
  KitButton,
  KitCheckbox,
  KitDataTable,
  KitEmptyState,
  KitLightbox,
  KitLoadingState,
  type KitBadgeTone,
  type KitColumn,
} from '@jwill89/shared-components-vue'
import MomentText from '@/components/common/ui/MomentText.vue'
import StatusText from '@/components/common/ui/StatusText.vue'
import EmaRequestPostModal from './EmaRequestPostModal.vue'
import EmaReviewButtons from './EmaReviewButtons.vue'
import { useEmaStore } from '@/stores/ema'
import { assetUrl } from '@/lib/assets'
import { momentLabel } from '@/lib/datetime'
import { participantLabel } from '@/lib/participant'
import { ACTIONS, momentColumn } from '@/lib/tables'
import type { EmaBoard, EmaPlaque } from '@/api/client'

defineProps<{ board: EmaBoard }>()
const ema = useEmaStore()

function nameOf(p: EmaPlaque): string {
  return participantLabel(p.characterName, p.world)
}

// -- The review queue ---------------------------------------------------------
/** The plaque opened larger. */
const viewingId = ref<number | null>(null)
/** It stays open only while it waits for review, so a decision closes it. */
const viewing = computed(
  () => ema.pendingPlaques.find((p) => p.id === viewingId.value && p.image) ?? null,
)
// Approved, rejected or decided at another console: nothing left to look at.
watch(viewing, (p) => {
  if (!p) {
    viewingId.value = null
  }
})

// -- The artist's requests ----------------------------------------------------
/** The request whose finished plaque is being posted. */
const posting = ref<EmaPlaque | null>(null)
/** The table is what's left to make, until the finished ones are asked for. */
const showFinished = ref(false)

const toMake = computed(() => ema.artistRequests.filter((r) => r.status !== 'complete'))
const requests = computed(() => (showFinished.value ? ema.artistRequests : toMake.value))

// -- The tables ---------------------------------------------------------------
const STATUS: Record<EmaPlaque['status'], { label: string; tone: KitBadgeTone }> = {
  pending: { label: 'Waiting for review', tone: 'warning' },
  posting: { label: 'Posting', tone: 'warning' },
  posted: { label: 'Posted', tone: 'success' },
  rejected: { label: 'Rejected', tone: 'neutral' },
  requested: { label: 'With the artist', tone: 'info' },
  complete: { label: 'Artist finished', tone: 'success' },
}

const WHO: KitColumn<EmaPlaque> = {
  key: 'characterName',
  label: 'Character',
  rowHeader: true,
  sortable: true,
  text: nameOf,
}
const DAY: KitColumn<EmaPlaque> = {
  key: 'windowLabel',
  label: 'Day',
  sortable: true,
  filter: true,
}

const requestColumns: KitColumn<EmaPlaque>[] = [
  WHO,
  DAY,
  { key: 'description', label: 'Asked For' },
  momentColumn('createdAt', 'Asked', (p) => p.createdAt),
  ACTIONS,
]

const recordColumns: KitColumn<EmaPlaque>[] = [
  WHO,
  DAY,
  {
    key: 'kind',
    label: 'Made',
    sortable: true,
    filter: true,
    text: (p) => (p.kind === 'site' ? 'On the site' : 'By the artist'),
  },
  {
    key: 'status',
    label: 'Status',
    sortable: true,
    filter: true,
    text: (p) => STATUS[p.status].label,
  },
  { key: 'reviewedBy', label: 'Reviewed By', sortable: true, text: (p) => p.reviewedBy || '-' },
  momentColumn('createdAt', 'Sent', (p) => p.createdAt),
]
</script>

<template>
  <div class="record-sections">
    <section>
      <h2 class="section-heading">
        <font-awesome-icon :icon="['fad', 'clipboard-list']" />
        Waiting for Review ({{ ema.pendingPlaques.length }})
      </h2>
      <KitLoadingState
        v-if="ema.plaquesLoading && !ema.plaques.length"
        label="Loading plaques..."
      />
      <template v-else-if="ema.pendingPlaques.length">
        <p class="text-muted text-sm mb-12">
          Approving posts a plaque to its day's Discord channel under the character's name.
          Rejecting deletes it, and that person can send another.
        </p>
        <div class="ema-review-grid">
          <article
            v-for="p in ema.pendingPlaques"
            :key="p.id"
            class="card card--padded ema-review-card"
          >
            <button
              v-if="p.image"
              type="button"
              class="zoom-thumb"
              :aria-label="`Open ${nameOf(p)}'s plaque larger`"
              @click="viewingId = p.id"
            >
              <img :src="assetUrl(p.image)" class="ema-review-image" alt="" />
            </button>
            <p class="m-0">
              <strong>{{ nameOf(p) }}</strong>
            </p>
            <p class="text-muted text-sm m-0">
              {{ p.windowLabel }}<br />Sent {{ momentLabel(p.createdAt) }}
            </p>
            <EmaReviewButtons :plaque="p" />
          </article>
        </div>
      </template>
      <KitEmptyState v-else title="Nothing waiting for review" />

      <!-- One plaque as large as the window allows, to check what a tile shrinks before deciding. -->
      <KitLightbox
        v-if="viewing"
        open
        :images="[
          {
            src: assetUrl(viewing.image),
            alt: `${nameOf(viewing)}'s plaque`,
            caption: `${nameOf(viewing)}: ${viewing.windowLabel}, sent ${momentLabel(viewing.createdAt)}`,
          },
        ]"
        @update:open="viewingId = null"
      >
        <template #actions><EmaReviewButtons :plaque="viewing" /></template>
      </KitLightbox>
    </section>

    <section v-if="board.allowArtist || ema.artistRequests.length">
      <div class="form-box-head">
        <h2 class="section-heading">
          <font-awesome-icon :icon="['fad', 'palette']" /> Artist Requests ({{ toMake.length }} to
          make)
        </h2>
        <KitCheckbox v-if="ema.artistRequests.length" v-model="showFinished">
          Show finished
        </KitCheckbox>
      </div>
      <KitDataTable
        :rows="requests"
        :columns="requestColumns"
        row-key="id"
        label="Artist requests"
        stack-below="57rem"
        :page-size="25"
        :loading="ema.plaquesLoading && !ema.plaques.length"
        :empty-title="ema.artistRequests.length ? 'Nothing left to make' : 'No requests yet'"
        no-match-title="No requests for that day"
      >
        <template #cell-description="{ row }">
          <span class="ema-request-text">{{ row.description }}</span>
        </template>
        <template #cell-actions="{ row }">
          <StatusText v-if="row.status === 'posting'" tone="warning">Posting</StatusText>
          <div v-else class="record-buttons">
            <template v-if="row.status === 'requested'">
              <KitButton size="small" variant="primary" @click="posting = row">
                <template #icon><font-awesome-icon :icon="['fab', 'discord']" /></template>
                Post Plaque
              </KitButton>
              <KitButton
                size="small"
                variant="success"
                title="Marks it done without posting, for a plaque you posted yourself"
                @click="ema.setRequestComplete(row, true)"
              >
                <template #icon><font-awesome-icon :icon="['fas', 'circle-check']" /></template>
                Complete
              </KitButton>
            </template>
            <KitButton
              v-else
              size="small"
              title="Puts it back in the list"
              @click="ema.setRequestComplete(row, false)"
            >
              <template #icon><font-awesome-icon :icon="['fas', 'arrow-rotate-left']" /></template>
              Undo
            </KitButton>
          </div>
        </template>
        <template #cell-createdAt="{ row }">
          <MomentText :text="momentLabel(row.createdAt)" />
        </template>
      </KitDataTable>
    </section>

    <section>
      <h2 class="section-heading">
        <font-awesome-icon :icon="['fad', 'torii-gate']" /> Every Plaque ({{ ema.plaques.length }})
      </h2>
      <KitDataTable
        :rows="ema.plaques"
        :columns="recordColumns"
        row-key="id"
        label="Every plaque"
        stack-below="48rem"
        :page-size="25"
        :searchable="ema.plaques.length > 10"
        :loading="ema.plaquesLoading && !ema.plaques.length"
        empty-title="No plaques yet"
        no-match-title="No plaques match"
      >
        <template #cell-status="{ row }">
          <StatusText :tone="STATUS[row.status].tone">{{ STATUS[row.status].label }}</StatusText>
        </template>
        <template #cell-createdAt="{ row }">
          <MomentText :text="momentLabel(row.createdAt)" />
        </template>
      </KitDataTable>
    </section>

    <EmaRequestPostModal v-if="posting" :request="posting" @close="posting = null" />
  </div>
</template>
