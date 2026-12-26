<script setup lang="ts">
/**
 * Public Festival Map list: the maps an admin has published.
 *
 * The server decides what appears here - an in-progress or closed map is never
 * listed - so this view just renders what it is given. Picking one opens its
 * festival dashboard - the map with the festival's stamp rally, garapon and
 * raffles around it - which is directly linkable so staff can post it straight
 * into Discord.
 */
import { onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { KitEmptyState, KitLinkCard, KitLoadingState } from '@jwill89/shared-components-vue'
import PageBar from '@/components/common/ui/PageBar.vue'
import StatusText from '@/components/common/ui/StatusText.vue'
import { useFestivalMapsStore } from '@/stores/festivalMaps'
import { assetUrl } from '@/lib/assets'
import { formatEventTime } from '@/lib/festivalmap'
import { STANDINGS } from '@/lib/records'

const router = useRouter()
const store = useFestivalMapsStore()

onMounted(() => store.loadPublicMaps())

function goHome(): void {
  void router.push({ name: 'home' })
}
</script>

<template>
  <div>
    <PageBar title="Festival Maps" :icon="['fad', 'map-location-dot']" back="Home" @back="goHome" />

    <div class="tab-body content-container">
      <KitLoadingState v-if="store.publicLoading" label="Loading festival maps..." />

      <ul v-else-if="store.publicMaps.length" class="card-grid">
        <li v-for="m in store.publicMaps" :key="m.id">
          <KitLinkCard
            :title="m.title"
            :to="{ name: 'festival-dashboard', params: { id: store.mapPath(m) } }"
          >
            <template v-if="m.mapImage" #media><img :src="assetUrl(m.mapImage)" alt="" /></template>
            <template v-if="m.isActive" #badge>
              <StatusText tone="success" :icon="STANDINGS.open.icon">Happening now</StatusText>
            </template>
            <ul v-if="m.times.length" class="map-times">
              <li v-for="(t, i) in m.times" :key="i">
                <font-awesome-icon :icon="['fad', 'calendar-days']" /> {{ formatEventTime(t) }}
              </li>
            </ul>
            <p class="text-sm text-muted">
              {{ m.stallCount }} {{ m.stallCount === 1 ? 'stall' : 'stalls' }} to explore
            </p>
          </KitLinkCard>
        </li>
      </ul>

      <KitEmptyState
        v-else
        title="No festival maps are published right now."
        message="Check back when the next festival goes live."
        ><template #icon><font-awesome-icon :icon="['fad', 'map-location-dot']" /></template
      ></KitEmptyState>
    </div>
  </div>
</template>
