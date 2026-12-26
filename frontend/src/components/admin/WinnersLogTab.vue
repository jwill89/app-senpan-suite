<script setup lang="ts">
/**
 * Admin Winners Log tab - the past games' winners in a table, which saves as CSV.
 */
import { ref } from 'vue'
import {
  KitButton,
  KitDataTable,
  KitIconButton,
  type KitColumn,
  type KitSort,
} from '@jwill89/shared-components-vue'
import AdminPanel from '@/components/common/ui/AdminPanel.vue'
import MomentText from '@/components/common/ui/MomentText.vue'
import type { WinnersLogEntry } from '@/api/client'
import { momentLabel } from '@/lib/datetime'
import { ACTIONS, momentColumn } from '@/lib/tables'
import { useGameStore } from '@/stores/game'

const game = useGameStore()
const selectedEntries = ref<(string | number)[]>([])

/** Bulk-delete the checked entries, then drop the now-stale selection. */
async function deleteSelectedEntries(): Promise<void> {
  const done = await game.deleteWinnerLogEntries(selectedEntries.value.map(Number))
  if (done) {
    selectedEntries.value = []
  }
}

/** Parses the JSON winningPatterns array into a comma-joined string. */
function patternsLabel(json: string): string {
  try {
    const arr = JSON.parse(json || '[]') as string[]
    return arr.join(', ') || '-'
  } catch {
    return '-'
  }
}

const sort = ref<KitSort | null>({ key: 'loggedAt', direction: 'descending' })

const columns: KitColumn<WinnersLogEntry>[] = [
  {
    ...momentColumn<WinnersLogEntry>('loggedAt', 'Date', (entry) => entry.loggedAt),
    rowHeader: true,
  },
  { key: 'cardId', label: 'Card ID', sortable: true },
  { key: 'playerName', label: 'Player', sortable: true, text: (entry) => entry.playerName || '-' },
  { key: 'gameDetails', label: 'Details', text: (entry) => entry.gameDetails || '-' },
  {
    key: 'winningPatterns',
    label: 'Patterns',
    text: (entry) => patternsLabel(entry.winningPatterns),
  },
  ACTIONS,
]
</script>

<template>
  <div class="tab-body">
    <AdminPanel title="Winners Log" :icon="['fad', 'trophy']">
      <KitDataTable
        v-model:page="game.winnersLogPage"
        v-model:page-size="game.winnersLogPerPage"
        v-model:sort="sort"
        v-model:selected="selectedEntries"
        :rows="game.winnersLog"
        :columns="columns"
        row-key="id"
        label="Winners"
        searchable
        search-label="Search winners"
        :page-sizes="[10, 25, 50, 100]"
        :row-label="(entry) => `${entry.playerName || entry.cardId}'s win`"
        selectable
        resizable
        csv="winners-log"
        csv-label="Export CSV"
        stack-below="52rem"
        :loading="game.winnersLogLoading"
        loading-label="Loading winners..."
        empty-title="No winners logged yet"
        no-match-title="No winners match the search"
      >
        <template v-if="game.winnersLogTotal" #toolbar>
          <KitButton v-if="selectedEntries.length" variant="danger" @click="deleteSelectedEntries">
            <template #icon><font-awesome-icon :icon="['fas', 'trash']" /></template>
            Delete {{ selectedEntries.length }} Selected
          </KitButton>
          <KitButton
            variant="danger"
            title="Delete all winners-log entries"
            @click="game.deleteAllWinnersLog()"
          >
            <template #icon><font-awesome-icon :icon="['fas', 'trash']" /></template>
            Delete All
          </KitButton>
        </template>
        <template #csv-icon><font-awesome-icon :icon="['fas', 'file-arrow-down']" /></template>
        <template #cell-loggedAt="{ row }">
          <MomentText :text="momentLabel(row.loggedAt)" />
        </template>
        <template #cell-cardId="{ row }">
          <span class="code-highlight">{{ row.cardId }}</span>
        </template>
        <template #cell-actions="{ row }">
          <div class="record-buttons">
            <KitIconButton
              variant="danger"
              size="small"
              :label="`Delete ${row.playerName || row.cardId}'s win`"
              title="Delete entry"
              @click="game.deleteWinnerLogEntry(row.id)"
            >
              <font-awesome-icon :icon="['fas', 'trash']" />
            </KitIconButton>
          </div>
        </template>
      </KitDataTable>
    </AdminPanel>
  </div>
</template>
