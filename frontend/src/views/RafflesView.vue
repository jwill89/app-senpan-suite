<script setup lang="ts">
/**
 * Public raffles list. Loads the open raffles on mount (so a direct link /
 * refresh to /raffles works) and navigates to `/raffles/:id` on selection.
 */
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { KitEmptyState, KitLinkCard, KitLoadingState } from '@jwill89/shared-components-vue'
import PageBar from '@/components/common/ui/PageBar.vue'
import { useRafflesStore, raffleAcceptsSignups, raffleCostLabel } from '@/stores/raffles'
import { assetUrl } from '@/lib/assets'

const raffles = useRafflesStore()
const router = useRouter()

// Local loading flag: the public list preloads via the silent `loadHomeRaffles`
// (which doesn't toggle the store's admin-facing `rafflesLoading`).
const loading = ref(false)

onMounted(async () => {
  // Always load, and read `homeRaffles` rather than the shared `raffles` array.
  // That array is the ADMIN list - unfiltered, including closed and out-of-window
  // raffles - so reading it would show staff-only rows on this public page
  // whenever the admin surface had already populated it.
  loading.value = true
  try {
    await raffles.loadHomeRaffles()
  } finally {
    loading.value = false
  }
})

function goHome(): void {
  void router.push({ name: 'home' })
}
</script>

<template>
  <div>
    <PageBar title="Raffles" :icon="['fad', 'ticket']" back="Home" @back="goHome" />
    <div class="tab-body content-container">
      <KitLoadingState v-if="loading" label="Loading raffles..." />
      <ul v-else-if="raffles.homeRaffles.length" class="card-grid">
        <li v-for="r in raffles.homeRaffles" :key="r.id">
          <KitLinkCard :title="r.title" :to="{ name: 'raffle-detail', params: { id: r.id } }">
            <template v-if="r.prizeImage" #media
              ><img :src="assetUrl(r.prizeImage)" alt=""
            /></template>
            <p v-if="raffleCostLabel(r)" class="card-price">{{ raffleCostLabel(r) }}</p>
            <p v-if="r.maxEntries > 1" class="text-sm text-muted">
              Up to {{ r.maxEntries }} entries
            </p>
            <p v-if="!raffleAcceptsSignups(r)" class="text-sm text-muted">
              Sign up outside the site - see details
            </p>
          </KitLinkCard>
        </li>
      </ul>
      <KitEmptyState
        v-else
        title="No raffles are currently open."
        message="Check back soon - new raffles appear here when they go live."
        ><template #icon><font-awesome-icon :icon="['fad', 'ticket']" /></template
      ></KitEmptyState>
    </div>
  </div>
</template>
