<script setup lang="ts">
/**
 * Admin Festival -> Festival Maps, in the layout every system whose items open and close
 * keeps (docs/admin-ui.md). A map has one state more than the rest: only a published one is
 * public, so Publish is an action of its own on each row and page.
 *
 *   - list: the current maps, in progress and published, and the closed ones.
 *   - detail: one map: where to share it, the plan as visitors see it, and its stalls.
 *   - form: the create/edit/copy form (FestivalMapFormTab).
 */
import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import type { RouteLocationRaw } from 'vue-router'
import {
  KitButton,
  KitCopyButton,
  KitDataTable,
  KitDescriptionItem,
  KitDescriptionList,
  KitFormField,
  KitLoadingState,
  KitTextField,
  type KitColumn,
} from '@jwill89/shared-components-vue'
import MarkdownText from '@/components/common/MarkdownText.vue'
import AdminPanel from '@/components/common/ui/AdminPanel.vue'
import FestivalMapCanvas from '@/components/common/ui/FestivalMapCanvas.vue'
import MomentText from '@/components/common/ui/MomentText.vue'
import RecordAction from '@/components/common/ui/RecordAction.vue'
import RecordActions from '@/components/common/ui/RecordActions.vue'
import RecordList from '@/components/common/ui/RecordList.vue'
import RecordStatus from '@/components/common/ui/RecordStatus.vue'
import SubPageHeader from '@/components/common/ui/SubPageHeader.vue'
import FestivalMapFormTab from './FestivalMapFormTab.vue'
import { useRecordScreens } from '@/composables/useRecordScreens'
import { useFestivalMapsStore } from '@/stores/festivalMaps'
import { parseServerTimestamp } from '@/lib/datetime'
import {
  MAP_EMBED_HEIGHT,
  festivalDays,
  formatEventTime,
  mapEmbedPath,
  mapEmbedSnippet,
  occupantListLabel,
  stallCaption,
  toPublicStalls,
} from '@/lib/festivalmap'
import type { FestivalMap } from '@/api/client'

const store = useFestivalMapsStore()

const { selectedMap: map } = storeToRefs(store)
const { screen, here, open, toDetail, toList, back } = useRecordScreens<'form'>(map)

// -- The list -----------------------------------------------------------------
const columns: KitColumn<FestivalMap>[] = [
  {
    key: 'stallCount',
    label: 'Stalls',
    sortable: true,
    align: 'end',
    text: (m) => String(m.stallCount),
    sortValue: (m) => m.stallCount,
  },
]
const WHEN: KitColumn<FestivalMap> = {
  key: 'when',
  label: 'Dates',
  sortable: true,
  text: (m) => festivalDays(m.times).join(' - ') || 'None yet',
  sortValue: (m) => parseServerTimestamp(m.times[0]?.start) || null,
}

function pageOf(m: FestivalMap): RouteLocationRaw {
  return { name: 'festival-dashboard', params: { id: store.mapPath(m) } }
}

// -- A map's page -------------------------------------------------------------
/** The interactive map's own page, for Discord, and the same map alone, for another site. */
const links = computed(() => {
  const path = map.value ? store.mapPath(map.value) : ''
  const embed = window.location.origin + mapEmbedPath(path)
  return {
    page: `${window.location.origin}/festival-maps/${path}`,
    embed,
    snippet: mapEmbedSnippet(embed, map.value?.title ?? ''),
  }
})

const mapStalls = computed(() => map.value?.stalls ?? [])

/** Everyone standing on the map, a stall that changes hands once for each. */
type Occupant = FestivalMap['stalls'][number]['occupants'][number]
const occupants = computed(() => mapStalls.value.flatMap((stall) => stall.occupants))
const occupantColumns: KitColumn<Occupant>[] = [
  {
    key: 'title',
    label: 'Stall',
    rowHeader: true,
    sortable: true,
    text: (o) => occupantListLabel(o),
  },
  { key: 'stallType', label: 'Offers', sortable: true, text: (o) => stallCaption(o) || '-' },
  {
    key: 'times',
    label: 'Here',
    text: (o) => o.times.map(formatEventTime).join(', ') || 'All festival',
  },
]

// -- Navigation ---------------------------------------------------------------
function openNew(): void {
  store.newMapForm()
  open('form')
}
function openMap(m: FestivalMap): void {
  store.viewMap(m)
  toDetail()
}
async function editMap(m: FestivalMap): Promise<void> {
  const from = here()
  if (await store.openMapForm(m)) {
    open('form', from)
  }
}
async function copyMap(m: FestivalMap): Promise<void> {
  if (await store.openMapForm(m, true)) {
    open('form', 'list')
  }
}
/** Deletes a map; its own page has nothing left to show, so it goes back to the list. */
async function deleteMap(m: FestivalMap): Promise<void> {
  await store.deleteMap(m)
  if (!map.value) {
    toList()
  }
}
function togglePublished(m: FestivalMap): void {
  void store.setStatus(m, m.status === 'published' ? 'in_progress' : 'published')
}
</script>

<template>
  <div class="tab-body">
    <!-- -- Form ---------------------------------------------------------------- -->
    <FestivalMapFormTab v-if="screen === 'form'" @saved="back" @cancel="back" />

    <!-- -- Detail -------------------------------------------------------------- -->
    <AdminPanel v-else-if="screen === 'detail' && map">
      <SubPageHeader :title="map.title" @back="toList">
        <template #status><RecordStatus :record="map" /></template>
      </SubPageHeader>
      <RecordActions
        class="mb-16"
        :record="map"
        :page="pageOf(map)"
        @edit="editMap(map)"
        @duplicate="copyMap(map)"
        @set-closed="store.setMapClosed(map, $event)"
        @delete="deleteMap(map)"
      >
        <RecordAction
          v-if="map.status !== 'closed'"
          :label="map.status === 'published' ? 'Unpublish' : 'Publish'"
          :icon="['fas', map.status === 'published' ? 'eye-slash' : 'eye']"
          :disabled="store.changing"
          @click="togglePublished(map)"
        />
      </RecordActions>

      <MarkdownText v-if="map.description" :source="map.description" class="mb-16" />
      <KitDescriptionList class="mb-16">
        <KitDescriptionItem term="Dates">
          <template v-if="!map.times.length">None yet</template>
          <div v-for="(time, i) in map.times" :key="i">{{ formatEventTime(time) }}</div>
        </KitDescriptionItem>
      </KitDescriptionList>

      <div class="record-sections">
        <!-- Both are the public map, so only a published one has them. -->
        <section v-if="map.status === 'published'">
          <h2 class="section-heading">
            <font-awesome-icon :icon="['fad', 'link']" /> Share the Map
          </h2>
          <div class="form-stack">
            <KitFormField
              v-slot="field"
              label="Map Link"
              hint="The interactive map on its own page. Copy Link above is the festival's dashboard."
            >
              <div class="copy-line">
                <KitTextField v-bind="field" :model-value="links.page" readonly />
                <KitCopyButton :text="links.page" copied-label="Copied">
                  <template #icon><font-awesome-icon :icon="['fas', 'copy']" /></template>
                  Copy
                </KitCopyButton>
              </div>
            </KitFormField>
            <KitFormField
              v-slot="field"
              label="Embed Code"
              :hint="`Puts the map on a Carrd, or any page that takes HTML, and keeps it up to date there. It is ${MAP_EMBED_HEIGHT}px tall: change that number for more or less room. The site has to be listed in Settings, under the sites that may show a festival map in a frame.`"
            >
              <div class="copy-line">
                <KitTextField v-bind="field" :model-value="links.snippet" readonly />
                <KitCopyButton :text="links.snippet" copied-label="Copied">
                  <template #icon><font-awesome-icon :icon="['fas', 'copy']" /></template>
                  Copy
                </KitCopyButton>
                <KitButton :href="links.embed" target="_blank" rel="noopener">
                  <template #icon>
                    <font-awesome-icon :icon="['fas', 'arrow-up-right-from-square']" />
                  </template>
                  Preview
                </KitButton>
              </div>
            </KitFormField>
          </div>
        </section>

        <!-- The plan drawn by the public map's own component, so the two can't differ. -->
        <section>
          <h2 class="section-heading">
            <font-awesome-icon :icon="['fad', 'map-location-dot']" /> The Plan
          </h2>
          <KitLoadingState v-if="store.detailLoading" label="Loading map..." />
          <FestivalMapCanvas
            v-else
            :map-image="map.mapImage"
            :stalls="toPublicStalls(mapStalls)"
            :festival-days="map.times"
          />
        </section>

        <section>
          <h2 class="section-heading">
            <font-awesome-icon :icon="['fad', 'shop']" /> Stalls ({{ map.stallCount }})
          </h2>
          <KitDataTable
            :rows="occupants"
            :columns="occupantColumns"
            row-key="id"
            label="Stalls"
            stack-below="40rem"
            :searchable="occupants.length > 10"
            :page-size="25"
            :loading="store.detailLoading"
            empty-title="No stalls yet"
            empty-message="Edit the map to place them on the plan."
            no-match-title="No stalls match"
          />
        </section>
      </div>
    </AdminPanel>

    <!-- -- List ---------------------------------------------------------------- -->
    <RecordList
      v-else
      title="Festival Maps"
      :icon="['fad', 'map-location-dot']"
      noun="maps"
      new-label="New Map"
      :page="{ name: 'festival-maps' }"
      :records="store.maps"
      :loading="store.mapsLoading"
      :image="(m) => m.mapImage"
      :columns="columns"
      :when="WHEN"
      @new="openNew"
      @open="openMap"
    >
      <template #cell-when="{ row }">
        <MomentText :text="festivalDays(row.times).join(' - ') || 'None yet'" />
      </template>
      <template #actions="{ row }">
        <RecordActions
          row
          :record="row"
          :page="pageOf(row)"
          @edit="editMap(row)"
          @duplicate="copyMap(row)"
          @set-closed="store.setMapClosed(row, $event)"
          @delete="deleteMap(row)"
        >
          <RecordAction
            v-if="row.status !== 'closed'"
            :label="row.status === 'published' ? 'Unpublish' : 'Publish'"
            :icon="['fas', row.status === 'published' ? 'eye-slash' : 'eye']"
            :record="row.title"
            :disabled="store.changing"
            @click="togglePublished(row)"
          />
        </RecordActions>
      </template>
    </RecordList>
  </div>
</template>
