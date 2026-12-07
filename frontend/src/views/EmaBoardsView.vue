<script setup lang="ts">
/**
 * Public list of the open plaque boards (/ema-plaques), one per festival. Each opens
 * its own page, where a visitor designs a plaque or asks the artist for one.
 */
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import LoadingSpinner from '@/components/common/LoadingSpinner.vue'
import EmptyState from '@/components/common/ui/EmptyState.vue'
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

function openBoard(b: FestivalEma): void {
  void router.push({ name: 'ema-board', params: { id: String(b.id) } })
}
</script>

<template>
  <div>
    <div class="topbar">
      <button type="button" class="btn-neutral btn-sm" @click="router.push({ name: 'home' })">
        <font-awesome-icon :icon="['fas', 'arrow-left']" /> Home
      </button>
      <h2><font-awesome-icon :icon="['fad', 'torii-gate']" /> Ema Plaques</h2>
      <span></span>
    </div>
    <div class="tab-body content-container">
      <LoadingSpinner v-if="loading" block label="Loading plaque boards..." />
      <div v-else-if="ema.boards.length" class="card-grid card-grid--center">
        <div
          v-for="b in ema.boards"
          :key="b.id"
          class="media-card"
          role="button"
          tabindex="0"
          @click="openBoard(b)"
          @keydown.enter="openBoard(b)"
          @keydown.space.prevent="openBoard(b)"
        >
          <img
            v-if="b.templateImage"
            :src="assetUrl(b.templateImage)"
            class="media-card-image"
            alt="The plaque"
          />
          <div class="media-card-body">
            <h3>{{ b.title }}</h3>
            <p class="text-sm">{{ dayLine(b) }}</p>
            <p class="text-sm text-muted">{{ b.festivalName }}</p>
          </div>
        </div>
      </div>
      <EmptyState
        v-else
        :icon="['fad', 'torii-gate']"
        text="No plaque boards are open right now."
        hint="Check back during the next festival."
      />
    </div>
  </div>
</template>
