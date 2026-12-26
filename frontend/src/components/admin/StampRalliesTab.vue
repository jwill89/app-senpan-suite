<script setup lang="ts">
/**
 * Admin Stamp Rally manager, in the layout every system whose items open and close keeps
 * (docs/admin-ui.md):
 *
 *   - list: the current rallies and the closed ones, each with every action on its row. The
 *     Stalls column opens a dialog that pauses a rally's stalls without leaving the list.
 *   - detail: the selected rally: its card as a visitor sees it, its stalls and its prizes.
 *   - cards: the participants' cards, and the form that adds one while it is open.
 *   - logs: every stamp collected, each participant's kept together, live.
 *   - form: the create/edit/copy form (StampRallyFormTab).
 *
 * The cards and the log open from a row as well as from the rally's page. All state +
 * actions come from the stampRallies store.
 */
import { computed, ref } from 'vue'
import { storeToRefs } from 'pinia'
import type { RouteLocationRaw } from 'vue-router'
import {
  KitButton,
  KitDataTable,
  KitDescriptionItem,
  KitDescriptionList,
  KitDialog,
  KitFormField,
  KitIconButton,
  KitSegmentedControl,
  KitTextField,
  type KitColumn,
  type KitSort,
} from '@jwill89/shared-components-vue'
import AdminPanel from '@/components/common/ui/AdminPanel.vue'
import MomentText from '@/components/common/ui/MomentText.vue'
import RecordAction from '@/components/common/ui/RecordAction.vue'
import RecordActions from '@/components/common/ui/RecordActions.vue'
import RecordList from '@/components/common/ui/RecordList.vue'
import RecordStatus from '@/components/common/ui/RecordStatus.vue'
import StampCardCanvas, { type CanvasItem } from '@/components/common/ui/StampCardCanvas.vue'
import SubPageHeader from '@/components/common/ui/SubPageHeader.vue'
import WorldPicker from '@/components/common/ui/WorldPicker.vue'
import StatusText from '@/components/common/ui/StatusText.vue'
import RallyStalls from './RallyStalls.vue'
import StampRallyFormTab from './StampRallyFormTab.vue'
import { useRecordScreens } from '@/composables/useRecordScreens'
import { useStampRalliesStore } from '@/stores/stampRallies'
import { assetUrl } from '@/lib/assets'
import { momentLabel, windowLabel } from '@/lib/datetime'
import { participantLabel } from '@/lib/participant'
import { stampTypeShort } from '@/lib/stampcard'
import { ACTIONS, momentColumn } from '@/lib/tables'
import type { StampRally, StampRallyCard, StampRallyLogEntry, StampRallyPrize } from '@/api/client'

const store = useStampRalliesStore()

const { selectedRally: rally } = storeToRefs(store)
const { screen, here, open, toDetail, toList, back } = useRecordScreens<'cards' | 'logs' | 'form'>(
  rally,
)
const isOpen = computed(() => rally.value?.status === 'open')

// -- The list -----------------------------------------------------------------
const columns: KitColumn<StampRally>[] = [
  { key: 'cardCount', label: 'Cards', sortable: true },
  {
    key: 'stalls',
    label: 'Stalls',
    sortable: true,
    text: stallsLabel,
    sortValue: (r) => r.activeStampCount,
  },
]

/** The rally's public page, where anyone can take a card; only one open to sign-ups has it. */
function pageOf(r: StampRally): RouteLocationRaw | undefined {
  return r.publicSignup ? { name: 'stamp-rally-signup', params: { id: r.id } } : undefined
}

function counted(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}

/** How many stalls can be stamped at now; a closed rally's are only counted. */
function stallsLabel(r: StampRally): string {
  if (!r.stampCount) {
    return 'None'
  }
  return r.status === 'closed'
    ? String(r.stampCount)
    : `${r.activeStampCount} of ${r.stampCount} open`
}

/** What finishes a card, in a line. */
function completionLabel(r: StampRally): string {
  return r.completionMode === 'counts'
    ? `Complete at ${counted(r.requiredFood, 'food stamp')} and ${counted(r.requiredGame, 'game stamp')}`
    : 'Complete at every stamp'
}

/** The rally whose stalls are being paused from the list. */
const pausingId = ref<number | null>(null)
const pausing = computed(() => store.rallies.find((r) => r.id === pausingId.value))

async function openStalls(r: StampRally): Promise<void> {
  pausingId.value = r.id
  const read = await store.loadCardStamps(r.id)
  if (pausingId.value !== r.id) {
    // Closed again before they came.
    store.dropCardStamps(r.id)
  } else if (!read) {
    closeStalls()
  }
}
function closeStalls(): void {
  if (pausingId.value !== null) {
    store.dropCardStamps(pausingId.value)
  }
  pausingId.value = null
}

// -- The rally's page ---------------------------------------------------------
/**
 * Whether the preview shows the card full (every stamp and prize, the placeholder
 * standing in for one with no art) or empty, as a new participant sees it: the
 * not-stamped placeholder on every slot, each the same size.
 */
const preview = ref<'full' | 'empty'>('full')
const PREVIEWS = [
  { value: 'full', label: 'Every stamp' },
  { value: 'empty', label: 'No stamps yet' },
] as const
const previewItems = computed<CanvasItem[]>(() => {
  const r = rally.value
  if (!r) {
    return []
  }
  const item = (key: string, image: string, placement: CanvasItem['placement']) => {
    const placeholder = preview.value === 'empty' || !image
    return { key, image: placeholder ? r.notStampedImage : image, placement, placeholder }
  }
  return [
    ...r.stamps.map((s) => item(`s${s.id}`, s.image, s.placement)),
    ...r.prizes.map((p) => item(`p${p.id}`, p.image, p.placement)),
  ]
})

const prizeColumns: KitColumn<StampRallyPrize>[] = [
  { key: 'name', label: 'Prize', rowHeader: true, text: (p) => p.name || 'Unnamed prize' },
  {
    key: 'requiresAllStamps',
    label: 'Shown On',
    text: (p) => (p.requiresAllStamps ? 'A card with every stamp' : 'A complete card'),
  },
]

// -- The cards and the log ----------------------------------------------------
const cardColumns: KitColumn<StampRallyCard>[] = [
  {
    key: 'participantName',
    label: 'Character',
    rowHeader: true,
    sortable: true,
    text: (c) => participantLabel(c.participantName, c.world),
  },
  { key: 'collectedCount', label: 'Stamps', sortable: true, align: 'end' },
  {
    key: 'completed',
    label: 'Status',
    sortable: true,
    text: (c) => (c.completed ? 'Complete' : 'In progress'),
  },
  momentColumn('createdAt', 'Added', (c) => c.createdAt),
  ACTIONS,
]

// The newest first in both, as in Garapon: a card just added lands on top.
const cardSort = ref<KitSort | null>({ key: 'createdAt', direction: 'descending' })
const logSort = ref<KitSort | null>({ key: 'stampedAt', direction: 'descending' })

/** Whether a card can't be deleted yet: it holds stamps, and the rally is still open. */
function isKept(c: StampRallyCard): boolean {
  return isOpen.value && c.collectedCount > 0
}

/** The log's rows, numbered: an entry whose card and stamp are both gone has no id of its own. */
const logRows = computed(() => store.rallyLogs.map((entry, row) => ({ ...entry, row })))
const logColumns: KitColumn<StampRallyLogEntry & { row: number }>[] = [
  { key: 'stallName', label: 'Stall', rowHeader: true, sortable: true, filter: true },
  { key: 'participantName', label: 'Character', sortable: true },
  {
    key: 'stampType',
    label: 'Type',
    sortable: true,
    filter: true,
    text: (e) => stampTypeShort(e.stampType),
  },
  momentColumn('stampedAt', 'Stamped', (e) => e.stampedAt),
]

// -- Navigation ---------------------------------------------------------------
function openNew(): void {
  store.newRallyForm()
  open('form')
}
function openRally(r: StampRally): void {
  store.viewRally(r)
  toDetail()
}
/** Opens a rally's cards or its log, from its row or its own page. */
function openPart(r: StampRally, part: 'cards' | 'logs'): void {
  if (here() === 'list') {
    store.viewRally(r)
  }
  if (part === 'logs') {
    void store.loadRallyLogs(r.id)
  }
  open(part)
}
async function editRally(r: StampRally): Promise<void> {
  const from = here()
  if (await store.openRallyForm(r)) {
    open('form', from)
  }
}
async function copyRally(r: StampRally): Promise<void> {
  if (await store.openRallyForm(r, true)) {
    open('form', 'list')
  }
}
/** Deletes a rally; its own page has nothing left to show, so it goes back to the list. */
async function deleteRally(r: StampRally): Promise<void> {
  await store.deleteRally(r)
  if (!rally.value) {
    toList()
  }
}
</script>

<template>
  <div class="tab-body">
    <!-- -- Form ---------------------------------------------------------------- -->
    <StampRallyFormTab v-if="screen === 'form'" @saved="back" @cancel="back" />

    <!-- -- Detail -------------------------------------------------------------- -->
    <AdminPanel v-else-if="screen === 'detail' && rally">
      <SubPageHeader :title="rally.title" @back="toList">
        <template #status><RecordStatus :record="rally" /></template>
      </SubPageHeader>
      <RecordActions
        class="mb-16"
        :record="rally"
        :page="pageOf(rally)"
        @edit="editRally(rally)"
        @duplicate="copyRally(rally)"
        @set-closed="store.setRallyClosed(rally, $event)"
        @delete="deleteRally(rally)"
      >
        <RecordAction
          :label="`Cards (${store.rallyCards.length})`"
          :icon="['fas', 'id-card']"
          @click="openPart(rally, 'cards')"
        />
        <RecordAction
          label="Stamp Log"
          :icon="['fas', 'clipboard-list']"
          @click="openPart(rally, 'logs')"
        />
      </RecordActions>

      <div class="record-facts mb-16">
        <div class="rally-card form-stack">
          <StampCardCanvas
            :card-image="rally.cardImage"
            :items="previewItems"
            :placeholder-size="rally.placeholderSize"
          />
          <KitFormField v-slot="field" label="Shown With" group>
            <KitSegmentedControl v-bind="field" v-model="preview" :options="[...PREVIEWS]" />
          </KitFormField>
        </div>
        <KitDescriptionList>
          <KitDescriptionItem term="Card">{{ completionLabel(rally) }}</KitDescriptionItem>
          <KitDescriptionItem term="Sign-up">
            {{ rally.publicSignup ? 'Anyone, on its public page' : 'Staff hand out the cards' }}
          </KitDescriptionItem>
          <KitDescriptionItem term="Dates">
            {{ windowLabel(rally.availableFrom, rally.availableTo) }}
          </KitDescriptionItem>
          <KitDescriptionItem v-if="rally.festivalMapName" term="Festival">
            {{ rally.festivalMapName }}
          </KitDescriptionItem>
        </KitDescriptionList>
      </div>

      <h2 class="section-heading">Stalls ({{ rally.stamps.length }})</h2>
      <RallyStalls
        class="mb-16"
        :stamps="rally.stamps"
        :loading="store.detailLoading"
        :closed="!isOpen"
        @pause="(stamp, paused) => store.setStampPaused(stamp.id, paused)"
      />

      <h2 class="section-heading">Prizes ({{ rally.prizes.length }})</h2>
      <KitDataTable
        :rows="rally.prizes"
        :columns="prizeColumns"
        row-key="id"
        label="Prizes"
        stack-below="26rem"
        :loading="store.detailLoading"
        empty-title="No prizes on this card yet"
      >
        <template #cell-name="{ row }">
          <div class="record-named">
            <img v-if="row.image" :src="assetUrl(row.image)" class="rally-prize" alt="" />
            {{ row.name || 'Unnamed prize' }}
          </div>
        </template>
      </KitDataTable>
    </AdminPanel>

    <!-- -- Cards --------------------------------------------------------------- -->
    <AdminPanel v-else-if="screen === 'cards' && rally">
      <SubPageHeader :icon="['fad', 'id-card']" :title="`Cards - ${rally.title}`" @back="back">
        <template #status><RecordStatus :record="rally" /></template>
      </SubPageHeader>

      <form v-if="isOpen" class="subpanel form-stack mb-16" @submit.prevent="store.createCard()">
        <h2 class="section-heading"><font-awesome-icon :icon="['fad', 'plus']" /> Add Card</h2>
        <div class="form-columns">
          <KitFormField v-slot="field" label="Character Name">
            <KitTextField
              v-bind="field"
              v-model="store.cardAdd.participantName"
              autocomplete="off"
            />
          </KitFormField>
          <WorldPicker v-model="store.cardAdd.world" placeholder="Select their world..." />
        </div>
        <div>
          <KitButton type="submit" variant="success" :loading="store.creatingCard">
            <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template>
            Add Card
          </KitButton>
        </div>
      </form>

      <h2 class="section-heading">Cards ({{ store.rallyCards.length }})</h2>
      <p v-if="store.rallyCards.some(isKept)" class="text-muted text-sm mb-12">
        A card with stamps can be deleted once the rally is closed. Its stamps stay in the log.
      </p>
      <KitDataTable
        v-model:sort="cardSort"
        :rows="store.rallyCards"
        :columns="cardColumns"
        row-key="id"
        label="Cards"
        :searchable="store.rallyCards.length > 10"
        :page-size="25"
        stack-below="40rem"
        :loading="store.detailLoading"
        empty-title="No cards yet"
      >
        <template #cell-completed="{ row }">
          <StatusText v-if="row.completed" tone="success">Complete</StatusText>
          <template v-else>In progress</template>
        </template>
        <template #cell-actions="{ row }">
          <div class="record-buttons">
            <KitIconButton
              variant="secondary"
              size="small"
              :label="`Copy ${row.participantName}'s card link`"
              @click="store.copyCardLink(row)"
            >
              <font-awesome-icon :icon="['fas', 'link']" />
            </KitIconButton>
            <KitIconButton
              variant="danger"
              size="small"
              :label="`Delete ${row.participantName}'s card`"
              :disabled="isKept(row)"
              @click="store.deleteCard(row)"
            >
              <font-awesome-icon :icon="['fas', 'trash']" />
            </KitIconButton>
          </div>
        </template>
        <template #cell-createdAt="{ row }">
          <MomentText :text="momentLabel(row.createdAt)" />
        </template>
      </KitDataTable>
    </AdminPanel>

    <!-- -- Log ----------------------------------------------------------------- -->
    <AdminPanel v-else-if="screen === 'logs' && rally">
      <SubPageHeader
        :icon="['fad', 'clipboard-list']"
        :title="`Stamp Log - ${rally.title}`"
        @back="back"
      >
        <template #status><RecordStatus :record="rally" /></template>
      </SubPageHeader>
      <KitDataTable
        v-model:sort="logSort"
        :rows="logRows"
        :columns="logColumns"
        row-key="row"
        label="Stamps collected"
        group-by="participantName"
        :searchable="logRows.length > 0"
        search-label="Search by character or stall"
        :csv="logRows.length ? 'stamp-log' : undefined"
        resizable
        stack-below="40rem"
        :loading="store.logsLoading"
        empty-title="No stamps collected yet"
      >
        <template #cell-stampedAt="{ row }">
          <MomentText :text="momentLabel(row.stampedAt)" />
        </template>
      </KitDataTable>
    </AdminPanel>

    <!-- -- List ---------------------------------------------------------------- -->
    <RecordList
      v-else
      title="Stamp Rally"
      :icon="['fad', 'stamp']"
      noun="stamp rallies"
      new-label="New Stamp Rally"
      :page="{ name: 'stamp-rallies' }"
      :records="store.rallies"
      :loading="store.ralliesLoading"
      :image="(r) => r.cardImage"
      :columns="columns"
      @new="openNew"
      @open="openRally"
    >
      <template #note="{ row }">{{ completionLabel(row) }}</template>
      <template #cell-cardCount="{ row }">
        {{ row.cardCount }}
        <span v-if="row.cardCount" class="record-list__under"
          >{{ row.completedCount }} complete</span
        >
      </template>
      <template #cell-stalls="{ row }">
        <KitButton
          v-if="row.status !== 'closed' && row.stampCount"
          size="small"
          @click="openStalls(row)"
        >
          <template #icon><font-awesome-icon :icon="['fas', 'pause']" /></template>
          {{ stallsLabel(row)
          }}<span class="sr-only">: pause or open {{ row.title }}'s stalls</span>
        </KitButton>
        <template v-else>{{ stallsLabel(row) }}</template>
      </template>
      <template #actions="{ row }">
        <RecordActions
          row
          :record="row"
          :page="pageOf(row)"
          @edit="editRally(row)"
          @duplicate="copyRally(row)"
          @set-closed="store.setRallyClosed(row, $event)"
          @delete="deleteRally(row)"
        >
          <RecordAction
            label="Cards"
            :icon="['fas', 'id-card']"
            :record="row.title"
            @click="openPart(row, 'cards')"
          />
          <RecordAction
            label="Stamp Log"
            :icon="['fas', 'clipboard-list']"
            :record="row.title"
            @click="openPart(row, 'logs')"
          />
        </RecordActions>
      </template>
    </RecordList>

    <KitDialog
      v-if="pausing"
      open
      width="wide"
      :title="`Stalls: ${pausing.title}`"
      @update:open="closeStalls"
    >
      <RallyStalls
        :stamps="store.cardStamps[pausing.id] ?? []"
        :loading="!store.cardStamps[pausing.id]"
        @pause="
          (stamp, paused) => pausing && store.setStampPausedInList(pausing.id, stamp.id, paused)
        "
      />
    </KitDialog>
  </div>
</template>

<style scoped>
/* The card is the largest thing on its page, and still leaves room for the facts beside it. */
.rally-card {
  flex: 1 1 20rem;
  max-width: 32rem;
}

.rally-prize {
  flex: none;
  width: 44px;
  height: 44px;
  object-fit: contain;
}
</style>
