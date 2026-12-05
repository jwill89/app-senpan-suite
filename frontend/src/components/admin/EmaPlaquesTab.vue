<script setup lang="ts">
/**
 * Admin Festival -> Ema Plaques: one plaque board per festival, in the manager model
 * the Raffles page uses:
 *
 *   - list: "Current Boards" (every open one) as cards with what waits on staff and
 *     the artist, then a searchable, paginated "Closed Boards" table with a Copy
 *     action that seeds a new board from a past one.
 *   - detail: one board, under Edit, Duplicate, Copy Dashboard Link, Close (or
 *     Reopen) and Delete, with the switch that marks its artist away. Below, the
 *     review queue of plaques designed on the site - each opens larger for a closer
 *     look, each approved one is posted to its day's Discord webhook and its stored
 *     image deleted, each rejected one just deleted - the artist's requests, a table
 *     by day, and the board's whole plaque record.
 *   - form: the create/edit/copy form (EmaBoardFormTab).
 */
import { computed, ref, watch } from 'vue'
import LoadingSpinner from '@/components/common/LoadingSpinner.vue'
import AdminPanel from '@/components/common/ui/AdminPanel.vue'
import ManagerView from '@/components/common/ui/ManagerView.vue'
import SubPageHeader from '@/components/common/ui/SubPageHeader.vue'
import SearchInput from '@/components/common/ui/SearchInput.vue'
import DataTable, {
  type DataColumn,
  type DataTableView,
} from '@/components/common/ui/DataTable.vue'
import DataTableToolbar from '@/components/common/ui/DataTableToolbar.vue'
import PaginationBar from '@/components/common/ui/PaginationBar.vue'
import EmptyState from '@/components/common/ui/EmptyState.vue'
import ImageLightbox from '@/components/common/ImageLightbox.vue'
import EmaBoardFormTab from './EmaBoardFormTab.vue'
import EmaRequestPostModal from './EmaRequestPostModal.vue'
import EmaReviewButtons from './EmaReviewButtons.vue'
import { useEmaStore } from '@/stores/ema'
import { useUiStore } from '@/stores/ui'
import { assetUrl } from '@/lib/assets'
import { formatServerTimestamp } from '@/lib/datetime'
import { participantLabel } from '@/lib/participant'
import type { EmaBoard, EmaPlaque } from '@/api/client'

const ema = useEmaStore()
const ui = useUiStore()

type Screen = 'list' | 'detail' | 'form'
const screen = ref<Screen>('list')
/** Where the form goes back to: the board's detail (Edit), or the list (New, Copy). */
const formFrom = ref<'list' | 'detail'>('detail')

const board = computed(() => ema.selectedBoard)
const isOpen = computed(() => board.value?.status === 'open')

/** Status wording + badge tint for the plaque record. */
const STATUS: Record<string, { text: string; badge: string }> = {
  pending: { text: 'Waiting for review', badge: 'badge--warning' },
  posting: { text: 'Posting...', badge: 'badge--warning' },
  posted: { text: 'Posted', badge: 'badge--success' },
  rejected: { text: 'Rejected', badge: 'badge--muted' },
  requested: { text: 'With the artist', badge: 'badge--accent' },
  complete: { text: 'Artist finished', badge: 'badge--success' },
}

// -- Closed-board table ------------------------------------------------------------

const closedColumns: DataColumn[] = [
  { key: 'title', label: 'Title' },
  { key: 'festival', label: 'Festival' },
  { key: 'waiting', label: 'Waiting' },
  { key: 'actions', label: '', align: 'right' },
]
const closedSearch = ref('')
const closedPage = ref(1)
const closedView = ref<DataTableView>({ total: 0, totalPages: 1, facets: {} })
const closedMatches = (b: EmaBoard, q: string): boolean =>
  [b.title, b.festivalMapName, b.stallName].some((s) => s.toLowerCase().includes(q))

/** What waits on staff and the artist on a board, as the list shows it; '' for nothing. */
function waitingLabel(b: EmaBoard): string {
  const parts: string[] = []
  if (b.pendingCount) {
    parts.push(`${b.pendingCount} to review`)
  }
  if (b.requestedCount) {
    parts.push(`${b.requestedCount} with the artist`)
  }
  return parts.join(' - ')
}

// -- A board's plaques ---------------------------------------------------------------

const recordColumns: DataColumn[] = [
  { key: 'characterName', label: 'Character', sortable: true },
  { key: 'windowLabel', label: 'Day', sortable: true, facetable: true },
  { key: 'kind', label: 'Made', sortable: true, facetable: true },
  { key: 'status', label: 'Status', sortable: true, facetable: true },
  { key: 'reviewedBy', label: 'Reviewed By', sortable: true },
  { key: 'createdAt', label: 'Sent', sortable: true, align: 'right' },
]

const requestColumns: DataColumn[] = [
  { key: 'windowLabel', label: 'Day', sortable: true },
  { key: 'characterName', label: 'Character', sortable: true },
  { key: 'description', label: 'What they asked for' },
  { key: 'createdAt', label: 'Asked', sortable: true },
  { key: 'actions', label: '', align: 'right' },
]

/** The request whose finished plaque is being posted. */
const posting = ref<EmaPlaque | null>(null)
/** Finished requests are hidden until asked for: the table is what's left to make. */
const showFinished = ref(false)
/** The day the requests are narrowed to, or all of them. */
const requestDay = ref<number | ''>('')
/** The plaque opened larger from the review queue. */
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

/** The requests the table is about: all of them, or only what's left to make. */
const requestsInScope = computed(() =>
  showFinished.value
    ? ema.artistRequests
    : ema.artistRequests.filter((r) => r.status !== 'complete'),
)
const requestRows = computed(() =>
  requestsInScope.value.filter((r) => requestDay.value === '' || r.windowId === requestDay.value),
)
const requestsToMake = computed(
  () => ema.artistRequests.filter((r) => r.status !== 'complete').length,
)

// Another board has other days.
watch(
  () => ema.selectedBoard?.id,
  () => {
    requestDay.value = ''
  },
)

function when(ts: string): string {
  return ts ? formatServerTimestamp(ts) : ''
}

// -- Navigation ---------------------------------------------------------------------

async function openBoard(b: EmaBoard): Promise<void> {
  screen.value = 'detail'
  await ema.openBoard(b.id)
}

function openNew(): void {
  ema.newBoardForm()
  formFrom.value = 'list'
  screen.value = 'form'
}

function editSelected(): void {
  if (!board.value) {
    return
  }
  ema.editBoardForm(board.value)
  formFrom.value = 'detail'
  screen.value = 'form'
}

/**
 * Opens the create form seeded from a board (see copyEmaBoardForm), from the detail
 * screen or a closed table row. The whole board is read first, since a list row
 * carries no days. The copy is a new board, so the form goes back to the list.
 */
async function copyBoard(b: EmaBoard): Promise<void> {
  if (await ema.copyBoardForm(b.id)) {
    formFrom.value = 'list'
    screen.value = 'form'
  }
}

async function onSaved(id: number): Promise<void> {
  if (formFrom.value === 'list' || !board.value) {
    onFormDone()
    return
  }
  screen.value = 'detail'
  await ema.openBoard(id)
}

function onFormDone(): void {
  if (formFrom.value === 'list' || !board.value) {
    ema.selectedBoard = null
    formFrom.value = 'detail'
    screen.value = 'list'
    return
  }
  screen.value = 'detail'
}

function backToList(): void {
  ema.selectedBoard = null
  screen.value = 'list'
}

async function deleteSelected(): Promise<void> {
  if (board.value && (await ema.deleteBoard(board.value))) {
    screen.value = 'list'
  }
}

/** The festival dashboard the board appears on, for posting in Discord. */
function copyDashboardLink(): void {
  if (!board.value) {
    return
  }
  ui.copyToClipboard(
    `${window.location.origin}/festival/${board.value.festivalMapId}`,
    'Dashboard link copied',
  )
}
</script>

<template>
  <div class="tab-body">
    <!-- -- Form -------------------------------------------------------------------- -->
    <EmaBoardFormTab v-if="screen === 'form'" @saved="onSaved" @cancel="onFormDone" />

    <!-- -- A board ----------------------------------------------------------------- -->
    <AdminPanel v-else-if="screen === 'detail' && board">
      <SubPageHeader @back="backToList">
        {{ board.title || 'Ema Plaques' }}
        <span :class="['status-badge', 'status-badge-' + board.status]">{{ board.status }}</span>
        <span class="text-muted text-sm"
          >- {{ board.festivalMapName
          }}<template v-if="board.stallName"> ({{ board.stallName }})</template></span
        >
      </SubPageHeader>

      <div class="flex-toolbar flex-end mb-16">
        <button type="button" class="btn-confirm btn-sm" @click="editSelected">
          <font-awesome-icon :icon="['fas', 'pen-to-square']" /> Edit
        </button>
        <button
          type="button"
          class="btn-view btn-sm"
          title="Start a new board pre-filled from this one"
          @click="copyBoard(board)"
        >
          <font-awesome-icon :icon="['fas', 'copy']" /> Duplicate
        </button>
        <button type="button" class="btn-view btn-sm" @click="copyDashboardLink">
          <font-awesome-icon :icon="['fas', 'link']" /> Copy Dashboard Link
        </button>
        <button
          type="button"
          class="btn-caution btn-sm"
          :disabled="ema.changing"
          @click="ema.setBoardStatus(board, isOpen ? 'closed' : 'open')"
        >
          <font-awesome-icon :icon="['fas', isOpen ? 'lock' : 'rotate']" />
          {{ isOpen ? 'Close' : 'Reopen' }}
        </button>
        <button type="button" class="btn-danger btn-sm" @click="deleteSelected">
          <font-awesome-icon :icon="['fas', 'trash']" /> Delete
        </button>
      </div>

      <!-- Whether the artist is taking requests right now -->
      <div v-if="board.allowArtist" class="flex-toolbar flex-toolbar--tight mb-16">
        <button
          type="button"
          class="switch"
          role="switch"
          :class="{ 'is-on': board.artistAway }"
          :aria-checked="board.artistAway"
          aria-labelledby="ema-artist-away-label"
          aria-describedby="ema-artist-away-help"
          :disabled="ema.changing"
          @click="ema.setArtistAway(board, !board.artistAway)"
        >
          <span class="switch-knob"></span>
        </button>
        <strong id="ema-artist-away-label">{{ board.artistName }} is away</strong>
        <span id="ema-artist-away-help" class="text-muted text-sm">
          {{
            board.artistAway
              ? `Requests are paused: the festival page tells visitors ${board.artistName} will be back later.`
              : `Turn this on to pause requests while ${board.artistName} is out.`
          }}
        </span>
      </div>

      <!-- Review queue -->
      <h4 class="section-heading">
        <font-awesome-icon :icon="['fad', 'clipboard-list']" /> Waiting for Review
        <span class="text-muted text-sm">({{ ema.pendingPlaques.length }})</span>
      </h4>
      <p class="text-muted text-sm mb-12">
        Approving posts the plaque to its day's Discord webhook under the character's name, then
        deletes the image from the site. Rejecting deletes it, and that person can send another.
      </p>
      <LoadingSpinner
        v-if="ema.plaquesLoading && !ema.plaques.length"
        block
        label="Loading plaques..."
      />
      <div v-else-if="ema.pendingPlaques.length" class="ema-review-grid mb-20">
        <article
          v-for="p in ema.pendingPlaques"
          :key="p.id"
          class="card card--padded ema-review-card"
        >
          <button
            v-if="p.image"
            type="button"
            class="zoom-thumb"
            :aria-label="`Open ${participantLabel(p.characterName, p.world)}'s plaque larger`"
            @click="viewingId = p.id"
          >
            <img :src="assetUrl(p.image)" class="ema-review-image" alt="" />
          </button>
          <p class="m-0">
            <strong>{{ participantLabel(p.characterName, p.world) }}</strong>
          </p>
          <p class="text-muted text-sm m-0">{{ p.windowLabel }} - sent {{ when(p.createdAt) }}</p>
          <EmaReviewButtons :plaque="p" />
        </article>
      </div>
      <EmptyState v-else text="Nothing waiting for review." />

      <!-- One plaque as large as the window allows, to check what a tile shrinks before deciding. -->
      <ImageLightbox
        v-if="viewing"
        :src="assetUrl(viewing.image)"
        :alt="`${participantLabel(viewing.characterName, viewing.world)}'s plaque`"
        :label="`${participantLabel(viewing.characterName, viewing.world)}'s plaque`"
        @close="viewingId = null"
      >
        <div>
          <p class="m-0">
            <strong>{{ participantLabel(viewing.characterName, viewing.world) }}</strong>
          </p>
          <p class="text-muted text-sm m-0">
            {{ viewing.windowLabel }} - sent {{ when(viewing.createdAt) }}
          </p>
        </div>
        <EmaReviewButtons :plaque="viewing" />
      </ImageLightbox>

      <!-- The artist's requests, by day -->
      <h4 class="section-heading mt-20">
        <font-awesome-icon :icon="['fad', 'palette']" /> Artist Requests
        <span class="text-muted text-sm">({{ requestsToMake }} to make)</span>
      </h4>
      <p class="text-muted text-sm mb-12">
        Plaques visitors asked {{ board.artistName }} to make, each for one of the board's days.
        When one is done, post it here - it goes to that day's Discord channel with their name and
        the artist's, and leaves the list. Posted it yourself? Mark it complete instead.
      </p>
      <template v-if="ema.artistRequests.length">
        <DataTableToolbar
          :count="requestRows.length"
          :total="requestsInScope.length"
          noun="request"
        >
          <template #filters>
            <select v-model="requestDay" aria-label="Show the requests for a day">
              <option value="">All days</option>
              <option v-for="w in board.windows" :key="w.id" :value="w.id">
                {{ w.label }} ({{ w.artistCount }}{{ w.artistLimit ? ` of ${w.artistLimit}` : '' }})
              </option>
            </select>
          </template>
          <template #actions>
            <label class="checkbox-inline">
              <input v-model="showFinished" type="checkbox" />
              Show finished
            </label>
          </template>
        </DataTableToolbar>
        <DataTable
          v-if="requestRows.length"
          :columns="requestColumns"
          :rows="requestRows"
          row-key="id"
          :page-size="25"
          :default-sort="{ key: 'createdAt', dir: 'asc' }"
          :row-class="(r) => (r.status === 'complete' ? 'ema-request-done' : '')"
        >
          <template #cell-characterName="{ row }">
            <strong>{{ participantLabel(row.characterName, row.world) }}</strong>
          </template>
          <template #cell-description="{ row }">
            <span class="ema-request-text">{{ row.description }}</span>
          </template>
          <template #cell-createdAt="{ row }">
            <span class="text-sm">{{ when(row.createdAt) }}</span>
          </template>
          <template #cell-actions="{ row }">
            <div class="row-actions">
              <template v-if="row.status === 'requested'">
                <button type="button" class="btn-action btn-sm" @click="posting = row">
                  <font-awesome-icon :icon="['fab', 'discord']" /> Post Plaque
                </button>
                <button
                  type="button"
                  class="btn-confirm btn-sm"
                  title="Mark it done without posting - for a plaque you posted yourself"
                  @click="ema.setRequestComplete(row, true)"
                >
                  <font-awesome-icon :icon="['fas', 'check']" /> Complete
                </button>
              </template>
              <span v-else-if="row.status === 'posting'" class="badge badge--warning">Posting</span>
              <button
                v-else
                type="button"
                class="btn-neutral btn-sm"
                title="Put it back in the list"
                @click="ema.setRequestComplete(row, false)"
              >
                Reopen
              </button>
            </div>
          </template>
        </DataTable>
        <EmptyState v-else text="Nothing left to make for that." />
      </template>
      <EmptyState v-else text="No plaque requests yet." />

      <!-- The record -->
      <h4 class="section-heading mt-20">
        <font-awesome-icon :icon="['fad', 'torii-gate']" /> Every Plaque
        <span class="text-muted text-sm">({{ ema.plaques.length }})</span>
      </h4>
      <DataTable
        v-if="ema.plaques.length"
        :columns="recordColumns"
        :rows="ema.plaques"
        row-key="id"
        :page-size="25"
        :default-sort="{ key: 'createdAt', dir: 'desc' }"
      >
        <template #cell-characterName="{ row }">
          {{ participantLabel(row.characterName, row.world) }}
        </template>
        <template #cell-kind="{ row }">
          {{ row.kind === 'site' ? 'On the site' : 'By the artist' }}
        </template>
        <template #cell-status="{ row }">
          <span :class="['badge', STATUS[row.status]?.badge ?? 'badge--muted']">
            {{ STATUS[row.status]?.text ?? row.status }}
          </span>
        </template>
        <template #cell-createdAt="{ row }">
          <span class="text-sm">{{ when(row.createdAt) }}</span>
        </template>
      </DataTable>
      <EmptyState v-else text="No plaques yet." />

      <EmaRequestPostModal v-if="posting" :request="posting" @close="posting = null" />
    </AdminPanel>

    <!-- -- The boards -------------------------------------------------------------- -->
    <ManagerView v-else title="Ema Plaques" :icon="['fad', 'torii-gate']">
      <template #actions>
        <button type="button" class="btn-confirm btn-sm" @click="openNew">
          <font-awesome-icon :icon="['fas', 'plus']" /> New Board
        </button>
      </template>

      <LoadingSpinner
        v-if="ema.boardsLoading && !ema.boards.length"
        block
        label="Loading plaque boards..."
      />
      <template v-else>
        <!-- Boards taking plaques -->
        <h4 class="section-heading">
          <font-awesome-icon :icon="['fad', 'clipboard-list']" /> Current Boards
        </h4>
        <div v-if="ema.openBoards.length" class="card-grid">
          <div
            v-for="b in ema.openBoards"
            :key="b.id"
            class="media-card"
            role="button"
            tabindex="0"
            @click="openBoard(b)"
            @keydown.enter="openBoard(b)"
            @keydown.space.prevent="openBoard(b)"
          >
            <img
              v-if="b.templateImage"
              :src="assetUrl(b.templateImage)"
              class="media-card-image"
              alt=""
            />
            <div class="media-card-body">
              <span v-if="b.allowArtist && b.artistAway" class="badge badge--warning mb-8">
                <font-awesome-icon :icon="['fas', 'moon']" /> {{ b.artistName }} away
              </span>
              <h3>{{ b.title || 'Ema Plaques' }}</h3>
              <p class="text-sm text-muted">
                <font-awesome-icon :icon="['fad', 'store']" /> {{ b.festivalMapName
                }}<template v-if="b.stallName"> - {{ b.stallName }}</template>
              </p>
              <p v-if="b.pendingCount || b.requestedCount" class="m-0">
                <span v-if="b.pendingCount" class="badge badge--warning">
                  {{ b.pendingCount }} to review
                </span>
                <span v-if="b.requestedCount" class="badge badge--accent">
                  {{ b.requestedCount }} with the artist
                </span>
              </p>
            </div>
          </div>
        </div>
        <EmptyState
          v-else
          :icon="['fad', 'torii-gate']"
          text="No current plaque boards."
          hint="Make one for a festival and its plaques show on that festival's dashboard."
        />

        <!-- Closed boards -->
        <h4 class="section-heading mt-20">
          <font-awesome-icon :icon="['fad', 'lock']" /> Closed Boards
        </h4>
        <template v-if="ema.closedBoards.length">
          <DataTableToolbar
            :count="closedView.total"
            :total="ema.closedBoards.length"
            noun="closed board"
          >
            <template #search>
              <SearchInput
                v-model="closedSearch"
                placeholder="Search closed boards..."
                aria-label="Search closed boards"
              />
            </template>
          </DataTableToolbar>
          <DataTable
            v-model:page="closedPage"
            :columns="closedColumns"
            :rows="ema.closedBoards"
            row-key="id"
            :filter="closedSearch"
            :filter-fn="closedMatches"
            :page-size="10"
            @update:view="closedView = $event"
          >
            <template #cell-title="{ row }">{{ row.title || 'Ema Plaques' }}</template>
            <template #cell-festival="{ row }">{{ row.festivalMapName || '-' }}</template>
            <template #cell-waiting="{ row }">
              <span class="text-sm">{{ waitingLabel(row) || '-' }}</span>
            </template>
            <template #cell-actions="{ row }">
              <div class="row-actions">
                <button
                  type="button"
                  class="btn-view btn-sm"
                  :aria-label="`View ${row.title || 'Ema Plaques'}`"
                  title="View"
                  @click="openBoard(row)"
                >
                  <font-awesome-icon :icon="['fas', 'eye']" />
                </button>
                <button
                  type="button"
                  class="btn-view btn-sm"
                  :aria-label="`Copy ${row.title || 'Ema Plaques'} to a new board`"
                  title="Copy to new board"
                  @click="copyBoard(row)"
                >
                  <font-awesome-icon :icon="['fas', 'copy']" />
                </button>
                <button
                  type="button"
                  class="btn-danger btn-sm"
                  :aria-label="`Delete ${row.title || 'Ema Plaques'}`"
                  title="Delete"
                  @click="ema.deleteBoard(row)"
                >
                  <font-awesome-icon :icon="['fas', 'trash']" />
                </button>
              </div>
            </template>
            <template #empty>
              <EmptyState text="No closed boards match your search." />
            </template>
          </DataTable>
          <PaginationBar
            v-if="closedView.totalPages > 1"
            class="mt-12"
            :page="closedPage"
            :total-pages="closedView.totalPages"
            @go="(p: number) => (closedPage = p)"
          />
        </template>
        <EmptyState v-else text="No closed boards yet." />
      </template>
    </ManagerView>
  </div>
</template>
