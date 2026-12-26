<script setup lang="ts">
/**
 * Public Stamp Rally list: the rallies currently open to self-service sign-up.
 *
 * Only rallies an admin has opted in (and that are open + inside their availability
 * window) appear here - the server decides that, this view just renders what it is
 * given. Picking one opens its sign-up page, which is directly linkable so staff can
 * post a rally's sign-up URL straight into Discord.
 */
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { KitEmptyState, KitLinkCard, KitLoadingState } from '@jwill89/shared-components-vue'
import PageBar from '@/components/common/ui/PageBar.vue'
import StatusText from '@/components/common/ui/StatusText.vue'
import { useStampRalliesStore } from '@/stores/stampRallies'
import { assetUrl } from '@/lib/assets'
import { savedSignups } from '@/lib/signups'

const router = useRouter()
const store = useStampRalliesStore()

/**
 * Rally ids this browser has already signed up for. Read once on mount rather than
 * per render: it is a synchronous localStorage hit, and the set cannot change while
 * this list is on screen.
 */
const signedUpIds = ref(new Set<number>())

onMounted(() => {
  signedUpIds.value = new Set(
    savedSignups().flatMap((entry) => (entry.kind === 'rally' ? [entry.rallyId] : [])),
  )
  void store.loadSignupRallies()
})

function goHome(): void {
  void router.push({ name: 'home' })
}
</script>

<template>
  <div>
    <PageBar title="Stamp Rallies" :icon="['fad', 'stamp']" back="Home" @back="goHome" />

    <div class="tab-body content-container">
      <KitLoadingState v-if="store.signupLoading" label="Loading stamp rallies..." />

      <template v-else-if="store.signupRallies.length">
        <ul class="card-grid">
          <li v-for="r in store.signupRallies" :key="r.id">
            <KitLinkCard
              :title="r.title"
              :to="{ name: 'stamp-rally-signup', params: { id: String(r.id) } }"
            >
              <template v-if="r.cardImage" #media
                ><img :src="assetUrl(r.cardImage)" alt=""
              /></template>
              <!-- Signing up again would only 409 on the duplicate name, so say so here
                   rather than letting someone walk into the error. -->
              <template v-if="signedUpIds.has(r.id)" #badge>
                <StatusText tone="success" :icon="['fas', 'circle-check']">Signed up</StatusText>
              </template>
              <p v-if="r.garaponTitle" class="text-sm text-muted">
                <font-awesome-icon :icon="['fad', 'circle-dot']" /> Includes a
                {{ r.garaponTitle }} garapon draw
              </p>
            </KitLinkCard>
          </li>
        </ul>
      </template>

      <KitEmptyState
        v-else
        title="No stamp rallies are open for sign-up."
        message="Check back soon - rallies appear here when sign-ups go live."
        ><template #icon><font-awesome-icon :icon="['fad', 'stamp']" /></template
      ></KitEmptyState>

      <!-- Always offered, even with nothing open: someone hunting for a lost link
           is far more likely to arrive here than to have kept the lookup URL. -->
      <p class="stamp-signup-lookup-line">
        Already signed up and lost your link?
        <RouterLink :to="{ name: 'stamp-lookup' }">Find my links</RouterLink>
      </p>
    </div>
  </div>
</template>
