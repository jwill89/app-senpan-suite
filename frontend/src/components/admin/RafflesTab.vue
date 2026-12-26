<script setup lang="ts">
/**
 * Admin Raffles manager, in the layout every system whose items open and close keeps
 * (docs/admin-ui.md):
 *
 *   - list: the current raffles and the closed ones, each with every action on its row.
 *   - detail: the selected raffle (winner pick/verify, add entry, entries table). What
 *     changes a raffle is there only while it is open, so it doubles as the closed view.
 *   - form: the create/edit/copy form (RaffleFormTab).
 *
 * All state + actions come from the raffles store.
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
import RaffleFormTab from './RaffleFormTab.vue'
import RafflePaymentModal from './RafflePaymentModal.vue'
import {
  useRafflesStore,
  entryAmountCollected,
  entryTicketPrice,
  raffleAcceptsSignups,
  raffleCostLabel,
  raffleHasCost,
} from '@/stores/raffles'
import { useRecordScreens } from '@/composables/useRecordScreens'
import { assetUrl } from '@/lib/assets'
import { windowLabel } from '@/lib/datetime'
import { participantLabel } from '@/lib/participant'
import type { Raffle, RaffleEntry } from '@/api/client'
import { ACTIONS } from '@/lib/tables'

const raffles = useRafflesStore()

const { selectedRaffle: raffle } = storeToRefs(raffles)
const { screen, open, toDetail, toList, back } = useRecordScreens<'form'>(raffle)
const isOpen = computed(() => raffle.value?.status === 'open')

// -- The list -----------------------------------------------------------------
const columns: KitColumn<Raffle>[] = [
  {
    key: 'paidTotal',
    label: 'Collected',
    sortable: true,
    align: 'end',
    text: (r) => gilLabel(r.paidTotal),
    sortValue: (r) => r.paidTotal,
  },
]
const closedColumns: KitColumn<Raffle>[] = [
  { key: 'winnerName', label: 'Winner', sortable: true, text: (r) => r.winnerName ?? '-' },
]

function pageOf(r: Raffle): RouteLocationRaw {
  return { name: 'raffle-detail', params: { id: r.id } }
}

/** How a raffle is entered, in a line: its price, or that it is details only. */
function entryLabel(r: Raffle): string {
  return raffleAcceptsSignups(r) ? raffleCostLabel(r) || 'Free to enter' : 'Details only'
}

/** Gil amount formatted with thousands separators (or "-" for nothing). */
function gilLabel(amount: number | null | undefined): string {
  return amount ? `${amount.toLocaleString()} gil` : '-'
}

// -- Entries table ------------------------------------------------------------
/** Does the selected raffle charge for entries (drives the cost column)? */
const charges = computed(() => !!raffle.value && raffleHasCost(raffle.value))

// A closed raffle is read-only, so its entries lose their actions. A details-only (or
// free) raffle collects nothing, so the money column would only ever read 0; the paid
// column stays in every mode, since a paying raffle draws on settled tickets.
const entryColumns = computed<KitColumn<RaffleEntry>[]>(() => [
  {
    key: 'characterName',
    label: 'Character',
    rowHeader: true,
    sortable: true,
    text: (e) => participantLabel(e.characterName, e.world),
  },
  { key: 'numEntries', label: 'Entries', sortable: true, align: 'end' },
  ...(charges.value
    ? [
        {
          key: 'cost',
          label: 'Cost',
          align: 'end',
          text: (e) => (raffle.value ? gilLabel(entryTicketPrice(raffle.value, e)) : ''),
        } satisfies KitColumn<RaffleEntry>,
      ]
    : []),
  { key: 'paymentState', label: 'Paid', sortable: true, text: (e) => PAID[e.paymentState].label },
  ...(isOpen.value ? [ACTIONS] : []),
])

/** What an entry has actually handed over, once its waivers are netted off. */
function entryCollected(e: RaffleEntry): number {
  return raffle.value ? entryAmountCollected(raffle.value, e) : 0
}

// The entry whose payment is being recorded (null = modal closed).
const payingEntry = ref<RaffleEntry | null>(null)

/** The Paid button's word and look, by how far the entry has settled. */
const PAID: Record<RaffleEntry['paymentState'], { label: string; variant: KitButtonVariant }> = {
  paid: { label: 'Paid', variant: 'success' },
  partial: { label: 'Partial', variant: 'warning' },
  unpaid: { label: 'Unpaid', variant: 'secondary' },
}

// -- Navigation ---------------------------------------------------------------
function openNew(): void {
  raffles.newRaffleForm()
  open('form')
}
function openRaffle(r: Raffle): void {
  payingEntry.value = null
  raffles.viewRaffle(r)
  toDetail()
}
function editRaffle(r: Raffle): void {
  raffles.editRaffleForm(r)
  open('form')
}
function copyRaffle(r: Raffle): void {
  raffles.copyRaffleForm(r)
  open('form', 'list')
}
/** Deletes a raffle; its own page has nothing left to show, so it goes back to the list. */
async function deleteRaffle(r: Raffle): Promise<void> {
  await raffles.deleteRaffle(r)
  if (!raffle.value) {
    toList()
  }
}
</script>

<template>
  <div class="tab-body">
    <!-- -- Form ---------------------------------------------------------------- -->
    <RaffleFormTab v-if="screen === 'form'" @saved="back" @cancel="back" />

    <!-- -- Detail (open controls gated by status; doubles as the closed view) ---- -->
    <AdminPanel v-else-if="screen === 'detail' && raffle">
      <SubPageHeader :title="raffle.title" @back="toList">
        <template #status><RecordStatus :record="raffle" /></template>
      </SubPageHeader>
      <!-- Close without a winner: what a raffle that drew nobody needs, and the only
           way to retire a details-only one, whose draw happens elsewhere. Verifying a
           winner still closes as part of that flow. -->
      <RecordActions
        class="mb-16"
        :record="raffle"
        :page="pageOf(raffle)"
        @edit="editRaffle(raffle)"
        @duplicate="copyRaffle(raffle)"
        @set-closed="raffles.setRaffleClosed(raffle, $event)"
        @delete="deleteRaffle(raffle)"
      />

      <div class="record-facts mb-16">
        <img v-if="raffle.prizeImage" :src="assetUrl(raffle.prizeImage)" alt="Prize" />
        <KitDescriptionList>
          <KitDescriptionItem term="Entry">{{ entryLabel(raffle) }}</KitDescriptionItem>
          <KitDescriptionItem term="Most each">{{ raffle.maxEntries }}</KitDescriptionItem>
          <KitDescriptionItem v-if="raffle.paidTotal !== null" term="Collected">
            {{ gilLabel(raffle.paidTotal) }}
          </KitDescriptionItem>
          <KitDescriptionItem term="Dates">
            {{ windowLabel(raffle.availableFrom, raffle.availableTo) }}
          </KitDescriptionItem>
          <KitDescriptionItem v-if="raffle.festivalMapName" term="Festival">
            {{ raffle.festivalMapName
            }}<template v-if="raffle.stallName"> - {{ raffle.stallName }}</template>
          </KitDescriptionItem>
        </KitDescriptionList>
      </div>

      <!-- Winner section -->
      <div v-if="raffles.raffleWinner" class="raffle-winner-panel">
        <h2 class="section-heading">
          <font-awesome-icon :icon="['fad', 'trophy']" />
          {{ isOpen ? 'Picked' : 'Winner' }}:
          {{ participantLabel(raffles.raffleWinner.characterName, raffles.raffleWinner.world) }}
        </h2>
        <p class="text-muted text-sm mb-12">{{ raffles.raffleWinner.numEntries }} entries</p>
        <div v-if="isOpen" class="flex-toolbar">
          <KitButton
            variant="primary"
            :disabled="raffles.pickingWinner"
            @click="raffles.verifyRaffleWinner()"
          >
            <template #icon><font-awesome-icon :icon="['fas', 'circle-check']" /></template>
            Confirm Winner
          </KitButton>
          <KitButton
            variant="warning"
            :loading="raffles.pickingWinner"
            @click="raffles.pickAnotherWinner()"
          >
            <template #icon><font-awesome-icon :icon="['fas', 'rotate']" /></template>
            Pick Another
          </KitButton>
        </div>
      </div>
      <div v-else-if="isOpen" class="mb-16">
        <KitButton
          variant="primary"
          size="large"
          :loading="raffles.pickingWinner"
          @click="raffles.pickRaffleWinner()"
        >
          <template #icon><font-awesome-icon :icon="['fas', 'dice']" /></template>
          Pick a Winner
        </KitButton>
      </div>

      <!-- Add entry (admin, open only) -->
      <form
        v-if="isOpen"
        class="subpanel form-stack mb-16"
        @submit.prevent="raffles.addRaffleEntry()"
      >
        <h2 class="section-heading"><font-awesome-icon :icon="['fad', 'plus']" /> Add Entry</h2>
        <div class="form-columns">
          <KitFormField v-slot="field" label="Character Name">
            <KitTextField
              v-bind="field"
              v-model="raffles.entryAdd.characterName"
              autocomplete="off"
            />
          </KitFormField>
          <WorldPicker v-model="raffles.entryAdd.world" />
          <KitFormField v-slot="field" label="Entries">
            <KitNumberField
              v-bind="field"
              :model-value="raffles.entryAdd.numEntries"
              :min="1"
              :max="raffle.maxEntries"
              @update:model-value="raffles.entryAdd.numEntries = $event ?? 1"
            />
          </KitFormField>
          <KitFormField
            v-if="charges && raffles.entryAdd.paid"
            v-slot="field"
            label="Amount Waived"
            hint="In gil, off what they paid."
          >
            <KitNumberField
              v-bind="field"
              :model-value="raffles.entryAdd.amountWaived"
              :min="0"
              @update:model-value="raffles.entryAdd.amountWaived = $event ?? 0"
            />
          </KitFormField>
        </div>
        <OptionRow
          v-model="raffles.entryAdd.paid"
          label="Mark as paid"
          hint="Records every one of these entries as paid for."
        />
        <div>
          <KitButton type="submit" variant="success" :loading="raffles.addingEntry">
            <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template>
            Add Entry
          </KitButton>
        </div>
      </form>

      <!-- Entries table -->
      <h2 class="section-heading">Entries ({{ raffles.raffleEntries.length }})</h2>
      <KitDataTable
        :rows="raffles.raffleEntries"
        :columns="entryColumns"
        row-key="id"
        label="Entries"
        :searchable="raffles.raffleEntries.length > 10"
        :page-size="25"
        stack-below="40rem"
        :loading="raffles.detailLoading"
        empty-title="No entries yet"
      >
        <template #cell-characterName="{ row }">
          {{ participantLabel(row.characterName, row.world) }}
          <StatusText v-if="raffles.raffleWinner?.id === row.id" tone="success">
            {{ isOpen ? 'Picked' : 'Winner' }}
          </StatusText>
        </template>
        <template #cell-numEntries="{ row }">
          {{ row.numEntries }}
          <span v-if="row.paymentState === 'partial'" class="text-muted text-xs nowrap">
            ({{ row.paidEntries }} paid)
          </span>
        </template>
        <template #cell-cost="{ row }">
          {{ entryTicketPrice(raffle, row).toLocaleString() }}
          <!-- A waiver only makes sense next to what it reduced, so the collected
               figure rides along with it rather than earning its own column. -->
          <div v-if="row.amountWaived > 0" class="text-muted text-xs nowrap">
            -{{ row.amountWaived.toLocaleString() }} waived =
            {{ entryCollected(row).toLocaleString() }}
          </div>
        </template>
        <template #cell-paymentState="{ row }">
          <KitButton
            v-if="isOpen"
            size="small"
            :variant="PAID[row.paymentState].variant"
            :title="charges ? 'Record a payment' : 'Mark this entry paid'"
            @click="payingEntry = row"
          >
            {{ PAID[row.paymentState].label }}
          </KitButton>
          <template v-else>{{ PAID[row.paymentState].label }}</template>
        </template>
        <template #cell-actions="{ row }">
          <KitIconButton
            variant="danger"
            size="small"
            :label="`Delete ${row.characterName}'s entry`"
            @click="raffles.deleteEntry(row)"
          >
            <font-awesome-icon :icon="['fas', 'trash']" />
          </KitIconButton>
        </template>
      </KitDataTable>

      <RafflePaymentModal
        v-if="payingEntry"
        :raffle="raffle"
        :entry="payingEntry"
        @saved="payingEntry = null"
        @close="payingEntry = null"
      />
    </AdminPanel>

    <!-- -- List ---------------------------------------------------------------- -->
    <RecordList
      v-else
      title="Raffles"
      :icon="['fad', 'ticket']"
      noun="raffles"
      new-label="New Raffle"
      :page="{ name: 'raffles' }"
      :records="raffles.raffles"
      :loading="raffles.rafflesLoading"
      :image="(r) => r.prizeImage"
      :columns="columns"
      :closed-columns="closedColumns"
      @new="openNew"
      @open="openRaffle"
    >
      <template #note="{ row }">{{ entryLabel(row) }}</template>
      <template #actions="{ row }">
        <RecordActions
          row
          :record="row"
          :page="pageOf(row)"
          @edit="editRaffle(row)"
          @duplicate="copyRaffle(row)"
          @set-closed="raffles.setRaffleClosed(row, $event)"
          @delete="deleteRaffle(row)"
        />
      </template>
    </RecordList>
  </div>
</template>
