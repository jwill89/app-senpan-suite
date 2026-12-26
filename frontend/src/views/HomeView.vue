<script setup lang="ts">
/**
 * Home view - landing page with the app logo/title, the Join card, and an
 * optional Raffles card. Navigates via the router (`/play/:cardId`,
 * `/raffles`, `/admin/login`).
 */
import { computed, onMounted, useTemplateRef, type ComponentPublicInstance } from 'vue'
import { useRouter, type RouteLocationRaw } from 'vue-router'
import { KitAlert, KitButton, KitLinkCard, KitTextField } from '@jwill89/shared-components-vue'
import MarkdownText from '@/components/common/MarkdownText.vue'
import { useMarkdown } from '@/lib/markdown'
import { useAppStore } from '@/stores/app'
import { useGameStore } from '@/stores/game'
import { usePlayerStore } from '@/stores/player'
import { useRafflesStore } from '@/stores/raffles'
import { useStampRalliesStore } from '@/stores/stampRallies'
import { useFestivalMapsStore } from '@/stores/festivalMaps'
import { useGposeStore } from '@/stores/gpose'
import { useGilLotteriesStore } from '@/stores/gilLotteries'
import { useEmaPublicStore } from '@/stores/emaPublic'

const router = useRouter()
const app = useAppStore()
const player = usePlayerStore()
const raffles = useRafflesStore()
const stampRallies = useStampRalliesStore()
const festivalMaps = useFestivalMapsStore()
const gpose = useGposeStore()
const lotteries = useGilLotteriesStore()
const emaBoards = useEmaPublicStore()
const game = useGameStore()
const { ready: markdownReady } = useMarkdown()

async function join(): Promise<void> {
  const details = await player.joinGame()
  if (details !== null && player.playerCard) {
    game.gameDetails = details
    void router.push({ name: 'player', params: { cardId: player.playerCard.id } })
  }
}

function goAdminLogin(): void {
  void router.push({ name: 'admin-login' })
}

/**
 * Whether to offer the Bingo entry points. Waits for the settings to actually
 * arrive rather than trusting the defaults: rendering first and hiding a moment
 * later would flash the very thing Hide Bingo exists to remove, and leave it
 * clickable while it showed.
 */
const showBingo = computed(() => app.settingsLoaded && !app.hideBingo)

/**
 * Whether to offer the Custom Card request. It rides along with Join Bingo - a
 * card request is a bingo card, so Hide Bingo takes it too - but has its own
 * switch on top, for the common case of games still running while staff have
 * stopped taking requests.
 */
const showCustomCard = computed(() => showBingo.value && !app.hideCustomCards)

interface Place {
  title: string
  text: string
  icon: string
  /** What following it does, at the row's end. */
  action: string
  to: RouteLocationRaw
}

/**
 * What is on besides the game, in the order a visitor would want it: the card request, which
 * belongs to the game above it, then the festival, whose dashboard holds everything filed
 * under it, then each kind of thing that is open now.
 */
const places = computed<Place[]>(() => {
  const [festival, ...festivals] = festivalMaps.publicMaps
  const list: (Place | false | undefined)[] = [
    showCustomCard.value && {
      title: 'Custom Card',
      text: 'Design your own bingo card and request it from Senpan staff.',
      icon: 'id-card',
      action: 'Request a Card',
      to: { name: 'card-requests' },
    },
    festival && {
      title: 'Festival Map',
      text: 'Explore the festival grounds and find out what every stall is offering.',
      icon: 'map-location-dot',
      action: 'View Festival Maps',
      // With only one published, the list would be a single choice, so this goes straight to
      // that festival's dashboard, as picking it from the list does.
      to: festivals.length
        ? { name: 'festival-maps' }
        : { name: 'festival-dashboard', params: { id: festivalMaps.mapPath(festival) } },
    },
    raffles.homeRaffles.length > 0 && {
      title: 'Raffles',
      text: 'View currently open raffles and enter for a chance to win!',
      icon: 'ticket',
      action: 'View Raffles',
      to: { name: 'raffles' },
    },
    stampRallies.signupRallies.length > 0 && {
      title: 'Stamp Rallies',
      text: 'Sign up for a stamp card and collect stamps from every stall!',
      icon: 'stamp',
      action: 'View Stamp Rallies',
      to: { name: 'stamp-rallies' },
    },
    gpose.publicBooths.length > 0 && {
      title: 'Gpose Booth',
      text: 'Sign up for a gpose and get your picture taken!',
      icon: 'camera-retro',
      action: 'View Gpose Booths',
      to: { name: 'gpose-booths' },
    },
    lotteries.publicLotteries.length > 0 && {
      title: 'Gil Lottery',
      text: 'Add to the pot for your chance to win it!',
      icon: 'sack-dollar',
      action: 'View Gil Lotteries',
      to: { name: 'gil-lotteries' },
    },
    emaBoards.boards.length > 0 && {
      title: 'Ema Plaques',
      text: 'Write a wish on a plaque and hang it at the festival!',
      icon: 'torii-gate',
      action: 'View Ema Plaques',
      to: { name: 'ema-plaques' },
    },
  ]
  return list.filter((place) => !!place)
})

/**
 * Nothing at all to offer. Rather than leave the page as a logo above an Admin Portal button,
 * say so. Gated on the settings having arrived so it can't flash before the cards.
 */
const nothingOn = computed(
  () => app.settingsLoaded && !showBingo.value && places.value.length === 0,
)

// Focus the board-ID field on load so players can type their code immediately.
const joinField = useTemplateRef<ComponentPublicInstance>('joinField')
onMounted(() => {
  const field = joinField.value?.$el as HTMLElement | undefined
  field?.querySelector('input')?.focus()
  // Decides whether the Stamp Rallies card is offered at all - the endpoint
  // returns only rallies open to public sign-up, so an empty list means there is
  // nothing to send anyone to. The festival-map list works the same way: it
  // returns published maps only.
  void stampRallies.loadSignupRallies()
  void festivalMaps.loadPublicMaps()
  // Open gpose booths only, so an empty list means no card.
  void gpose.loadPublicBooths()
  // Gil lotteries running now only, so an empty list means no card.
  void lotteries.loadPublicLotteries()
  // Open plaque boards of published festivals only, so an empty list means no card.
  void emaBoards.loadBoards()
})

// The logo (and the other brand images) are served at runtime from the data
// folder's persistent `images/` folder - see vite.config.ts - not bundled. Bind
// the URL as a runtime string so the build never tries to resolve it as a
// module (a static `src="/images/logo.png"` makes Vite import it, which fails a
// clean build where public/images/ - gitignored - isn't present).
const logoUrl = '/images/logo.png'
</script>

<template>
  <div class="home">
    <!-- Masthead. The logo artwork includes the wordmark, so it is the page's h1
         and `appTitle` becomes its accessible name - the setting still drives the
         browser tab title and the player topbar. -->
    <header class="home-mast">
      <h1><img :src="logoUrl" :alt="app.settings.appTitle" class="home-logo" /></h1>
    </header>
    <!-- One column of distinct rows. The primary task leads and carries the
         weight (larger title, the only input, roughly double the height); the two
         destinations follow as compact full-width rows. Side-by-side columns
         squeezed the destination text into three wrapped lines beside a one-line
         button, and left a gap whenever the conditional Raffles row was absent. -->
    <div class="home-stack">
      <!-- Join game - the primary task. Its board-ID field is focused on mount.
           Hide Bingo takes both bingo entry points off together; Hide Custom Cards
           takes only the request row below, which sits directly under the game it
           belongs to. -->
      <div v-if="showBingo" class="home-card home-card--primary">
        <h2><font-awesome-icon :icon="['fad', 'game-board-simple']" /> Join Bingo</h2>
        <!-- Admin-editable markdown prompt; plain-text fallback until parser loads -->
        <p v-if="!markdownReady">{{ app.settings.bingoJoinPrompt }}</p>
        <MarkdownText v-else :source="app.settings.bingoJoinPrompt" />
        <div class="field">
          <KitTextField
            ref="joinField"
            :model-value="player.joinId"
            placeholder="ABC123"
            aria-label="Board ID"
            maxlength="6"
            autocapitalize="characters"
            autocomplete="off"
            spellcheck="false"
            @keyup.enter="join"
            @update:model-value="player.joinId = $event.toUpperCase()"
          />
          <KitButton
            variant="primary"
            :loading="player.joining"
            :disabled="player.joinId.length === 0 || player.joining"
            @click="join"
          >
            Join
          </KitButton>
        </div>
        <KitAlert v-if="player.joinError" tone="error" live>{{ player.joinError }}</KitAlert>
      </div>
      <!-- Where else to go: each row one link, shown only while it leads to something. -->
      <KitLinkCard
        v-for="place in places"
        :key="place.title"
        class="link-row"
        :title="place.title"
        :description="place.text"
        :to="place.to"
      >
        <template #icon><font-awesome-icon :icon="['fad', place.icon]" /></template>
        <template #footer>
          {{ place.action }} <font-awesome-icon :icon="['fas', 'chevron-right']" />
        </template>
      </KitLinkCard>
      <p v-if="nothingOn" class="text-muted ta-center">
        Nothing is running just now - check back soon!
      </p>
    </div>
    <!-- Admin portal (separate) -->
    <div class="home-admin">
      <KitButton size="small" @click="goAdminLogin">
        <template #icon><font-awesome-icon :icon="['fas', 'lock']" /></template> Admin Portal
      </KitButton>
    </div>
  </div>
</template>
