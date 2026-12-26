<script setup lang="ts">
/**
 * Public list of the gil lotteries running now, each with its pot. Each opens its own
 * page, where the pot is followed live and a visitor enters.
 */
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { KitEmptyState, KitLinkCard, KitLoadingState } from '@jwill89/shared-components-vue'
import PageBar from '@/components/common/ui/PageBar.vue'
import { assetUrl } from '@/lib/assets'
import { formatGil, gilLotteryCostLabel, useGilLotteriesStore } from '@/stores/gilLotteries'

const lotto = useGilLotteriesStore()
const router = useRouter()
const loading = ref(true)

onMounted(async () => {
  await lotto.loadPublicLotteries()
  loading.value = false
})
</script>

<template>
  <div>
    <PageBar
      title="Gil Lotteries"
      :icon="['fad', 'sack-dollar']"
      back="Home"
      @back="router.push({ name: 'home' })"
    />
    <div class="tab-body content-container">
      <KitLoadingState v-if="loading" label="Loading lotteries..." />
      <ul v-else-if="lotto.publicLotteries.length" class="card-grid">
        <li v-for="l in lotto.publicLotteries" :key="l.id">
          <KitLinkCard :title="l.title" :to="{ name: 'gil-lottery', params: { id: String(l.id) } }">
            <template v-if="l.image" #media><img :src="assetUrl(l.image)" alt="" /></template>
            <p class="card-price">Pot: {{ formatGil(l.pot) }}</p>
            <p class="text-sm">{{ gilLotteryCostLabel(l) }}</p>
            <p v-if="l.festivalName" class="text-sm text-muted">{{ l.festivalName }}</p>
          </KitLinkCard>
        </li>
      </ul>
      <KitEmptyState
        v-else
        title="No gil lotteries are running right now."
        message="Check back during the next festival."
        ><template #icon><font-awesome-icon :icon="['fad', 'sack-dollar']" /></template
      ></KitEmptyState>
    </div>
  </div>
</template>
