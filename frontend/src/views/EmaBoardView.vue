<script setup lang="ts">
/**
 * One plaque board's public page (/ema-plaques/:id): the ways to hang a plaque, the
 * visitor's own plaques, and who is visiting.
 *
 * The visitor is whoever this device is visiting the board's festival as (lib/signups),
 * the same record the festival dashboard keeps. The festival's live stream tells the
 * page when staff review one of their plaques, or the artist goes away or comes back.
 */
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { KitEmptyState, KitLoadingState } from '@jwill89/shared-components-vue'
import PageBar from '@/components/common/ui/PageBar.vue'
import FestivalEmaSection from '@/components/player/FestivalEmaSection.vue'
import FestivalVisitorBand from '@/components/player/FestivalVisitorBand.vue'
import { useTopicFeed } from '@/composables/useTopicFeed'
import { api, unwrap } from '@/api/client'
import { useEmaPublicStore } from '@/stores/emaPublic'

const props = defineProps<{ id: string }>()

const router = useRouter()
const ema = useEmaPublicStore()
const turnstileSiteKey = ref('')

const boardId = computed(() => Number(props.id))
/** The board, once the one this page names has loaded. */
const board = computed(() => (ema.board?.id === boardId.value ? ema.board : null))

onMounted(async () => {
  void ema.open(boardId.value)
  try {
    turnstileSiteKey.value = (await unwrap(api.GET('/config'))).turnstileSiteKey
  } catch {
    turnstileSiteKey.value = ''
  }
})
watch(boardId, (id) => void ema.open(id))

// The festival's stream: only once the board is showing, so a page for one nobody may
// see opens no stream.
useTopicFeed(
  () =>
    board.value
      ? `/api/v1/festivals/${encodeURIComponent(String(board.value.festivalMapId))}/events`
      : null,
  {
    onEmaPlaque: (payload) => ema.applyPlaque(payload),
    onEmaArtist: (payload) => ema.applyArtist(payload),
    onMissed: () => void ema.refresh(),
  },
)
</script>

<template>
  <div>
    <PageBar
      :title="board?.title ?? 'Ema Plaques'"
      back="Ema Plaques"
      @back="router.push({ name: 'ema-plaques' })"
    />
    <div class="tab-body content-container festival-dash">
      <KitLoadingState v-if="ema.loading && !board" label="Loading the plaque board..." />
      <KitEmptyState
        v-else-if="ema.notFound || !board"
        title="That plaque board isn't open."
        message="It may not have started yet, or it was taken down."
        ><template #icon><font-awesome-icon :icon="['fad', 'torii-gate']" /></template
      ></KitEmptyState>
      <template v-else>
        <header class="festival-dash-header">
          <p class="text-sm m-0">
            Part of {{ board.festivalName }} -
            <RouterLink
              :to="{
                name: 'festival-dashboard',
                params: { id: board.festivalPath },
                hash: '#festival-ema',
              }"
              >open the festival dashboard</RouterLink
            >
            to follow your plaques with the rest of the festival.
          </p>
          <FestivalVisitorBand
            :name="ema.visitorName"
            :world="ema.visitorWorld"
            :save="ema.setVisitor"
          >
            Your plaque is sent under your character name, which also finds the plaques you've sent.
            It's kept on this device only.
          </FestivalVisitorBand>
        </header>
        <FestivalEmaSection
          :ema="board"
          :turnstile-site-key="turnstileSiteKey"
          :visitor-name="ema.visitorName"
          :visitor-world="ema.visitorWorld"
          :heading-level="2"
          @sent="ema.refresh()"
          @stale="ema.refresh()"
        />
      </template>
    </div>
  </div>
</template>
