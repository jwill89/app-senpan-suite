<script setup lang="ts">
/**
 * Public Festival Map page: one published map's floor plan, with the festival's
 * own description and dates around it.
 *
 * The map itself is FestivalMapWidget, which is self-contained on purpose - the
 * same widget is what an <iframe> on someone else's site renders (see
 * views/FestivalMapEmbedView). This page is only the chrome around it: the back
 * link, the title, the description, and the days the festival runs - and the way
 * to the festival's dashboard, where a visitor takes part as well as looks.
 */
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { KitEmptyState, KitLinkCard, KitLoadingState } from '@jwill89/shared-components-vue'
import PageBar from '@/components/common/ui/PageBar.vue'
import MarkdownText from '@/components/common/MarkdownText.vue'
import FestivalMapWidget from '@/components/common/ui/FestivalMapWidget.vue'
import { useFestivalMapsStore } from '@/stores/festivalMaps'
import { formatEventTime } from '@/lib/festivalmap'

// The route param is the map's shortcode OR its numeric id - the server resolves
// either, so it is passed through as typed rather than parsed here.
const props = defineProps<{ id: string }>()

const router = useRouter()
const store = useFestivalMapsStore()

/** false once a load has come back empty - an unpublished or deleted map. */
const found = ref(true)

async function load(): Promise<void> {
  found.value = await store.loadPublicMap(props.id)
}

onMounted(load)
// The map id is a route param, so an in-app link from one map to another reuses
// this component - reload rather than leaving the previous festival on screen.
watch(() => props.id, load)

/** The festival's own datetime rows. */
const days = computed(() => store.publicMap?.times ?? [])

function goBack(): void {
  void router.push({ name: 'festival-maps' })
}
</script>

<template>
  <div>
    <PageBar
      :title="store.publicMap?.title ?? 'Festival Map'"
      back="Festival Maps"
      @back="goBack"
    />

    <div class="tab-body content-container">
      <KitLoadingState v-if="store.publicLoading" label="Loading the festival map..." />

      <KitEmptyState
        v-else-if="!found || !store.publicMap"
        title="That festival map isn't available."
        message="It may not be published yet, or the festival is over."
        ><template #icon><font-awesome-icon :icon="['fad', 'map-location-dot']" /></template
      ></KitEmptyState>

      <template v-else>
        <MarkdownText v-if="store.publicMap.description" :source="store.publicMap.description" />

        <ul v-if="days.length" class="map-times mb-16">
          <li v-for="(t, i) in days" :key="i">
            <font-awesome-icon :icon="['fad', 'calendar-days']" /> {{ formatEventTime(t) }}
          </li>
        </ul>

        <KitLinkCard
          :to="{ name: 'festival-dashboard', params: { id } }"
          title="Open the festival dashboard"
          class="link-row mb-16"
          ><template #icon><font-awesome-icon :icon="['fad', 'ticket']" /></template
        ></KitLinkCard>

        <FestivalMapWidget :map="store.publicMap" />
      </template>
    </div>
  </div>
</template>
