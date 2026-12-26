<script setup lang="ts">
/**
 * Admin Festival -> Ema Plaques: one plaque board per festival, in the layout every system
 * whose items open and close keeps (docs/admin-ui.md):
 *
 *   - list: the current boards and the closed ones, each with what waits on staff and the
 *     artist, and every action on its row, marking its artist away among them.
 *   - detail: one board's plaques: the review queue, the artist's requests and the record
 *     (EmaBoardPlaques).
 *   - form: the create/edit/copy form (EmaBoardFormTab).
 */
import { storeToRefs } from 'pinia'
import type { RouteLocationRaw } from 'vue-router'
import {
  KitDescriptionItem,
  KitDescriptionList,
  type KitColumn,
} from '@jwill89/shared-components-vue'
import AdminPanel from '@/components/common/ui/AdminPanel.vue'
import MomentText from '@/components/common/ui/MomentText.vue'
import OptionRow from '@/components/common/ui/OptionRow.vue'
import RecordAction from '@/components/common/ui/RecordAction.vue'
import RecordActions from '@/components/common/ui/RecordActions.vue'
import RecordList from '@/components/common/ui/RecordList.vue'
import RecordStatus from '@/components/common/ui/RecordStatus.vue'
import SubPageHeader from '@/components/common/ui/SubPageHeader.vue'
import StatusText from '@/components/common/ui/StatusText.vue'
import EmaBoardFormTab from './EmaBoardFormTab.vue'
import EmaBoardPlaques from './EmaBoardPlaques.vue'
import { useRecordScreens } from '@/composables/useRecordScreens'
import { useEmaStore } from '@/stores/ema'
import { assetUrl } from '@/lib/assets'
import { windowLabel } from '@/lib/datetime'
import type { EmaBoard } from '@/api/client'

const ema = useEmaStore()

const { selectedBoard: board } = storeToRefs(ema)
const { screen, here, open, toDetail, toList, back } = useRecordScreens<'form'>(board)

// -- The list -----------------------------------------------------------------
const columns: KitColumn<EmaBoard>[] = [
  {
    key: 'waiting',
    label: 'Waiting',
    sortable: true,
    text: (b) => waitingLabels(b).join(', ') || '-',
    sortValue: (b) => b.pendingCount + b.requestedCount,
  },
  { key: 'festivalMapName', label: 'Festival', sortable: true, text: (b) => festivalLabel(b) },
]

function pageOf(b: EmaBoard): RouteLocationRaw {
  return { name: 'ema-board', params: { id: b.id } }
}

/** What waits on staff and the artist on a board. */
function waitingLabels(b: EmaBoard): string[] {
  return [
    b.pendingCount ? `${b.pendingCount} to review` : '',
    b.requestedCount ? `${b.requestedCount} with the artist` : '',
  ].filter(Boolean)
}

function festivalLabel(b: EmaBoard): string {
  return [b.festivalMapName, b.stallName].filter(Boolean).join(' - ') || '-'
}

/** The ways a board offers to make a plaque, in a line. */
function waysLabel(b: EmaBoard): string {
  const ways = [
    b.allowSelf ? 'design it yourself' : '',
    b.allowSite ? 'design it on the site' : '',
    b.allowArtist ? `ask ${b.artistName}` : '',
  ].filter(Boolean)
  const line = ways.join(', ')
  return line ? line.charAt(0).toUpperCase() + line.slice(1) : 'None yet'
}

/** How many requests the artist has taken for a day, of the most it takes. */
function takenLabel(day: EmaBoard['windows'][number]): string {
  return day.artistLimit
    ? `${day.artistCount} of ${day.artistLimit} requests`
    : `${day.artistCount} ${day.artistCount === 1 ? 'request' : 'requests'}`
}

// -- Navigation ---------------------------------------------------------------
function openNew(): void {
  ema.newBoardForm()
  open('form')
}
function openBoard(b: EmaBoard): void {
  void ema.viewBoard(b)
  toDetail()
}
async function editBoard(b: EmaBoard): Promise<void> {
  const from = here()
  if (await ema.openBoardForm(b)) {
    open('form', from)
  }
}
async function copyBoard(b: EmaBoard): Promise<void> {
  if (await ema.openBoardForm(b, true)) {
    open('form', 'list')
  }
}
/** Deletes a board; its own page has nothing left to show, so it goes back to the list. */
async function deleteBoard(b: EmaBoard): Promise<void> {
  await ema.deleteBoard(b)
  if (!board.value) {
    toList()
  }
}
</script>

<template>
  <div class="tab-body">
    <!-- -- Form ---------------------------------------------------------------- -->
    <EmaBoardFormTab v-if="screen === 'form'" @saved="back" @cancel="back" />

    <!-- -- Detail -------------------------------------------------------------- -->
    <AdminPanel v-else-if="screen === 'detail' && board">
      <SubPageHeader :title="board.title" @back="toList">
        <template #status><RecordStatus :record="board" /></template>
      </SubPageHeader>
      <RecordActions
        class="mb-16"
        :record="board"
        :page="pageOf(board)"
        @edit="editBoard(board)"
        @duplicate="copyBoard(board)"
        @set-closed="ema.setBoardClosed(board, $event)"
        @delete="deleteBoard(board)"
      />

      <div class="record-facts mb-16">
        <img v-if="board.templateImage" :src="assetUrl(board.templateImage)" alt="Blank plaque" />
        <KitDescriptionList>
          <KitDescriptionItem term="Festival">{{ festivalLabel(board) }}</KitDescriptionItem>
          <KitDescriptionItem term="Ways to make one">{{ waysLabel(board) }}</KitDescriptionItem>
          <KitDescriptionItem v-for="day in board.windows" :key="day.id" :term="day.label">
            <MomentText :text="windowLabel(day.startAt, day.endAt)" />
            <span v-if="board.allowArtist" class="record-list__under">{{ takenLabel(day) }}</span>
          </KitDescriptionItem>
        </KitDescriptionList>
      </div>

      <OptionRow
        v-if="board.allowArtist && board.status === 'open'"
        class="mb-16"
        :model-value="board.artistAway"
        :label="`${board.artistName} is away`"
        hint="Pauses requests and tells visitors to try again later. Designing on the site goes on."
        :disabled="ema.changing"
        @update:model-value="ema.setArtistAway(board, $event)"
      />

      <EmaBoardPlaques :board="board" />
    </AdminPanel>

    <!-- -- List ---------------------------------------------------------------- -->
    <RecordList
      v-else
      title="Ema Plaques"
      :icon="['fad', 'torii-gate']"
      noun="boards"
      new-label="New Board"
      :page="{ name: 'ema-plaques' }"
      :records="ema.boards"
      :loading="ema.boardsLoading"
      :image="(b) => b.templateImage"
      :columns="columns"
      undated
      @new="openNew"
      @open="openBoard"
    >
      <template #note="{ row }">
        <StatusText
          v-if="row.allowArtist && row.artistAway && row.status === 'open'"
          tone="warning"
          :icon="['fas', 'moon']"
        >
          {{ row.artistName }} away
        </StatusText>
      </template>
      <template #cell-waiting="{ row }">
        <div v-for="line in waitingLabels(row)" :key="line" class="nowrap">{{ line }}</div>
        <template v-if="!waitingLabels(row).length">-</template>
      </template>
      <template #cell-festivalMapName="{ row }">
        {{ row.festivalMapName || '-' }}
        <span v-if="row.stallName" class="record-list__under">{{ row.stallName }}</span>
      </template>
      <template #actions="{ row }">
        <RecordActions
          row
          :record="row"
          :page="pageOf(row)"
          @edit="editBoard(row)"
          @duplicate="copyBoard(row)"
          @set-closed="ema.setBoardClosed(row, $event)"
          @delete="deleteBoard(row)"
        >
          <RecordAction
            v-if="row.allowArtist && row.status === 'open'"
            :label="row.artistAway ? 'Artist Back' : 'Artist Away'"
            :icon="['fas', row.artistAway ? 'sun' : 'moon']"
            :record="row.title"
            :disabled="ema.changing"
            @click="ema.setArtistAway(row, !row.artistAway)"
          />
        </RecordActions>
      </template>
    </RecordList>
  </div>
</template>
