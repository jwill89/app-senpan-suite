<script setup lang="ts">
/**
 * Public list of the open gpose booths, each card showing the booth's first example
 * gpose when it has one. Each opens its own sign-up page.
 */
import { onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { KitEmptyState, KitLinkCard, KitLoadingState } from '@jwill89/shared-components-vue'
import PageBar from '@/components/common/ui/PageBar.vue'
import { assetUrl } from '@/lib/assets'
import { gposePriceLabel, useGposeStore } from '@/stores/gpose'
import type { PublicGposeBooth } from '@/api/client'

const gpose = useGposeStore()
const router = useRouter()

onMounted(() => gpose.loadPublicBooths())

/** The cheapest price a booth asks, for its card. */
function fromPrice(b: PublicGposeBooth): string {
  const prices = b.types.map((t) => t.price).filter((p) => p > 0)
  return prices.length ? `From ${gposePriceLabel(Math.min(...prices))}` : ''
}
</script>

<template>
  <div>
    <PageBar
      title="Gpose Booths"
      :icon="['fad', 'camera-retro']"
      back="Home"
      @back="router.push({ name: 'home' })"
    />
    <div class="tab-body content-container">
      <KitLoadingState v-if="gpose.publicLoading" label="Loading booths..." />
      <ul v-else-if="gpose.publicBooths.length" class="card-grid">
        <li v-for="b in gpose.publicBooths" :key="b.id">
          <KitLinkCard :title="b.title" :to="{ name: 'gpose-booth', params: { id: String(b.id) } }">
            <template v-if="b.examples[0]" #media>
              <img :src="assetUrl(b.examples[0])" alt="" />
            </template>
            <p v-if="fromPrice(b)" class="card-price">{{ fromPrice(b) }}</p>
            <p class="text-sm">{{ b.types.map((t) => t.name).join(', ') }}</p>
            <p v-if="b.festivalName" class="text-sm text-muted">{{ b.festivalName }}</p>
          </KitLinkCard>
        </li>
      </ul>
      <KitEmptyState
        v-else
        title="No gpose booths are open right now."
        message="Check back during the next festival."
        ><template #icon><font-awesome-icon :icon="['fad', 'camera-retro']" /></template
      ></KitEmptyState>
    </div>
  </div>
</template>
