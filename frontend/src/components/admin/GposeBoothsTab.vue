<script setup lang="ts">
/**
 * Admin Gpose Booth manager, in the layout every system whose items open and close keeps
 * (docs/admin-ui.md):
 *
 *   - list: the current booths and the closed ones, each with every action on its row,
 *     marking its gposer away among them.
 *   - detail: one booth's sign-ups (GposeSignups).
 *   - form: the create/edit/copy form (GposeBoothFormTab).
 *   - types: the site's list of gpose types (GposeTypes), which every booth picks from.
 *
 * All state and actions come from the gpose store.
 */
import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import type { RouteLocationRaw } from 'vue-router'
import {
  KitButton,
  KitDescriptionItem,
  KitDescriptionList,
  type KitColumn,
} from '@jwill89/shared-components-vue'
import AdminPanel from '@/components/common/ui/AdminPanel.vue'
import OptionRow from '@/components/common/ui/OptionRow.vue'
import RecordAction from '@/components/common/ui/RecordAction.vue'
import RecordActions from '@/components/common/ui/RecordActions.vue'
import RecordList from '@/components/common/ui/RecordList.vue'
import RecordStatus from '@/components/common/ui/RecordStatus.vue'
import SubPageHeader from '@/components/common/ui/SubPageHeader.vue'
import StatusText from '@/components/common/ui/StatusText.vue'
import GposeBoothFormTab from './GposeBoothFormTab.vue'
import GposeSignups from './GposeSignups.vue'
import GposeTypes from './GposeTypes.vue'
import { useRecordScreens } from '@/composables/useRecordScreens'
import { useGposeStore } from '@/stores/gpose'
import { assetUrl } from '@/lib/assets'
import { windowLabel } from '@/lib/datetime'
import type { GposeBooth } from '@/api/client'

const gpose = useGposeStore()

const { selectedBooth: booth } = storeToRefs(gpose)
const { screen, here, open, toDetail, toList, back } = useRecordScreens<'form' | 'types'>(booth)

// -- The list -----------------------------------------------------------------
const columns: KitColumn<GposeBooth>[] = [
  {
    key: 'bookedCount',
    label: 'Sign-ups',
    sortable: true,
    align: 'end',
    text: (b) => placesLabel(b),
    sortValue: (b) => b.bookedCount,
  },
  { key: 'festivalMapName', label: 'Festival', sortable: true, text: (b) => festivalLabel(b) },
]

function pageOf(b: GposeBooth): RouteLocationRaw {
  return { name: 'gpose-booth', params: { id: b.id } }
}

/** The sign-ups holding a place, out of what a basic booth takes. */
function placesLabel(b: GposeBooth): string {
  return b.mode === 'basic' ? `${b.bookedCount} of ${b.maxSignups}` : String(b.bookedCount)
}

/** The festival a booth is filed under, and its stall; '-' for none. */
function festivalLabel(b: GposeBooth): string {
  return [b.festivalMapName, b.stallName].filter(Boolean).join(' - ') || '-'
}

function modeLabel(b: GposeBooth): string {
  return b.mode === 'timeslot' ? 'Timeslot sign-up' : 'Basic sign-up'
}

// -- The item page ------------------------------------------------------------
/** The open booth with its counts taken from the sign-ups, which move as staff work them. */
const counted = computed<GposeBooth | null>(() => {
  if (!booth.value || gpose.signupsLoading) {
    return booth.value
  }
  const held = gpose.signups.filter(
    (s) => !s.waitlisted && (s.status === 'waiting' || s.status === 'completed' || s.placeKept),
  )
  const waitlisted = gpose.signups.filter((s) => s.waitlisted && s.status === 'waiting')
  return { ...booth.value, bookedCount: held.length, waitlistCount: waitlisted.length }
})

// -- Navigation ---------------------------------------------------------------
function openNew(): void {
  gpose.newBoothForm()
  open('form')
}
function openBooth(b: GposeBooth): void {
  void gpose.viewBooth(b)
  toDetail()
}
async function editBooth(b: GposeBooth): Promise<void> {
  const from = here()
  if (await gpose.openBoothForm(b)) {
    open('form', from)
  }
}
async function copyBooth(b: GposeBooth): Promise<void> {
  if (await gpose.openBoothForm(b, true)) {
    open('form', 'list')
  }
}
/** Deletes a booth; its own page has nothing left to show, so it goes back to the list. */
async function deleteBooth(b: GposeBooth): Promise<void> {
  await gpose.deleteBooth(b)
  if (!booth.value) {
    toList()
  }
}
</script>

<template>
  <div class="tab-body">
    <!-- -- Form ---------------------------------------------------------------- -->
    <GposeBoothFormTab v-if="screen === 'form'" @saved="back" @cancel="back" />

    <!-- -- Types --------------------------------------------------------------- -->
    <AdminPanel v-else-if="screen === 'types'">
      <SubPageHeader :icon="['fad', 'camera-retro']" title="Gpose Types" @back="back" />
      <GposeTypes />
    </AdminPanel>

    <!-- -- Detail -------------------------------------------------------------- -->
    <AdminPanel v-else-if="screen === 'detail' && booth && counted">
      <SubPageHeader :title="booth.title" @back="toList">
        <template #status><RecordStatus :record="booth" /></template>
      </SubPageHeader>
      <RecordActions
        class="mb-16"
        :record="booth"
        :page="pageOf(booth)"
        @edit="editBooth(booth)"
        @duplicate="copyBooth(booth)"
        @set-closed="gpose.setBoothClosed(booth, $event)"
        @delete="deleteBooth(booth)"
      />

      <div class="record-facts mb-16">
        <img v-if="booth.coverImage" :src="assetUrl(booth.coverImage)" alt="Example gpose" />
        <KitDescriptionList>
          <KitDescriptionItem term="Sign-up type">{{ modeLabel(booth) }}</KitDescriptionItem>
          <KitDescriptionItem :term="booth.mode === 'basic' ? 'Places taken' : 'Booked'">
            {{ placesLabel(counted) }}
          </KitDescriptionItem>
          <KitDescriptionItem v-if="booth.maxWaitlist" term="Waitlist">
            {{ counted.waitlistCount }} of {{ booth.maxWaitlist }}
          </KitDescriptionItem>
          <KitDescriptionItem term="Gposer">{{ booth.gposerName }}</KitDescriptionItem>
          <KitDescriptionItem term="Dates">
            {{ windowLabel(booth.availableFrom, booth.availableTo) }}
          </KitDescriptionItem>
          <KitDescriptionItem v-if="booth.festivalMapName" term="Festival">
            {{ festivalLabel(booth) }}
          </KitDescriptionItem>
        </KitDescriptionList>
      </div>

      <OptionRow
        v-if="booth.status === 'open'"
        class="mb-16"
        :model-value="booth.gposerAway"
        :label="`${booth.gposerName} is away`"
        hint="Tells visitors gposes are on hold until this is off again. Sign-ups go on."
        :disabled="gpose.gposerChanging"
        @update:model-value="gpose.setGposerAway(booth, $event)"
      />

      <GposeSignups :booth="booth" />
    </AdminPanel>

    <!-- -- List ---------------------------------------------------------------- -->
    <RecordList
      v-else
      title="Gpose Booth"
      :icon="['fad', 'camera-retro']"
      noun="booths"
      new-label="New Booth"
      :page="{ name: 'gpose-booths' }"
      :records="gpose.booths"
      :loading="gpose.boothsLoading"
      :image="(b) => b.coverImage"
      :columns="columns"
      @new="openNew"
      @open="openBooth"
    >
      <template #tools>
        <KitButton size="small" @click="open('types', 'list')">
          <template #icon><font-awesome-icon :icon="['fas', 'tag']" /></template>
          Manage Types
        </KitButton>
      </template>
      <template #note="{ row }">
        {{ modeLabel(row) }}
        <StatusText
          v-if="row.gposerAway && row.status === 'open'"
          tone="warning"
          :icon="['fas', 'moon']"
        >
          {{ row.gposerName }} away
        </StatusText>
      </template>
      <template #cell-bookedCount="{ row }">
        {{ placesLabel(row) }}
        <span v-if="row.maxWaitlist" class="record-list__under">
          {{ row.waitlistCount }} of {{ row.maxWaitlist }} waitlisted
        </span>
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
          @edit="editBooth(row)"
          @duplicate="copyBooth(row)"
          @set-closed="gpose.setBoothClosed(row, $event)"
          @delete="deleteBooth(row)"
        >
          <RecordAction
            v-if="row.status === 'open'"
            :label="row.gposerAway ? 'Gposer Back' : 'Gposer Away'"
            :icon="['fas', row.gposerAway ? 'sun' : 'moon']"
            :record="row.title"
            :disabled="gpose.gposerChanging"
            @click="gpose.setGposerAway(row, !row.gposerAway)"
          />
        </RecordActions>
      </template>
    </RecordList>
  </div>
</template>
