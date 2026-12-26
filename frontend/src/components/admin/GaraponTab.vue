<script setup lang="ts">
/**
 * Admin Garapon manager, in the layout every system whose items open and close keeps
 * (docs/admin-ui.md):
 *
 *   - list: the current garapons and the closed ones, each with every action on its row.
 *   - detail: the selected garapon: its prizes and their odds.
 *   - links: the players' drawing links, and the form that adds one while it is open.
 *   - log: every draw made.
 *   - form: the create/edit/copy form (GaraponFormTab).
 *
 * The links and the log open from a row as well as from the garapon's page, and Back
 * returns to whichever it was. A garapon has no public page: a player gets a link of
 * their own. All state + actions come from the garapons store.
 */
import { computed, ref } from 'vue'
import { storeToRefs } from 'pinia'
import {
  KitButton,
  KitDataTable,
  KitDescriptionItem,
  KitDescriptionList,
  KitFormField,
  KitIconButton,
  KitNumberField,
  KitTextField,
  type KitColumn,
  type KitSort,
} from '@jwill89/shared-components-vue'
import AdminPanel from '@/components/common/ui/AdminPanel.vue'
import BallSwatch from '@/components/common/ui/BallSwatch.vue'
import MomentText from '@/components/common/ui/MomentText.vue'
import RecordAction from '@/components/common/ui/RecordAction.vue'
import RecordActions from '@/components/common/ui/RecordActions.vue'
import RecordList from '@/components/common/ui/RecordList.vue'
import RecordStatus from '@/components/common/ui/RecordStatus.vue'
import SubPageHeader from '@/components/common/ui/SubPageHeader.vue'
import WorldPicker from '@/components/common/ui/WorldPicker.vue'
import StatusText from '@/components/common/ui/StatusText.vue'
import GaraponFormTab from './GaraponFormTab.vue'
import { useRecordScreens } from '@/composables/useRecordScreens'
import { useGaraponsStore } from '@/stores/garapons'
import { assetUrl } from '@/lib/assets'
import { momentLabel } from '@/lib/datetime'
import { rateTotal, ratePct } from '@/lib/garapon'
import { participantLabel } from '@/lib/participant'
import { ACTIONS, momentColumn } from '@/lib/tables'
import type { Garapon, GaraponDraw, GaraponPlayer, GaraponPrize } from '@/api/client'

const garapons = useGaraponsStore()

const { selectedGarapon: garapon } = storeToRefs(garapons)
const { screen, here, open, toDetail, toList, back } = useRecordScreens<'links' | 'log' | 'form'>(
  garapon,
)
const isOpen = computed(() => garapon.value?.status === 'open')

// -- The list -----------------------------------------------------------------
const columns: KitColumn<Garapon>[] = [
  { key: 'playerCount', label: 'Links', sortable: true, align: 'end' },
  { key: 'drawCount', label: 'Draws', sortable: true, align: 'end' },
]

/** How a garapon draws, in a line: its draws per link, and the rally it serves. */
function drawsLabel(g: Garapon): string {
  const draws = `${g.defaultDraws.toLocaleString()} ${g.defaultDraws === 1 ? 'draw' : 'draws'} per link`
  return g.stampRallyTitle ? `${draws}, with ${g.stampRallyTitle}` : draws
}

// -- The prizes ---------------------------------------------------------------
const weights = computed(() => rateTotal(garapon.value?.prizes ?? []))
const prizeColumns = computed<KitColumn<GaraponPrize>[]>(() => [
  { key: 'name', label: 'Prize', rowHeader: true, sortable: true },
  { key: 'rate', label: 'Draw Weight', sortable: true, align: 'end' },
  {
    key: 'odds',
    label: 'Chance',
    align: 'end',
    text: (p) => ratePct(p.rate, weights.value),
  },
])

// -- The links and the log ----------------------------------------------------
const linkColumns: KitColumn<GaraponPlayer>[] = [
  {
    key: 'playerName',
    label: 'Character',
    rowHeader: true,
    sortable: true,
    text: (p) => participantLabel(p.playerName, p.world),
  },
  {
    key: 'drawsUsed',
    label: 'Draws Used',
    sortable: true,
    align: 'end',
    text: (p) => `${p.drawsUsed} of ${p.maxDraws}`,
    sortValue: (p) => p.drawsUsed,
  },
  momentColumn('createdAt', 'Added', (p) => p.createdAt),
  ACTIONS,
]
const logColumns: KitColumn<GaraponDraw>[] = [
  { key: 'playerName', label: 'Character', rowHeader: true, sortable: true },
  // "Which prizes went out, and how many of each" is what this log gets asked.
  { key: 'prizeName', label: 'Prize', sortable: true, filter: true },
  momentColumn('drawnAt', 'Drawn', (d) => d.drawnAt),
]
// The newest first in both: a link just added lands on top.
const linkSort = ref<KitSort | null>({ key: 'createdAt', direction: 'descending' })
const logSort = ref<KitSort | null>({ key: 'drawnAt', direction: 'descending' })

/** Whether a link can't be deleted yet: it has drawn, and the garapon is still open. */
function isKept(p: GaraponPlayer): boolean {
  return isOpen.value && p.drawsUsed > 0
}

// -- Navigation ---------------------------------------------------------------
function openNew(): void {
  garapons.newGaraponForm()
  open('form')
}
function openGarapon(g: Garapon): void {
  garapons.viewGarapon(g)
  toDetail()
}
/** Opens a garapon's links or its log, from its row or its own page. */
function openPart(g: Garapon, part: 'links' | 'log'): void {
  if (here() === 'list') {
    garapons.viewGarapon(g)
  }
  open(part)
}
async function editGarapon(g: Garapon): Promise<void> {
  const from = here()
  if (await garapons.openGaraponForm(g)) {
    open('form', from)
  }
}
async function copyGarapon(g: Garapon): Promise<void> {
  if (await garapons.openGaraponForm(g, true)) {
    open('form', 'list')
  }
}
/** Deletes a garapon; its own page has nothing left to show, so it goes back to the list. */
async function deleteGarapon(g: Garapon): Promise<void> {
  await garapons.deleteGarapon(g)
  if (!garapon.value) {
    toList()
  }
}
</script>

<template>
  <div class="tab-body">
    <!-- -- Form ---------------------------------------------------------------- -->
    <GaraponFormTab v-if="screen === 'form'" @saved="back" @cancel="back" />

    <!-- -- Detail -------------------------------------------------------------- -->
    <AdminPanel v-else-if="screen === 'detail' && garapon">
      <SubPageHeader :title="garapon.title" @back="toList">
        <template #status><RecordStatus :record="garapon" /></template>
      </SubPageHeader>
      <RecordActions
        class="mb-16"
        :record="garapon"
        @edit="editGarapon(garapon)"
        @duplicate="copyGarapon(garapon)"
        @set-closed="garapons.setGaraponClosed(garapon, $event)"
        @delete="deleteGarapon(garapon)"
      >
        <RecordAction
          :label="`Drawing Links (${garapons.garaponPlayers.length})`"
          :icon="['fas', 'link']"
          @click="openPart(garapon, 'links')"
        />
        <RecordAction
          :label="`Draw Log (${garapons.garaponDraws.length})`"
          :icon="['fas', 'clipboard-list']"
          @click="openPart(garapon, 'log')"
        />
      </RecordActions>

      <div class="record-facts mb-16">
        <img
          v-if="garapon.grandPrizeImage"
          :src="assetUrl(garapon.grandPrizeImage)"
          alt="Grand prize"
        />
        <KitDescriptionList>
          <KitDescriptionItem term="Draws per link">
            {{ garapon.defaultDraws.toLocaleString() }}
          </KitDescriptionItem>
          <KitDescriptionItem v-if="garapon.stampRallyTitle" term="Stamp rally">
            {{ garapon.stampRallyTitle }}
          </KitDescriptionItem>
          <KitDescriptionItem term="Created">{{
            momentLabel(garapon.createdAt)
          }}</KitDescriptionItem>
        </KitDescriptionList>
      </div>

      <h2 class="section-heading">Prizes ({{ garapon.prizes.length }})</h2>
      <KitDataTable
        :rows="garapon.prizes"
        :columns="prizeColumns"
        row-key="id"
        label="Prizes"
        stack-below="28rem"
        :loading="garapons.detailLoading"
        empty-title="No prizes yet"
      >
        <template #cell-name="{ row }">
          <span class="record-named">
            <BallSwatch :color="row.ballColor" /> {{ row.name }}
            <StatusText v-if="row.isGrand" tone="success" :icon="['fad', 'trophy']">
              Grand prize
            </StatusText>
          </span>
        </template>
      </KitDataTable>
    </AdminPanel>

    <!-- -- Drawing links -------------------------------------------------------- -->
    <AdminPanel v-else-if="screen === 'links' && garapon">
      <SubPageHeader
        :icon="['fad', 'link']"
        :title="`Drawing Links - ${garapon.title}`"
        @back="back"
      >
        <template #status><RecordStatus :record="garapon" /></template>
      </SubPageHeader>

      <form
        v-if="isOpen"
        class="subpanel form-stack mb-16"
        @submit.prevent="garapons.createPlayer()"
      >
        <h2 class="section-heading">
          <font-awesome-icon :icon="['fad', 'plus']" /> Add Drawing Link
        </h2>
        <div class="form-columns">
          <KitFormField v-slot="field" label="Character Name">
            <KitTextField
              v-bind="field"
              v-model="garapons.playerAdd.playerName"
              autocomplete="off"
            />
          </KitFormField>
          <WorldPicker v-model="garapons.playerAdd.world" placeholder="Select their world..." />
          <KitFormField v-slot="field" label="Draws">
            <KitNumberField
              v-bind="field"
              :model-value="garapons.playerAdd.maxDraws"
              :min="1"
              @update:model-value="garapons.playerAdd.maxDraws = $event ?? 1"
            />
          </KitFormField>
        </div>
        <div>
          <KitButton type="submit" variant="success" :loading="garapons.creatingPlayer">
            <template #icon><font-awesome-icon :icon="['fas', 'plus']" /></template>
            Add Drawing Link
          </KitButton>
        </div>
      </form>

      <h2 class="section-heading">Drawing Links ({{ garapons.garaponPlayers.length }})</h2>
      <p v-if="garapons.garaponPlayers.some(isKept)" class="text-muted text-sm mb-12">
        A link that has drawn can be deleted once the garapon is closed. Its draws stay in the log.
      </p>
      <KitDataTable
        v-model:sort="linkSort"
        :rows="garapons.garaponPlayers"
        :columns="linkColumns"
        row-key="id"
        label="Drawing links"
        :searchable="garapons.garaponPlayers.length > 10"
        :page-size="25"
        stack-below="40rem"
        :loading="garapons.detailLoading"
        empty-title="No drawing links yet"
      >
        <template #cell-actions="{ row }">
          <div class="record-buttons">
            <KitIconButton
              variant="secondary"
              size="small"
              :label="`Copy ${row.playerName}'s drawing link`"
              @click="garapons.copyPlayerLink(row)"
            >
              <font-awesome-icon :icon="['fas', 'link']" />
            </KitIconButton>
            <KitIconButton
              v-if="row.stampCardToken"
              variant="secondary"
              size="small"
              :label="`Copy ${row.playerName}'s stamp card link`"
              @click="garapons.copyStampCardLink(row)"
            >
              <font-awesome-icon :icon="['fas', 'stamp']" />
            </KitIconButton>
            <KitIconButton
              variant="danger"
              size="small"
              :label="`Delete ${row.playerName}'s drawing link`"
              :disabled="isKept(row)"
              @click="garapons.deletePlayer(row)"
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

    <!-- -- Draw log ------------------------------------------------------------- -->
    <AdminPanel v-else-if="screen === 'log' && garapon">
      <SubPageHeader
        :icon="['fad', 'clipboard-list']"
        :title="`Draw Log - ${garapon.title}`"
        @back="back"
      >
        <template #status><RecordStatus :record="garapon" /></template>
      </SubPageHeader>
      <KitDataTable
        v-model:sort="logSort"
        :rows="garapons.garaponDraws"
        :columns="logColumns"
        row-key="id"
        label="Draws"
        :searchable="garapons.garaponDraws.length > 0"
        search-label="Search by character or prize"
        :page-size="25"
        :csv="garapons.garaponDraws.length ? 'garapon-draw-log' : undefined"
        resizable
        stack-below="40rem"
        :loading="garapons.detailLoading"
        empty-title="No draws yet"
      >
        <template #cell-prizeName="{ row }">
          <span class="record-named">
            <BallSwatch :color="row.ballColor" size="sm" /> {{ row.prizeName }}
          </span>
        </template>
        <template #cell-drawnAt="{ row }">
          <MomentText :text="momentLabel(row.drawnAt)" />
        </template>
      </KitDataTable>
    </AdminPanel>

    <!-- -- List ---------------------------------------------------------------- -->
    <RecordList
      v-else
      title="Garapon"
      :icon="['fad', 'ferris-wheel']"
      noun="garapons"
      new-label="New Garapon"
      :records="garapons.garapons"
      :loading="garapons.garaponsLoading"
      :image="(g) => g.grandPrizeImage"
      :columns="columns"
      undated
      @new="openNew"
      @open="openGarapon"
    >
      <template #note="{ row }">{{ drawsLabel(row) }}</template>
      <template #actions="{ row }">
        <RecordActions
          row
          :record="row"
          @edit="editGarapon(row)"
          @duplicate="copyGarapon(row)"
          @set-closed="garapons.setGaraponClosed(row, $event)"
          @delete="deleteGarapon(row)"
        >
          <RecordAction
            label="Drawing Links"
            :icon="['fas', 'link']"
            :record="row.title"
            @click="openPart(row, 'links')"
          />
          <RecordAction
            label="Draw Log"
            :icon="['fas', 'clipboard-list']"
            :record="row.title"
            @click="openPart(row, 'log')"
          />
        </RecordActions>
      </template>
    </RecordList>
  </div>
</template>
