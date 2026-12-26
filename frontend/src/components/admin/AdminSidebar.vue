<script setup lang="ts">
/**
 * The admin's navigation: its pages under five headings, each folding its own away, then the
 * account's own actions and the versions running. A page the account may not open is left out,
 * and a heading goes with its last page. The heading holding the page on screen opens by
 * itself; the others stay as they were left until the admin is next opened.
 */
import { computed } from 'vue'
import {
  KitButton,
  KitDisclosure,
  KitNavList,
  type KitNavItem,
} from '@jwill89/shared-components-vue'
import { adminTabRouteName } from '@/router'
import type { AdminTab } from '@/stores/admin'
import { useAuthStore } from '@/stores/auth'
import { useGameStore } from '@/stores/game'
import { useCardsStore } from '@/stores/cards'
import { useRafflesStore } from '@/stores/raffles'
import { useStampRalliesStore } from '@/stores/stampRallies'
import { useFestivalMapsStore } from '@/stores/festivalMaps'
import { useGaraponsStore } from '@/stores/garapons'
import { useEmaStore } from '@/stores/ema'
import { useGposeStore } from '@/stores/gpose'
import { useGilLotteriesStore } from '@/stores/gilLotteries'
import { BOOK_CLUBS } from '@/lib/constants'
import AppVersions from '@/components/admin/AppVersions.vue'

// The account's actions open dialogs or end the session, which the admin's shell holds.
const emit = defineEmits<{
  'access-token': []
  'change-password': []
  'manage-passkeys': []
  logout: []
}>()

const auth = useAuthStore()
const game = useGameStore()
const cards = useCardsStore()
const raffles = useRafflesStore()
const stampRallies = useStampRalliesStore()
const festivalMaps = useFestivalMapsStore()
const garapons = useGaraponsStore()
const ema = useEmaStore()
const gpose = useGposeStore()
const lotteries = useGilLotteriesStore()

interface Page {
  tab: AdminTab
  label: string
  icon: string
  /** How many are open, or waiting, written after its name while there are any. */
  count?: number
  /** Only an admin's: no permission grants it. */
  adminOnly?: boolean
}

const sections = computed<{ heading: string; pages: Page[] }[]>(() => [
  {
    heading: 'Bingo',
    pages: [
      { tab: 'bingo-game', label: game.adminGameLabel, icon: 'gamepad' },
      { tab: 'bingo-cards', label: 'Manage Cards', icon: 'id-card', count: cards.cards.length },
      { tab: 'bingo-patterns', label: 'Patterns', icon: 'grid' },
      { tab: 'bingo-presets', label: 'Game Presets', icon: 'ballot' },
      { tab: 'bingo-winners-log', label: 'Winners Log', icon: 'trophy' },
    ],
  },
  {
    heading: 'Senpan Tea House',
    pages: [
      { tab: 'teahouse-affiliates', label: 'Affiliates', icon: 'handshake' },
      { tab: 'teahouse-announcements', label: 'Announcements', icon: 'megaphone' },
      { tab: 'teahouse-tea-rooms', label: 'Tea Rooms', icon: 'booth-curtain' },
      ...BOOK_CLUBS.map((club) => ({
        tab: `bookclub-${club.slug}` as AdminTab,
        label: club.name,
        icon: club.icon,
      })),
    ],
  },
  {
    heading: 'Festival',
    pages: [
      {
        tab: 'festival-map',
        label: 'Festival Map',
        icon: 'map-location-dot',
        count: festivalMaps.publishedMaps.length,
      },
      {
        tab: 'festival-garapon',
        label: 'Garapon',
        icon: 'ferris-wheel',
        count: garapons.openGarapons.length,
      },
      // Raffles keep the id and the permission they had under the tea house.
      {
        tab: 'teahouse-raffles',
        label: 'Raffles',
        icon: 'ticket',
        count: raffles.openRaffles.length,
      },
      {
        tab: 'festival-stamp-rally',
        label: 'Stamp Rally',
        icon: 'stamp',
        count: stampRallies.openRallies.length,
      },
      { tab: 'festival-ema', label: 'Ema Plaques', icon: 'torii-gate', count: ema.waitingTotal },
      {
        tab: 'festival-gpose',
        label: 'Gpose Booth',
        icon: 'camera-retro',
        count: gpose.openBooths.length,
      },
      {
        tab: 'festival-gil-lottery',
        label: 'Gil Lottery',
        icon: 'sack-dollar',
        count: lotteries.openLotteries.length,
      },
    ],
  },
  {
    heading: 'Atelier Yao',
    pages: [
      { tab: 'atelier-carrd', label: 'Carrd Upload', icon: 'images' },
      { tab: 'atelier-fonts', label: 'Font Upload', icon: 'font' },
      { tab: 'atelier-forms', label: 'Forms', icon: 'list-check' },
      { tab: 'atelier-mcdf', label: 'MCDF Library', icon: 'clothes-hanger' },
    ],
  },
  {
    heading: 'System',
    pages: [
      { tab: 'system-images', label: 'Images', icon: 'images' },
      { tab: 'system-themes', label: 'Themes', icon: 'palette' },
      { tab: 'system-users', label: 'Users', icon: 'users-gear', adminOnly: true },
      { tab: 'system-settings', label: 'Settings', icon: 'gear' },
      { tab: 'system-history', label: 'History', icon: 'clock-rotate-left', adminOnly: true },
      { tab: 'system-logs', label: 'Logs', icon: 'clipboard-clock', adminOnly: true },
    ],
  },
])

type NavPage = KitNavItem & Pick<Page, 'tab' | 'icon'>

const items = computed<NavPage[]>(() =>
  sections.value.flatMap(({ heading, pages }) =>
    pages
      .filter((page) => (page.adminOnly ? auth.isAdmin : auth.hasPermission(page.tab)))
      .map(({ tab, label, icon, count }) => ({
        tab,
        icon,
        label: count ? `${label} (${String(count)})` : label,
        to: { name: adminTabRouteName(tab) },
        group: heading,
      })),
  ),
)
</script>

<template>
  <div class="admin-sidebar">
    <!-- Its own folding on a phone is off: the shell puts the whole sidebar in a drawer there. -->
    <KitNavList label="Admin pages" :items="items" foldable fold-below="0px">
      <template #icon="{ item }">
        <span class="admin-nav-icon">
          <font-awesome-icon :icon="['fad', (item as NavPage).icon]" fixed-width />
          <span
            v-if="(item as NavPage).tab === 'bingo-game' && game.currentGame"
            class="live-dot nav-live-dot"
          ></span>
        </span>
      </template>
    </KitNavList>

    <KitDisclosure class="admin-account" summary="User Options">
      <KitButton variant="plain" @click="emit('access-token')">
        <template #icon><font-awesome-icon :icon="['fad', 'key']" fixed-width /></template>
        Access Token
      </KitButton>
      <KitButton variant="plain" @click="emit('change-password')">
        <template #icon><font-awesome-icon :icon="['fad', 'lock']" fixed-width /></template>
        Change Password
      </KitButton>
      <KitButton variant="plain" @click="emit('manage-passkeys')">
        <template #icon><font-awesome-icon :icon="['fad', 'user-key']" fixed-width /></template>
        Add Passkey
      </KitButton>
      <KitButton variant="plain" @click="emit('logout')">
        <template #icon
          ><font-awesome-icon :icon="['fas', 'arrow-right-from-bracket']" fixed-width
        /></template>
        Logout
      </KitButton>
    </KitDisclosure>

    <AppVersions />
  </div>
</template>
