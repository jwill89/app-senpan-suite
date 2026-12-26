<script setup lang="ts">
/**
 * Public "find my links" lookup: a participant who lost their card link enters the
 * name they signed up with and gets it back.
 *
 * The match is the whole name, case-insensitively - the server does no prefix or
 * substring search, so this cannot be used to fish for other people's links. A miss
 * and an unknown name are indistinguishable by design, so the empty state says the
 * name matched nothing rather than claiming the person doesn't exist.
 */
import { onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { KitAlert, KitButton, KitFormField, KitTextField } from '@jwill89/shared-components-vue'
import PageBar from '@/components/common/ui/PageBar.vue'
import { useStampRalliesStore } from '@/stores/stampRallies'
import WorldPicker from '@/components/common/ui/WorldPicker.vue'
import StatusText from '@/components/common/ui/StatusText.vue'
import { participantLabel } from '@/lib/participant'

const router = useRouter()
const store = useStampRalliesStore()

const name = ref('')
const world = ref('')

// Results are a transient answer to a question just asked; leaving the page must
// not leave someone else's links on screen when it is re-entered.
onUnmounted(() => store.resetLookup())

function submit(): void {
  void store.lookupLinks(name.value, world.value)
}

function back(): void {
  void router.push({ name: 'stamp-rallies' })
}
</script>

<template>
  <div>
    <PageBar title="Find My Links" :icon="['fad', 'magnifying-glass']" back="Back" @back="back" />

    <div class="tab-body stamp-lookup-body">
      <p class="text-muted mb-16">
        Enter the character name and world you signed up with and we'll hand your stamp card back.
        It has to be the <strong>exact</strong> name you used - spelling and spacing included -
        though capitalization doesn't matter.
      </p>

      <form class="form-stack mb-20" @submit.prevent="submit">
        <div class="form-line form-line--two">
          <KitFormField v-slot="field" label="Character Name">
            <KitTextField
              v-bind="field"
              v-model="name"
              placeholder="Firstname Lastname"
              maxlength="60"
              autocomplete="off"
              :disabled="store.lookupLoading"
            />
          </KitFormField>
          <!-- Picked, not typed: the lookup matches the world exactly, so a typo
               here would report that a real sign-up does not exist. -->
          <WorldPicker v-model="world" :disabled="store.lookupLoading" />
        </div>
        <KitButton
          variant="success"
          :loading="store.lookupLoading"
          type="submit"
          :disabled="store.lookupLoading || !name.trim() || !world"
        >
          <template #icon><font-awesome-icon :icon="['fas', 'magnifying-glass']" /></template>
          Search
        </KitButton>
      </form>

      <!-- Results (null = nothing searched yet, so nothing is claimed either way) -->
      <template v-if="store.lookupResults">
        <div v-if="store.lookupResults.length" class="stamp-lookup-results">
          <div v-for="entry in store.lookupResults" :key="entry.rallyId" class="card card--padded">
            <h2 class="mb-8">
              {{ entry.rallyTitle }}
              <StatusText v-if="entry.completed" tone="success" :icon="['fas', 'circle-check']">
                Complete
              </StatusText>
            </h2>
            <!-- Which record this is. A card staff typed by hand, for one, may be
                 spelled differently from what was just searched for. -->
            <p class="text-muted text-sm mb-8">
              Held by
              <strong>{{ participantLabel(entry.participantName, entry.world) }}</strong>
            </p>

            <div class="stamp-signup-link">
              <span class="field-label">Stamp card</span>
              <a :href="store.stampCardUrl(entry.cardToken)" class="stamp-signup-link-url">
                {{ store.stampCardUrl(entry.cardToken) }}
              </a>
              <KitButton size="small" @click="store.copyLink(store.stampCardUrl(entry.cardToken))">
                <template #icon><font-awesome-icon :icon="['fas', 'copy']" /></template> Copy
              </KitButton>
            </div>

            <!--
              Deliberately states the draws rather than linking them. A draw cannot
              be undone and the link is the whole capability, so a lookup keyed on a
              character name - which anyone can read off an entrant list - must not
              hand it out. Saying the draws are still there is what a participant on
              a borrowed device actually needs to know.
            -->
            <p v-if="entry.garaponTitle" class="stamp-lookup-draws">
              <font-awesome-icon :icon="['fas', 'ticket']" />
              <span>
                <strong>{{ entry.garaponTitle }}</strong> &mdash;
                {{ entry.garaponDrawsLeft || 0 }}
                {{ entry.garaponDrawsLeft === 1 ? 'draw' : 'draws' }} left.
              </span>
              <span class="text-muted">
                Your drawing link was saved on the device you signed up with. Ask a staff member if
                you need it again.
              </span>
            </p>
          </div>
        </div>

        <KitAlert v-else tone="warning" live>
          No open stamp rally has a sign-up under that name. Check the spelling and spacing against
          what you entered, or ask a staff member if you're stuck.
        </KitAlert>
      </template>
    </div>
  </div>
</template>
