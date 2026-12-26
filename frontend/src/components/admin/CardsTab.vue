<script setup lang="ts">
/**
 * Admin Cards tab - generate cards (batch or a single named card), search, and
 * manage them in a table (board id, player name, created date, status and
 * actions). A card's ID opens the board preview dialog, where its player and
 * details are edited.
 */
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  KitButton,
  KitDataTable,
  KitIconButton,
  KitNumberField,
  KitTextField,
  type KitColumn,
  type KitSort,
} from '@jwill89/shared-components-vue'
import AdminPanel from '@/components/common/ui/AdminPanel.vue'
import MomentText from '@/components/common/ui/MomentText.vue'
import StatusText from '@/components/common/ui/StatusText.vue'
import type { CardSummary } from '@/api/client'
import { momentLabel } from '@/lib/datetime'
import { ACTIONS, momentColumn } from '@/lib/tables'
import { useCardsStore } from '@/stores/cards'
import { useUiStore } from '@/stores/ui'

const cards = useCardsStore()
const selectedCards = ref<(string | number)[]>([])

/** Bulk-delete the checked cards, then drop the now-stale selection. */
async function deleteSelectedCards(): Promise<void> {
  const done = await cards.deleteCards(selectedCards.value.map(String))
  if (done) {
    selectedCards.value = []
  }
}
const ui = useUiStore()
const router = useRouter()

const sort = ref<KitSort | null>({ key: 'createdAt', direction: 'descending' })

/** What marks a card out, as its Status cell says it. */
function statusWords(card: CardSummary): string {
  const custom = { pending: 'Awaiting approval', approved: 'Custom' }
  return [card.customStatus && custom[card.customStatus], card.protected && 'Protected']
    .filter(Boolean)
    .join(', ')
}

const columns: KitColumn<CardSummary>[] = [
  { key: 'id', label: 'Board ID', sortable: true, rowHeader: true },
  { key: 'playerName', label: 'Player', sortable: true, text: (card) => card.playerName || '-' },
  momentColumn('createdAt', 'Created', (card) => card.createdAt),
  { key: 'status', label: 'Status', sortable: true, text: statusWords },
  ACTIONS,
]

/** Copies a card's full playable URL (origin + /play/:cardId) to the clipboard. */
function copyCardUrl(id: string): void {
  const href = router.resolve({ name: 'player', params: { cardId: id } }).href
  ui.copyToClipboard(window.location.origin + href)
}
</script>

<template>
  <div class="tab-body">
    <AdminPanel title="Manage Cards" :icon="['fad', 'id-card']">
      <!-- All generation controls on one line (wraps on narrow widths): a batch
           count generator and a single named-card generator. -->
      <div class="flex-toolbar mb-20">
        <span class="text-muted">Generate</span>
        <KitNumberField
          :model-value="cards.generateCount"
          aria-label="Number of cards"
          :min="1"
          :max="500"
          @update:model-value="cards.generateCount = $event ?? 1"
        />
        <span class="text-muted">cards</span>
        <KitButton variant="primary" :loading="cards.generating" @click="cards.generateCards()">
          Generate
        </KitButton>

        <span class="text-muted">or one for</span>
        <KitTextField
          v-model="cards.singleCardName"
          class="cards-name-input"
          aria-label="Player name for the new card"
          placeholder="Player name"
          maxlength="100"
          @keyup.enter="cards.generateSingleCard()"
        />
        <KitButton
          variant="primary"
          :loading="cards.generatingSingle"
          :disabled="cards.generatingSingle || !cards.singleCardName.trim()"
          @click="cards.generateSingleCard()"
        >
          Generate card
        </KitButton>
      </div>

      <KitDataTable
        v-model:search="cards.cardSearchQuery"
        v-model:page="cards.cardsPage"
        v-model:page-size="cards.cardsPerPage"
        v-model:sort="sort"
        v-model:selected="selectedCards"
        :rows="cards.cards"
        :columns="columns"
        row-key="id"
        label="Cards"
        searchable
        search-label="Search by ID or player"
        :matches="cards.cardMatches"
        :page-sizes="[10, 25, 50, 100]"
        selectable
        stack-below="52rem"
        :loading="cards.cardsLoading"
        loading-label="Loading cards..."
        empty-title="No cards yet"
        empty-message="Generate some above."
        no-match-title="No cards match the search"
      >
        <template v-if="cards.cards.length" #toolbar>
          <KitButton v-if="selectedCards.length" variant="danger" @click="deleteSelectedCards">
            <template #icon><font-awesome-icon :icon="['fas', 'trash']" /></template>
            Delete {{ selectedCards.length }} Selected
          </KitButton>
          <KitButton
            variant="danger"
            title="Deletes every card that isn't protected"
            @click="cards.deleteAllCards()"
          >
            <template #icon><font-awesome-icon :icon="['fas', 'trash']" /></template>
            Delete All
          </KitButton>
        </template>
        <template #cell-id="{ row }">
          <button type="button" class="record-open" @click="cards.openCardPreview(row.id)">
            {{ row.id }}
          </button>
        </template>
        <template #cell-createdAt="{ row }">
          <MomentText :text="momentLabel(row.createdAt)" />
        </template>
        <template #cell-status="{ row }">
          <span v-if="statusWords(row)" class="status-line">
            <StatusText
              v-if="row.customStatus === 'pending'"
              tone="warning"
              :icon="['far', 'star']"
            >
              Awaiting approval
            </StatusText>
            <StatusText v-else-if="row.customStatus" tone="success" :icon="['fas', 'star']">
              Custom
            </StatusText>
            <StatusText v-if="row.protected" tone="info" :icon="['fas', 'table-cells-lock']">
              Protected
            </StatusText>
          </span>
          <template v-else>-</template>
        </template>
        <template #cell-actions="{ row }">
          <div class="record-buttons">
            <KitIconButton
              v-if="row.customStatus === 'pending'"
              variant="success"
              size="small"
              :label="`Approve ${row.id}`"
              title="Approve custom card"
              @click="cards.approveCard(row.id)"
            >
              <font-awesome-icon :icon="['fas', 'circle-check']" />
            </KitIconButton>
            <KitIconButton
              variant="secondary"
              size="small"
              :label="`Protect ${row.id}`"
              :title="row.protected ? 'Unprotect (allow Delete All)' : 'Protect from Delete All'"
              :pressed="row.protected"
              @click="cards.setProtected(row.id, !row.protected)"
            >
              <font-awesome-icon :icon="['fas', 'table-cells-lock']" />
            </KitIconButton>
            <KitIconButton
              variant="secondary"
              size="small"
              :label="`View or edit ${row.id}`"
              title="View / edit board"
              @click="cards.openCardPreview(row.id)"
            >
              <font-awesome-icon :icon="['fas', 'eye']" />
            </KitIconButton>
            <KitIconButton
              variant="secondary"
              size="small"
              :label="`Copy the ID ${row.id}`"
              title="Copy ID"
              @click="ui.copyToClipboard(row.id)"
            >
              <font-awesome-icon :icon="['fas', 'copy']" />
            </KitIconButton>
            <KitIconButton
              variant="secondary"
              size="small"
              :label="`Copy the link to play ${row.id}`"
              title="Copy link"
              @click="copyCardUrl(row.id)"
            >
              <font-awesome-icon :icon="['fas', 'link']" />
            </KitIconButton>
            <KitIconButton
              variant="danger"
              size="small"
              :label="`Delete ${row.id}`"
              title="Delete board"
              @click="cards.deleteCard(row.id)"
            >
              <font-awesome-icon :icon="['fas', 'trash']" />
            </KitIconButton>
          </div>
        </template>
      </KitDataTable>
    </AdminPanel>
  </div>
</template>

<style scoped>
/* Keep the single-line generation toolbar compact - a fixed-ish name field so
   the row doesn't stretch (it still wraps on narrow widths via .flex-toolbar). */
.cards-name-input {
  width: 160px;
}
</style>
