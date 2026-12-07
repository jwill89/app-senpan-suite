<script setup lang="ts">
/**
 * Admin Gil Lottery manager, in the manager model the Raffles page uses:
 *
 *   - list: "Current Lotteries" (every one not closed) as cards with their pot and a
 *     corner status when they open later or their window has passed, then a
 *     searchable, paginated "Closed Lotteries" table (title, winner, open period, the
 *     pot) with a Copy action that seeds a new lottery from a past one.
 *   - detail: the selected lottery - its pot and how it splits, the winner (pick,
 *     pick another for one who isn't there, confirm), adding an entry, and the
 *     entries with what each paid. A closed lottery's pot is fixed, so the controls
 *     that change it are gone there.
 *   - form: the create/edit/copy form (GilLotteryFormTab).
 *
 * All state and actions come from the gil lotteries store.
 */
import { computed, ref } from 'vue'
import LoadingSpinner from '@/components/common/LoadingSpinner.vue'
import CopyLinkButton from '@/components/common/ui/CopyLinkButton.vue'
import AdminPanel from '@/components/common/ui/AdminPanel.vue'
import ManagerView from '@/components/common/ui/ManagerView.vue'
import SubPageHeader from '@/components/common/ui/SubPageHeader.vue'
import SearchInput from '@/components/common/ui/SearchInput.vue'
import FormField from '@/components/common/ui/FormField.vue'
import WorldPicker from '@/components/common/ui/WorldPicker.vue'
import DataTableToolbar from '@/components/common/ui/DataTableToolbar.vue'
import DataTable, {
  type DataColumn,
  type DataTableView,
} from '@/components/common/ui/DataTable.vue'
import PaginationBar from '@/components/common/ui/PaginationBar.vue'
import EmptyState from '@/components/common/ui/EmptyState.vue'
import GilLotteryFormTab from './GilLotteryFormTab.vue'
import GilLotteryPaymentModal from './GilLotteryPaymentModal.vue'
import {
  formatGil,
  gilLotteryChancesLabel,
  gilLotteryCostLabel,
  gilLotteryHeld,
  gilLotteryMode,
  useGilLotteriesStore,
} from '@/stores/gilLotteries'
import { GIL_LOTTERY_MODES } from '@/types/api'
import { windowLabel, windowTiming } from '@/lib/datetime'
import { assetUrl } from '@/lib/assets'
import { participantLabel } from '@/lib/participant'
import type { GilLottery, GilLotteryEntry } from '@/api/client'

const lotto = useGilLotteriesStore()

type Screen = 'list' | 'detail' | 'form'
const screen = ref<Screen>('list')
/** Whether the form goes back to the lottery's detail (Edit) or to the list (New, Copy). */
const formFromDetail = ref(false)

const lottery = computed(() => lotto.selectedLottery)
const isOpen = computed(() => lottery.value?.status === 'open')
const single = computed(() => !!lottery.value && gilLotteryMode(lottery.value) === 'single')
const modeLabel = computed(() => {
  const l = lottery.value
  return l ? (GIL_LOTTERY_MODES.find((m) => m.value === gilLotteryMode(l))?.label ?? '') : ''
})

// -- Closed-lottery table ------------------------------------------------------
const closedColumns: DataColumn[] = [
  { key: 'title', label: 'Title' },
  { key: 'winner', label: 'Winner' },
  { key: 'period', label: 'Open period' },
  { key: 'pot', label: 'Pot', align: 'right' },
  { key: 'actions', label: '', align: 'right' },
]
const closedSearch = ref('')
const closedPage = ref(1)
const closedView = ref<DataTableView>({ total: 0, totalPages: 1, facets: {} })
const closedMatches = (l: GilLottery, q: string): boolean =>
  [l.title, l.winnerName ?? ''].some((s) => s.toLowerCase().includes(q))

// -- Entries table ------------------------------------------------------------------
// A closed lottery's pot is fixed, so its entries can't be paid, cleared or deleted.
const entryColumns = computed<DataColumn[]>(() => {
  const cols: DataColumn[] = [
    { key: 'character', label: 'Character' },
    { key: 'held', label: single.value ? 'Gil' : 'Tickets', align: 'center' },
    { key: 'paid', label: 'Paid', align: 'center' },
    { key: 'chances', label: 'In the draw', align: 'center' },
  ]
  if (isOpen.value) {
    cols.push({ key: 'actions', label: 'Actions', align: 'center' })
  }
  return cols
})

/** Label and intent for the Paid button, by how far the entry is paid. */
const PAID_BUTTON = {
  paid: { label: 'Paid', cls: 'btn-confirm' },
  partial: { label: 'Partial', cls: 'btn-caution' },
  unpaid: { label: 'Unpaid', cls: 'btn-neutral' },
} as const

// The entry whose payment is being recorded (null = the modal is closed).
const payingEntry = ref<GilLotteryEntry | null>(null)

function entryRowClass(e: GilLotteryEntry): string {
  return lotto.winner?.id === e.id ? 'is-highlighted' : ''
}

/** What one entry has paid of what it holds, in its unit. */
function paidOf(e: GilLotteryEntry): string {
  if (!lottery.value) {
    return ''
  }
  return single.value ? formatGil(e.paidGil) : `${e.paidTickets} of ${e.tickets}`
}

/** The new entry's cost, for a ticket lottery's add form. */
const addCost = computed(() =>
  lottery.value && !single.value
    ? Math.max(1, Math.floor(lotto.entryAdd.amount || 1)) * lottery.value.ticketPrice
    : 0,
)

/** Timing badge for a current lottery: before its window, or past it. */
function lotteryTiming(l: GilLottery): 'upcoming' | 'ended' | '' {
  return l.status === 'open' ? windowTiming(l.availableFrom, l.availableTo) : ''
}

// -- Navigation ---------------------------------------------------------------------
function openNew(): void {
  lotto.newLotteryForm()
  formFromDetail.value = false
  screen.value = 'form'
}
function openLottery(l: GilLottery): void {
  lotto.viewLottery(l)
  screen.value = 'detail'
}
function editSelected(): void {
  if (lottery.value) {
    lotto.editLotteryForm(lottery.value)
    formFromDetail.value = true
    screen.value = 'form'
  }
}
function copyLottery(l: GilLottery): void {
  lotto.copyLotteryForm(l)
  formFromDetail.value = false
  screen.value = 'form'
}
function backToList(): void {
  lotto.selectedLottery = null
  payingEntry.value = null
  screen.value = 'list'
}
function onFormDone(): void {
  if (formFromDetail.value && lotto.selectedLottery) {
    screen.value = 'detail'
    return
  }
  lotto.selectedLottery = null
  screen.value = 'list'
}
async function deleteSelected(): Promise<void> {
  const l = lottery.value
  if (!l) {
    return
  }
  await lotto.deleteLottery(l.id)
  if (!lotto.selectedLottery) {
    screen.value = 'list'
  }
}
</script>

<template>
  <div class="tab-body">
    <!-- -- Form ------------------------------------------------------------------ -->
    <GilLotteryFormTab v-if="screen === 'form'" @saved="onFormDone" @cancel="onFormDone" />

    <!-- -- Detail (the controls that change the pot are gone once it is closed) ---- -->
    <AdminPanel v-else-if="screen === 'detail' && lottery">
      <SubPageHeader @back="backToList">
        {{ lottery.title }}
        <span :class="['status-badge', 'status-badge-' + lottery.status]">
          {{ lottery.status }}
        </span>
        <span class="badge badge--accent">{{ modeLabel }}</span>
      </SubPageHeader>
      <div class="flex-toolbar flex-end mb-16">
        <button v-if="isOpen" type="button" class="btn-confirm btn-sm" @click="editSelected">
          <font-awesome-icon :icon="['fas', 'pen-to-square']" /> Edit
        </button>
        <button
          type="button"
          class="btn-view btn-sm"
          title="Start a new lottery pre-filled from this one"
          @click="copyLottery(lottery)"
        >
          <font-awesome-icon :icon="['fas', 'copy']" /> Duplicate
        </button>
        <CopyLinkButton
          :to="{ name: 'gil-lottery', params: { id: lottery.id } }"
          title="Copy the link to this lottery's public page"
        />
        <button
          type="button"
          class="btn-caution btn-sm"
          :title="
            isOpen
              ? 'Close without confirming a winner - its pot is fixed as it is'
              : 'Take entries again'
          "
          @click="lotto.setClosed(isOpen)"
        >
          <font-awesome-icon :icon="['fas', isOpen ? 'lock' : 'rotate']" />
          {{ isOpen ? 'Close' : 'Reopen' }}
        </button>
        <button type="button" class="btn-danger btn-sm" @click="deleteSelected">
          <font-awesome-icon :icon="['fas', 'trash']" /> Delete
        </button>
      </div>

      <div v-if="lottery.image" class="mb-16">
        <img :src="assetUrl(lottery.image)" class="prize-img-sm" alt="Lottery" />
      </div>

      <!-- The pot and how it splits -->
      <ul class="stack mb-16">
        <li class="stack-row">
          <span class="stack-label">Pot</span>
          <strong class="text-lg text-highlight">{{ formatGil(lottery.pot) }}</strong>
        </li>
        <li class="stack-row">
          <span class="stack-label">Seed</span>
          {{ formatGil(lottery.seedGil) }}
          <span class="text-muted text-sm"
            >+ {{ formatGil(lottery.pot - lottery.seedGil) }} paid in</span
          >
        </li>
        <li class="stack-row">
          <span class="stack-label">Winner ({{ lottery.winnerPercent }}%)</span>
          <strong>{{ formatGil(lottery.prize) }}</strong>
        </li>
        <li class="stack-row">
          <span class="stack-label">House ({{ lottery.housePercent }}%)</span>
          {{ formatGil(lottery.houseCut) }}
        </li>
        <li class="stack-row">
          <span class="stack-label">In the draw</span>
          {{ gilLotteryChancesLabel(lottery) }}
          <span class="text-muted text-sm">({{ lottery.entryCount }} entered)</span>
        </li>
        <li class="stack-row">
          <span class="stack-label">Entry</span>
          {{ gilLotteryCostLabel(lottery) }}
          <template v-if="!single && lottery.maxTickets">
            - up to {{ lottery.maxTickets }} each
          </template>
        </li>
        <li class="stack-row">
          <span class="stack-label">Open</span>
          {{ windowLabel(lottery.availableFrom, lottery.availableTo) }}
        </li>
        <li v-if="lottery.festivalMapName" class="stack-row">
          <span class="stack-label">Festival</span>
          {{ lottery.festivalMapName
          }}<template v-if="lottery.stallName"> - {{ lottery.stallName }}</template>
        </li>
      </ul>

      <!-- The winner: pending until confirmed, shown to everyone once it is -->
      <div v-if="lotto.winner" class="raffle-winner-panel">
        <h3 class="section-heading">
          <font-awesome-icon :icon="['fad', 'trophy']" />
          {{ isOpen ? 'Picked' : 'Winner' }}:
          {{ participantLabel(lotto.winner.characterName, lotto.winner.world) }}
        </h3>
        <p class="text-muted text-sm mb-12">
          Wins {{ formatGil(lottery.prize) }}
          <template v-if="isOpen">
            - not shown publicly until you confirm them. Not here to claim it? Pick another.
          </template>
        </p>
        <div v-if="isOpen" class="flex-toolbar">
          <button
            type="button"
            class="btn-action"
            :disabled="lotto.pickingWinner"
            @click="lotto.verifyWinner()"
          >
            <font-awesome-icon :icon="['fas', 'circle-check']" /> Confirm Winner
          </button>
          <button
            type="button"
            class="btn-caution"
            :disabled="lotto.pickingWinner"
            @click="lotto.pickAnother()"
          >
            <LoadingSpinner v-if="lotto.pickingWinner" label="Picking..." />
            <template v-else><font-awesome-icon :icon="['fas', 'rotate']" /> Pick Another</template>
          </button>
        </div>
      </div>

      <div v-if="isOpen && !lotto.winner" class="mb-16">
        <button
          type="button"
          class="btn-action btn-lg"
          :disabled="lotto.pickingWinner || lottery.chances === 0"
          :title="lottery.chances === 0 ? 'Nothing is paid yet, so nobody can be drawn' : ''"
          @click="lotto.pickWinner()"
        >
          <LoadingSpinner v-if="lotto.pickingWinner" label="Picking..." />
          <template v-else><font-awesome-icon :icon="['fas', 'dice']" /> Pick a Winner</template>
        </button>
      </div>

      <!-- Add an entry (while open, inside its window or not) -->
      <div v-if="isOpen" class="subpanel mt-16 mb-16">
        <h3 class="section-heading"><font-awesome-icon :icon="['fad', 'plus']" /> Add Entry</h3>
        <div class="flex-row">
          <FormField label="Character Name" class="flex-2 min-w-160">
            <input
              v-model="lotto.entryAdd.characterName"
              placeholder="Character name"
              autocomplete="off"
              @keyup.enter="lotto.addEntry()"
            />
          </FormField>
          <div class="field flex-1 min-w-160">
            <WorldPicker v-model="lotto.entryAdd.world" />
          </div>
          <FormField :label="single ? 'Gil' : 'Tickets'" class="flex-fixed-120 min-w-80">
            <input
              v-model.number="lotto.entryAdd.amount"
              type="number"
              min="1"
              step="1"
              :max="single ? lottery.maxGil || undefined : lottery.maxTickets || undefined"
            />
          </FormField>
        </div>
        <div class="flex-toolbar flex-between">
          <div class="flex-toolbar">
            <label class="checkbox-inline">
              <input v-model="lotto.entryAdd.paid" type="checkbox" />
              Mark as paid
            </label>
            <span v-if="addCost" class="text-sm text-muted">{{ formatGil(addCost) }}</span>
          </div>
          <button
            type="button"
            class="btn-confirm btn-sm"
            :disabled="
              lotto.addingEntry ||
              !lotto.entryAdd.characterName.trim() ||
              !lotto.entryAdd.world.trim()
            "
            @click="lotto.addEntry()"
          >
            <LoadingSpinner v-if="lotto.addingEntry" label="Adding..." />
            <template v-else><font-awesome-icon :icon="['fas', 'plus']" /> Add Entry</template>
          </button>
        </div>
      </div>

      <!-- Entries -->
      <h3 class="mb-8 mt-16">Entries ({{ lotto.entries.length }})</h3>
      <DataTable
        v-if="lotto.entries.length"
        :columns="entryColumns"
        :rows="lotto.entries"
        row-key="id"
        :row-class="entryRowClass"
      >
        <template #cell-character="{ row }">
          {{ participantLabel(row.characterName, row.world) }}
        </template>
        <template #cell-held="{ row }">{{ gilLotteryHeld(lottery, row) }}</template>
        <template #cell-paid="{ row }">
          <button
            v-if="isOpen"
            type="button"
            :class="['btn-sm', PAID_BUTTON[row.paymentState].cls]"
            title="Record a payment"
            @click="payingEntry = row"
          >
            <font-awesome-icon v-if="row.paymentState === 'paid'" :icon="['fas', 'circle-check']" />
            {{ PAID_BUTTON[row.paymentState].label }}
          </button>
          <template v-else>{{ PAID_BUTTON[row.paymentState].label }}</template>
          <div v-if="row.paymentState === 'partial'" class="text-muted text-xs nowrap">
            {{ paidOf(row) }}
          </div>
        </template>
        <template #cell-chances="{ row }">{{ row.chances }}</template>
        <template #cell-actions="{ row }">
          <div class="row-actions">
            <button
              type="button"
              class="btn-danger btn-sm"
              :aria-label="`Delete ${row.characterName}'s entry`"
              title="Delete"
              @click="lotto.deleteEntry(row)"
            >
              <font-awesome-icon :icon="['fas', 'trash']" />
            </button>
          </div>
        </template>
      </DataTable>
      <EmptyState v-else text="No entries yet." />

      <GilLotteryPaymentModal
        v-if="payingEntry"
        :lottery="lottery"
        :entry="payingEntry"
        @saved="payingEntry = null"
        @close="payingEntry = null"
      />
    </AdminPanel>

    <!-- -- List --------------------------------------------------------------------- -->
    <ManagerView v-else title="Gil Lottery" :icon="['fad', 'sack-dollar']">
      <template #actions>
        <CopyLinkButton
          :to="{ name: 'gil-lotteries' }"
          title="Copy the link to the public gil lotteries page"
        />
        <button type="button" class="btn-confirm btn-sm" @click="openNew">
          <font-awesome-icon :icon="['fas', 'plus']" /> New Lottery
        </button>
      </template>

      <LoadingSpinner
        v-if="lotto.lotteriesLoading && lotto.lotteries.length === 0"
        block
        label="Loading lotteries..."
      />
      <template v-else>
        <h4 class="section-heading">
          <font-awesome-icon :icon="['fad', 'clipboard-list']" /> Current Lotteries
        </h4>
        <div v-if="lotto.openLotteries.length" class="card-grid">
          <div
            v-for="l in lotto.openLotteries"
            :key="l.id"
            class="media-card"
            role="button"
            tabindex="0"
            @click="openLottery(l)"
            @keydown.enter="openLottery(l)"
            @keydown.space.prevent="openLottery(l)"
          >
            <img v-if="l.image" :src="assetUrl(l.image)" class="media-card-image" alt="Lottery" />
            <div class="media-card-body">
              <span v-if="lotteryTiming(l) === 'upcoming'" class="badge badge--warning mb-8">
                <font-awesome-icon :icon="['fad', 'calendar-clock']" /> Scheduled
              </span>
              <span v-else-if="lotteryTiming(l) === 'ended'" class="badge badge--danger mb-8">
                <font-awesome-icon :icon="['fad', 'calendar-circle-exclamation']" /> Window passed
              </span>
              <h3>{{ l.title }}</h3>
              <p class="raffle-cost">Pot: {{ formatGil(l.pot) }}</p>
              <p class="text-sm text-muted">
                {{ gilLotteryCostLabel(l) }} - {{ gilLotteryChancesLabel(l) }} in the draw
              </p>
            </div>
          </div>
        </div>
        <EmptyState v-else text="No current lotteries." />

        <h4 class="section-heading mt-20">
          <font-awesome-icon :icon="['fad', 'lock']" /> Closed Lotteries
        </h4>
        <template v-if="lotto.closedLotteries.length">
          <DataTableToolbar
            :count="closedView.total"
            :total="lotto.closedLotteries.length"
            noun="closed lottery"
          >
            <template #search>
              <SearchInput
                v-model="closedSearch"
                placeholder="Search closed lotteries..."
                aria-label="Search closed lotteries"
              />
            </template>
          </DataTableToolbar>
          <DataTable
            v-model:page="closedPage"
            :columns="closedColumns"
            :rows="lotto.closedLotteries"
            row-key="id"
            :filter="closedSearch"
            :filter-fn="closedMatches"
            :page-size="10"
            @update:view="closedView = $event"
          >
            <template #cell-title="{ row }">{{ row.title }}</template>
            <template #cell-winner="{ row }">{{ row.winnerName || '-' }}</template>
            <template #cell-period="{ row }">
              <span class="text-sm">{{ windowLabel(row.availableFrom, row.availableTo) }}</span>
            </template>
            <template #cell-pot="{ row }">{{ formatGil(row.pot) }}</template>
            <template #cell-actions="{ row }">
              <div class="row-actions">
                <button
                  type="button"
                  class="btn-view btn-sm"
                  aria-label="View"
                  title="View"
                  @click="openLottery(row)"
                >
                  <font-awesome-icon :icon="['fas', 'eye']" />
                </button>
                <button
                  type="button"
                  class="btn-view btn-sm"
                  aria-label="Copy to new lottery"
                  title="Copy to new lottery"
                  @click="copyLottery(row)"
                >
                  <font-awesome-icon :icon="['fas', 'copy']" />
                </button>
                <button
                  type="button"
                  class="btn-danger btn-sm"
                  aria-label="Delete"
                  title="Delete"
                  @click="lotto.deleteLottery(row.id)"
                >
                  <font-awesome-icon :icon="['fas', 'trash']" />
                </button>
              </div>
            </template>
            <template #empty>
              <EmptyState text="No closed lotteries match your search." />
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
        <EmptyState v-else text="No closed lotteries yet." />
      </template>
    </ManagerView>
  </div>
</template>
