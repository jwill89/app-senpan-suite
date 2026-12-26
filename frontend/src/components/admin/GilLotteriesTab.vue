<script setup lang="ts">
/**
 * Admin Gil Lottery manager, in the layout every system whose items open and close keeps
 * (docs/admin-ui.md):
 *
 *   - list: the current lotteries and the closed ones, each with every action on its row.
 *   - detail: the selected lottery - its pot and how it splits, the winner (pick,
 *     pick another for one who isn't there, confirm), adding an entry, and the
 *     entries with what each paid. A closed lottery's pot is fixed, so the controls
 *     that change it are gone there.
 *   - form: the create/edit/copy form (GilLotteryFormTab).
 *
 * All state and actions come from the gil lotteries store.
 */
import { computed, ref } from 'vue'
import { storeToRefs } from 'pinia'
import type { RouteLocationRaw } from 'vue-router'
import {
  KitButton,
  KitDataTable,
  KitDescriptionItem,
  KitDescriptionList,
  KitFormField,
  KitIconButton,
  KitNumberField,
  KitTextField,
  type KitButtonVariant,
  type KitColumn,
} from '@jwill89/shared-components-vue'
import AdminPanel from '@/components/common/ui/AdminPanel.vue'
import OptionRow from '@/components/common/ui/OptionRow.vue'
import RecordActions from '@/components/common/ui/RecordActions.vue'
import RecordList from '@/components/common/ui/RecordList.vue'
import RecordStatus from '@/components/common/ui/RecordStatus.vue'
import SubPageHeader from '@/components/common/ui/SubPageHeader.vue'
import WorldPicker from '@/components/common/ui/WorldPicker.vue'
import StatusText from '@/components/common/ui/StatusText.vue'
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
import { useRecordScreens } from '@/composables/useRecordScreens'
import { windowLabel } from '@/lib/datetime'
import { assetUrl } from '@/lib/assets'
import { participantLabel } from '@/lib/participant'
import type { GilLottery, GilLotteryEntry } from '@/api/client'
import { ACTIONS } from '@/lib/tables'

const lotto = useGilLotteriesStore()

const { selectedLottery: lottery } = storeToRefs(lotto)
const { screen, open, toDetail, toList, back } = useRecordScreens<'form'>(lottery)
const isOpen = computed(() => lottery.value?.status === 'open')
const single = computed(() => !!lottery.value && gilLotteryMode(lottery.value) === 'single')

// -- The list -----------------------------------------------------------------
const columns: KitColumn<GilLottery>[] = [
  {
    key: 'pot',
    label: 'Pot',
    sortable: true,
    align: 'end',
    text: (l) => formatGil(l.pot),
    sortValue: (l) => l.pot,
  },
]
const closedColumns: KitColumn<GilLottery>[] = [
  { key: 'winnerName', label: 'Winner', sortable: true, text: (l) => l.winnerName ?? '-' },
]

function pageOf(l: GilLottery): RouteLocationRaw {
  return { name: 'gil-lottery', params: { id: l.id } }
}

// -- Entries table ------------------------------------------------------------
// A closed lottery's pot is fixed, so its entries can't be paid, cleared or deleted.
const entryColumns = computed<KitColumn<GilLotteryEntry>[]>(() => [
  {
    key: 'characterName',
    label: 'Character',
    rowHeader: true,
    sortable: true,
    text: (e) => participantLabel(e.characterName, e.world),
  },
  {
    key: 'held',
    label: single.value ? 'Gil' : 'Tickets',
    sortable: true,
    align: 'end',
    text: (e) => (lottery.value ? gilLotteryHeld(lottery.value, e) : ''),
    sortValue: (e) => (single.value ? e.gil : e.tickets),
  },
  { key: 'chances', label: 'In the draw', sortable: true, align: 'end' },
  { key: 'paymentState', label: 'Paid', sortable: true, text: (e) => PAID[e.paymentState].label },
  ...(isOpen.value ? [ACTIONS] : []),
])

/** The Paid button's word and look, by how far the entry is paid. */
const PAID: Record<GilLotteryEntry['paymentState'], { label: string; variant: KitButtonVariant }> =
  {
    paid: { label: 'Paid', variant: 'success' },
    partial: { label: 'Partial', variant: 'warning' },
    unpaid: { label: 'Unpaid', variant: 'secondary' },
  }

// The entry whose payment is being recorded (null = the modal is closed).
const payingEntry = ref<GilLotteryEntry | null>(null)

/** What one entry has paid of what it holds, in its unit. */
function paidOf(e: GilLotteryEntry): string {
  return single.value ? formatGil(e.paidGil) : `${e.paidTickets} of ${e.tickets}`
}

/** The new entry's cost, for a ticket lottery's add form. */
const addCost = computed(() =>
  lottery.value && !single.value
    ? Math.max(1, Math.floor(lotto.entryAdd.amount || 1)) * lottery.value.ticketPrice
    : 0,
)

/** The most one entry may be added with, gil or tickets: a limit of 0 is none. */
const addMax = computed(() => {
  const limit = single.value ? lottery.value?.maxGil : lottery.value?.maxTickets
  return limit === 0 ? undefined : limit
})

// -- Navigation ---------------------------------------------------------------
function openNew(): void {
  lotto.newLotteryForm()
  open('form')
}
function openLottery(l: GilLottery): void {
  payingEntry.value = null
  lotto.viewLottery(l)
  toDetail()
}
function editLottery(l: GilLottery): void {
  lotto.editLotteryForm(l)
  open('form')
}
function copyLottery(l: GilLottery): void {
  lotto.copyLotteryForm(l)
  open('form', 'list')
}
/** Deletes a lottery; its own page has nothing left to show, so it goes back to the list. */
async function deleteLottery(l: GilLottery): Promise<void> {
  await lotto.deleteLottery(l)
  if (!lottery.value) {
    toList()
  }
}
</script>

<template>
  <div class="tab-body">
    <!-- -- Form ------------------------------------------------------------------ -->
    <GilLotteryFormTab v-if="screen === 'form'" @saved="back" @cancel="back" />

    <!-- -- Detail (the controls that change the pot are gone once it is closed) ---- -->
    <AdminPanel v-else-if="screen === 'detail' && lottery">
      <SubPageHeader :title="lottery.title" @back="toList">
        <template #status><RecordStatus :record="lottery" /></template>
      </SubPageHeader>
      <RecordActions
        class="mb-16"
        :record="lottery"
        :page="pageOf(lottery)"
        @edit="editLottery(lottery)"
        @duplicate="copyLottery(lottery)"
        @set-closed="lotto.setClosed(lottery, $event)"
        @delete="deleteLottery(lottery)"
      />

      <!-- The pot and how it splits -->
      <div class="record-facts mb-16">
        <img v-if="lottery.image" :src="assetUrl(lottery.image)" alt="Lottery" />
        <KitDescriptionList>
          <KitDescriptionItem term="Pot">
            <strong class="text-lg text-highlight">{{ formatGil(lottery.pot) }}</strong>
            <span class="text-muted text-sm">
              ({{ formatGil(lottery.seedGil) }} seed, {{ formatGil(lottery.pot - lottery.seedGil) }}
              paid in)
            </span>
          </KitDescriptionItem>
          <KitDescriptionItem :term="`Winner (${lottery.winnerPercent}%)`">
            <strong>{{ formatGil(lottery.prize) }}</strong>
          </KitDescriptionItem>
          <KitDescriptionItem :term="`House (${lottery.housePercent}%)`">
            {{ formatGil(lottery.houseCut) }}
          </KitDescriptionItem>
          <KitDescriptionItem term="In the draw">
            {{ gilLotteryChancesLabel(lottery) }}
            <span class="text-muted text-sm">({{ lottery.entryCount }} entered)</span>
          </KitDescriptionItem>
          <KitDescriptionItem term="Entry">{{ gilLotteryCostLabel(lottery) }}</KitDescriptionItem>
          <KitDescriptionItem v-if="!single && lottery.maxTickets" term="Most each">
            {{ lottery.maxTickets }}
          </KitDescriptionItem>
          <KitDescriptionItem term="Dates">
            {{ windowLabel(lottery.availableFrom, lottery.availableTo) }}
          </KitDescriptionItem>
          <KitDescriptionItem v-if="lottery.festivalMapName" term="Festival">
            {{ lottery.festivalMapName
            }}<template v-if="lottery.stallName"> - {{ lottery.stallName }}</template>
          </KitDescriptionItem>
        </KitDescriptionList>
      </div>

      <!-- The winner: pending until confirmed, shown to everyone once it is -->
      <div v-if="lotto.winner" class="raffle-winner-panel">
        <h2 class="section-heading">
          <font-awesome-icon :icon="['fad', 'trophy']" />
          {{ isOpen ? 'Picked' : 'Winner' }}:
          {{ participantLabel(lotto.winner.characterName, lotto.winner.world) }}
        </h2>
        <p class="text-muted text-sm mb-12">
          Wins {{ formatGil(lottery.prize) }}
          <template v-if="isOpen">
            - not shown publicly until you confirm them. Not here to claim it? Pick another.
          </template>
        </p>
        <div v-if="isOpen" class="flex-toolbar">
          <KitButton
            variant="primary"
            :disabled="lotto.pickingWinner"
            @click="lotto.verifyWinner()"
          >
            <template #icon><font-awesome-icon :icon="['fas', 'circle-check']" /></template>
            Confirm Winner
          </KitButton>
          <KitButton variant="warning" :loading="lotto.pickingWinner" @click="lotto.pickAnother()">
            <template #icon><font-awesome-icon :icon="['fas', 'rotate']" /></template>
            Pick Another
          </KitButton>
        </div>
      </div>
      <div v-else-if="isOpen" class="flex-toolbar mb-16">
        <KitButton
          variant="primary"
          size="large"
          :loading="lotto.pickingWinner"
          :disabled="lottery.chances === 0"
          @click="lotto.pickWinner()"
        >
          <template #icon><font-awesome-icon :icon="['fas', 'dice']" /></template>
          Pick a Winner
        </KitButton>
        <span v-if="lottery.chances === 0" class="text-muted text-sm">
          Nothing is paid yet, so nobody can be drawn.
        </span>
      </div>

      <!-- Add an entry (while open, inside its window or not) -->
      <form v-if="isOpen" class="subpanel form-stack mb-16" @submit.prevent="lotto.addEntry()">
        <h2 class="section-heading"><font-awesome-icon :icon="['fad', 'plus']" /> Add Entry</h2>
        <div class="form-columns">
          <KitFormField v-slot="field" label="Character Name">
            <KitTextField
              v-bind="field"
              v-model="lotto.entryAdd.characterName"
              autocomplete="off"
            />
          </KitFormField>
          <WorldPicker v-model="lotto.entryAdd.world" />
          <KitFormField
            v-slot="field"
            :label="single ? 'Gil' : 'Tickets'"
            :hint="addCost ? `${formatGil(addCost)} in all.` : undefined"
          >
            <KitNumberField
              v-bind="field"
              :model-value="lotto.entryAdd.amount"
              :min="1"
              :max="addMax"
              @update:model-value="lotto.entryAdd.amount = $event ?? 1"
            />
          </KitFormField>
        </div>
        <OptionRow
          v-model="lotto.entryAdd.paid"
          label="Mark as paid"
          hint="Records it all as paid, which adds it to the pot."
        />
        <div>
          <KitButton type="submit" variant="success" :loading="lotto.addingEntry">
            <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template>
            Add Entry
          </KitButton>
        </div>
      </form>

      <!-- Entries -->
      <h2 class="section-heading">Entries ({{ lotto.entries.length }})</h2>
      <KitDataTable
        :rows="lotto.entries"
        :columns="entryColumns"
        row-key="id"
        label="Entries"
        :searchable="lotto.entries.length > 10"
        :page-size="25"
        stack-below="40rem"
        :loading="lotto.detailLoading"
        empty-title="No entries yet"
      >
        <template #cell-characterName="{ row }">
          {{ participantLabel(row.characterName, row.world) }}
          <StatusText v-if="lotto.winner?.id === row.id" tone="success">
            {{ isOpen ? 'Picked' : 'Winner' }}
          </StatusText>
        </template>
        <template #cell-paymentState="{ row }">
          <KitButton
            v-if="isOpen"
            size="small"
            :variant="PAID[row.paymentState].variant"
            title="Record a payment"
            @click="payingEntry = row"
          >
            {{ PAID[row.paymentState].label }}
          </KitButton>
          <template v-else>{{ PAID[row.paymentState].label }}</template>
          <span v-if="row.paymentState === 'partial'" class="text-muted text-xs nowrap">
            {{ paidOf(row) }}
          </span>
        </template>
        <template #cell-actions="{ row }">
          <KitIconButton
            variant="danger"
            size="small"
            :label="`Delete ${row.characterName}'s entry`"
            @click="lotto.deleteEntry(row)"
          >
            <font-awesome-icon :icon="['fas', 'trash']" />
          </KitIconButton>
        </template>
      </KitDataTable>

      <GilLotteryPaymentModal
        v-if="payingEntry"
        :lottery="lottery"
        :entry="payingEntry"
        @saved="payingEntry = null"
        @close="payingEntry = null"
      />
    </AdminPanel>

    <!-- -- List --------------------------------------------------------------------- -->
    <RecordList
      v-else
      title="Gil Lottery"
      :icon="['fad', 'sack-dollar']"
      noun="lotteries"
      new-label="New Lottery"
      :page="{ name: 'gil-lotteries' }"
      :records="lotto.lotteries"
      :loading="lotto.lotteriesLoading"
      :image="(l) => l.image"
      :columns="columns"
      :closed-columns="closedColumns"
      @new="openNew"
      @open="openLottery"
    >
      <template #note="{ row }">
        {{ gilLotteryCostLabel(row) }} - {{ gilLotteryChancesLabel(row) }} in the draw
      </template>
      <template #actions="{ row }">
        <RecordActions
          row
          :record="row"
          :page="pageOf(row)"
          @edit="editLottery(row)"
          @duplicate="copyLottery(row)"
          @set-closed="lotto.setClosed(row, $event)"
          @delete="deleteLottery(row)"
        />
      </template>
    </RecordList>
  </div>
</template>
