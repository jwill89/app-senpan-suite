<script setup lang="ts">
/**
 * One gil lottery's public page (/gil-lotteries/:id): its pot, followed live from the
 * lottery's stream, how to enter, and where the visitor stands.
 *
 * The visitor is whoever this device entered as (lib/signups). Their entry is read on
 * opening, after they enter, and when the pot moves while part of their entry is
 * still unpaid - the likeliest moment staff recorded their payment. A lottery filed
 * under a published festival links to that festival's dashboard.
 */
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { KitEmptyState, KitLoadingState } from '@jwill89/shared-components-vue'
import PageBar from '@/components/common/ui/PageBar.vue'
import GilLotteryPanel from '@/components/player/GilLotteryPanel.vue'
import { useTopicFeed } from '@/composables/useTopicFeed'
import { api, unwrap, type GilLotteryPayload, type GilLotteryStanding } from '@/api/client'
import { assetUrl } from '@/lib/assets'
import { savedGilLotterySignup } from '@/lib/signups'
import { useGilLotteriesStore } from '@/stores/gilLotteries'

const props = defineProps<{ id: string }>()

const router = useRouter()
const lotto = useGilLotteriesStore()
const turnstileSiteKey = ref('')
const name = ref('')
const world = ref('')
const mine = ref<GilLotteryStanding | null>(null)

const lotteryId = computed(() => Number(props.id))
const lottery = computed(() => lotto.publicLottery)

async function readMine(): Promise<void> {
  mine.value = name.value ? await lotto.lookUp(lotteryId.value, name.value, world.value) : null
}

async function load(): Promise<void> {
  const saved = savedGilLotterySignup(lotteryId.value)
  name.value = saved?.name ?? ''
  world.value = saved?.world ?? ''
  await lotto.loadPublicLottery(lotteryId.value)
  await readMine()
}

onMounted(async () => {
  void load()
  try {
    turnstileSiteKey.value = (await unwrap(api.GET('/config'))).turnstileSiteKey
  } catch {
    turnstileSiteKey.value = ''
  }
})
watch(lotteryId, () => void load())

// Following the pot: only once the lottery is showing, so a page for one nobody may
// see opens no stream.
useTopicFeed(
  () =>
    lottery.value?.id === lotteryId.value
      ? `/api/v1/gil-lotteries/${encodeURIComponent(String(lotteryId.value))}/events`
      : null,
  {
    onLottery: (payload: GilLotteryPayload) => {
      lotto.applyLive(payload)
      if (mine.value && mine.value.paymentState !== 'paid') {
        void readMine()
      }
    },
    onMissed: () => void Promise.all([lotto.loadPublicLottery(lotteryId.value, true), readMine()]),
  },
)

async function onEntered(_r: unknown, n: string, w: string): Promise<void> {
  name.value = n
  world.value = w
  await readMine()
}
</script>

<template>
  <div>
    <PageBar
      :title="lottery?.title ?? 'Gil Lottery'"
      back="Gil Lotteries"
      @back="router.push({ name: 'gil-lotteries' })"
    />
    <div class="tab-body content-container">
      <KitLoadingState v-if="lotto.publicLoading && !lottery" label="Loading the lottery..." />
      <KitEmptyState
        v-else-if="lotto.publicNotFound || !lottery"
        title="That gil lottery isn't open."
        message="It may not have started yet, or it was taken down."
        ><template #icon><font-awesome-icon :icon="['fad', 'sack-dollar']" /></template
      ></KitEmptyState>
      <template v-else>
        <div v-if="lottery.image" class="prize-container">
          <img :src="assetUrl(lottery.image)" class="prize-img" alt="Lottery" />
        </div>
        <p v-if="lottery.festivalPath" class="text-sm mb-16">
          Part of {{ lottery.festivalName }} -
          <RouterLink :to="{ name: 'festival-dashboard', params: { id: lottery.festivalPath } }"
            >open the festival dashboard</RouterLink
          >
          to follow it with the rest of the festival.
        </p>
        <GilLotteryPanel
          :lottery="lottery"
          :entry="mine"
          :visitor-name="name"
          :visitor-world="world"
          :turnstile-site-key="turnstileSiteKey"
          :heading-level="2"
          :thumbnail="false"
          @entered="onEntered"
        />
      </template>
    </div>
  </div>
</template>
