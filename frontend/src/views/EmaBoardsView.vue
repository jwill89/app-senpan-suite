<script setup lang="ts">
/**
 * Public list of the open plaque boards (/ema-plaques), one per festival. Each opens
 * its own page, where a visitor designs a plaque or asks the artist for one.
 */
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { KitEmptyState, KitLinkCard, KitLoadingState } from '@jwill89/shared-components-vue'
import PageBar from '@/components/common/ui/PageBar.vue'
import type { FestivalEma } from '@/api/client'
import { assetUrl } from '@/lib/assets'
import { useEmaPublicStore } from '@/stores/emaPublic'

const ema = useEmaPublicStore()
const router = useRouter()
const loading = ref(true)

onMounted(async () => {
  await ema.loadBoards()
  loading.value = false
})

/** The day taking plaques now, or the next one, as a line under the title. */
function dayLine(b: FestivalEma): string {
  const today = b.windows.find((w) => w.id === b.currentWindowId)
  if (today) {
    return `Taking plaques for ${today.label}`
  }
  const next = b.windows.find((w) => Date.parse(w.startAt) > Date.now())
  return next ? `Next plaque day: ${next.label}` : 'The plaque days are over'
}
</script>

<template>
  <div>
    <PageBar
      title="Ema Plaques"
      :icon="['fad', 'torii-gate']"
      back="Home"
      @back="router.push({ name: 'home' })"
    />
    <div class="tab-body content-container">
      <KitLoadingState v-if="loading" label="Loading plaque boards..." />
      <ul v-else-if="ema.boards.length" class="card-grid">
        <li v-for="b in ema.boards" :key="b.id">
          <KitLinkCard :title="b.title" :to="{ name: 'ema-board', params: { id: String(b.id) } }">
            <template v-if="b.templateImage" #media>
              <img :src="assetUrl(b.templateImage)" alt="" />
            </template>
            <p class="text-sm">{{ dayLine(b) }}</p>
            <p class="text-sm text-muted">{{ b.festivalName }}</p>
          </KitLinkCard>
        </li>
      </ul>
      <KitEmptyState
        v-else
        title="No plaque boards are open right now."
        message="Check back during the next festival."
        ><template #icon><font-awesome-icon :icon="['fad', 'torii-gate']" /></template
      ></KitEmptyState>
    </div>
  </div>
</template>
