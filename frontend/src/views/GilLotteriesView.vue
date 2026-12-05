<script setup lang="ts">
/**
 * Public list of the gil lotteries running now, each with its pot. Each opens its own
 * page, where the pot is followed live and a visitor enters.
 */
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import LoadingSpinner from '@/components/common/LoadingSpinner.vue'
import EmptyState from '@/components/common/ui/EmptyState.vue'
import { assetUrl } from '@/lib/assets'
import { formatGil, gilLotteryCostLabel, useGilLotteriesStore } from '@/stores/gilLotteries'
import type { PublicGilLottery } from '@/api/client'

const lotto = useGilLotteriesStore()
const router = useRouter()
const loading = ref(true)

onMounted(async () => {
  await lotto.loadPublicLotteries()
  loading.value = false
})

function openLottery(l: PublicGilLottery): void {
  void router.push({ name: 'gil-lottery', params: { id: String(l.id) } })
}
</script>

<template>
  <div>
    <div class="topbar">
      <button type="button" class="btn-neutral btn-sm" @click="router.push({ name: 'home' })">
        <font-awesome-icon :icon="['fas', 'arrow-left']" /> Home
      </button>
      <h2><font-awesome-icon :icon="['fad', 'sack-dollar']" /> Gil Lotteries</h2>
      <span></span>
    </div>
    <div class="tab-body content-container">
      <LoadingSpinner v-if="loading" block label="Loading lotteries..." />
      <div v-else-if="lotto.publicLotteries.length" class="card-grid card-grid--center">
        <div
          v-for="l in lotto.publicLotteries"
          :key="l.id"
          class="media-card"
          role="button"
          tabindex="0"
          @click="openLottery(l)"
          @keydown.enter="openLottery(l)"
          @keydown.space.prevent="openLottery(l)"
        >
          <img v-if="l.image" :src="assetUrl(l.image)" class="media-card-image" alt="Lottery" />
          <div class="media-card-body">
            <h3>{{ l.title }}</h3>
            <p class="raffle-cost">Pot: {{ formatGil(l.pot) }}</p>
            <p class="text-sm">{{ gilLotteryCostLabel(l) }}</p>
            <p v-if="l.festivalName" class="text-sm text-muted">{{ l.festivalName }}</p>
          </div>
        </div>
      </div>
      <EmptyState
        v-else
        :icon="['fad', 'sack-dollar']"
        text="No gil lotteries are running right now."
        hint="Check back during the next festival."
      />
    </div>
  </div>
</template>
