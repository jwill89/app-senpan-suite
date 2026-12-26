<script setup lang="ts">
/**
 * Admin dashboard shell: a topbar, the collapsible sidebar, and a content area
 * that renders the active admin tab via <router-view> (the tab is selected by
 * the matched `/admin/...` child route). The four admin modals (winner
 * verification, halftime prompt, end-game, card preview) live here so they
 * overlay any tab.
 *
 * Loads the initial admin data set once when the dashboard mounts, so it runs
 * whenever the admin area is entered, including via a direct link / refresh.
 * Logout closes the live stream implicitly (App's route watcher) and returns home.
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  KitAlert,
  KitButton,
  KitDescriptionItem,
  KitDescriptionList,
  KitDialog,
  KitDrawer,
  KitFormField,
  KitIconButton,
  KitLoadingState,
  KitTextField,
} from '@jwill89/shared-components-vue'
import PageBar from '@/components/common/ui/PageBar.vue'
import AdminSidebar from '@/components/admin/AdminSidebar.vue'
import WinnerVerifyModal from '@/components/admin/WinnerVerifyModal.vue'
import HalftimePromptModal from '@/components/admin/HalftimePromptModal.vue'
import EndGameModal from '@/components/admin/EndGameModal.vue'
import CardPreviewModal from '@/components/admin/CardPreviewModal.vue'
import { formatServerTimestamp } from '@/lib/datetime'
import { useAuthStore } from '@/stores/auth'
import { useAppStore } from '@/stores/app'
import { useGameStore } from '@/stores/game'
import { useCardsStore } from '@/stores/cards'
import { usePatternsStore } from '@/stores/patterns'
import { useRafflesStore } from '@/stores/raffles'
import { useStampRalliesStore } from '@/stores/stampRallies'
import { useGaraponsStore } from '@/stores/garapons'
import { useEmaStore } from '@/stores/ema'
import { useGposeStore } from '@/stores/gpose'
import { useGilLotteriesStore } from '@/stores/gilLotteries'
import { useFestivalMapsStore } from '@/stores/festivalMaps'
import { useUiStore } from '@/stores/ui'
import { armAudioOnFirstGesture } from '@/lib/sound'
import {
  addPasskey as addPasskeyNow,
  deletePasskey,
  listPasskeys,
  passkeysSupported,
} from '@/lib/passkeys'
import { api, unwrap, type Passkey, type TokenSummary } from '@/api/client'

const router = useRouter()
const auth = useAuthStore()
const app = useAppStore()
const game = useGameStore()
const cards = useCardsStore()
const patterns = usePatternsStore()
const raffles = useRafflesStore()
const stampRallies = useStampRalliesStore()
const garapons = useGaraponsStore()
const festivalMaps = useFestivalMapsStore()
const ema = useEmaStore()
const gpose = useGposeStore()
const lotteries = useGilLotteriesStore()
const ui = useUiStore()

onMounted(async () => {
  // Load the core admin data set, but only what this account may access (admins
  // can read everything). Settings are public, so they always load. allSettled
  // keeps one 403 from aborting the rest.
  try {
    const loads: Promise<unknown>[] = [app.loadSettings()]
    if (auth.hasPermission('bingo-cards')) {
      loads.push(cards.loadCards())
    }
    if (auth.hasPermission('bingo-patterns')) {
      loads.push(patterns.loadPatterns())
    }
    if (auth.hasPermission('bingo-game')) {
      loads.push(game.loadGameState())
    }
    if (auth.hasPermission('teahouse-raffles')) {
      loads.push(raffles.loadRaffles())
    }
    // Loaded for the sidebar's open-count badges, same as cards + raffles above -
    // without these the counts would read 0 until the tab itself was visited.
    if (auth.hasPermission('festival-stamp-rally')) {
      loads.push(stampRallies.loadRallies())
    }
    if (auth.hasPermission('festival-garapon')) {
      loads.push(garapons.loadGarapons())
    }
    if (auth.hasPermission('festival-map')) {
      loads.push(festivalMaps.loadMaps())
    }
    if (auth.hasPermission('festival-gpose')) {
      loads.push(gpose.loadBooths())
    }
    if (auth.hasPermission('festival-gil-lottery')) {
      loads.push(lotteries.loadLotteries())
    }
    if (auth.hasPermission('festival-ema')) {
      loads.push(ema.loadBoards())
    }
    // The game state carries the shared draw delay (loadGameState sets it).
    await Promise.allSettled(loads)
  } catch {
    /* show the dashboard even if a data load failed */
  }
})

// Some admin alerts chime on their own (a tea room's lock running out), and a
// browser plays nothing until the page has had a gesture - so arm audio on the
// first click, tap or key press anywhere in the admin area.
if (auth.hasPermission('teahouse-tea-rooms')) {
  armAudioOnFirstGesture()
}

// -- The navigation on a phone ------------------------------------------------
// Beside the page where there is room, and in a drawer behind the top bar's button where there
// isn't. A link followed in the drawer closes it.
const NARROW_QUERY = '(max-width: 768px)'
const navOpen = ref(false)
const isNarrow = ref(false)
let navMql: MediaQueryList | null = null
function syncIsNarrow(): void {
  isNarrow.value = !!navMql?.matches
  if (!isNarrow.value) {
    navOpen.value = false
  }
}
onMounted(() => {
  navMql = window.matchMedia(NARROW_QUERY)
  syncIsNarrow()
  navMql.addEventListener('change', syncIsNarrow)
})
onBeforeUnmount(() => navMql?.removeEventListener('change', syncIsNarrow))

/** Log out, then return home (App's route watcher closes the live stream). */
async function logout(): Promise<void> {
  await auth.logout()
  void router.push({ name: 'home' })
}

// -- Change-password modal (available to every logged-in account) --------------
// An account made with Discord has no password: it sets its first here, with no
// current password to give.
const hasPassword = computed(() => auth.user?.hasPassword ?? true)
const showChangePw = ref(false)
const currentPw = ref('')
const newPw = ref('')
const confirmPw = ref('')
const pwError = ref('')
const savingPw = ref(false)

function openChangePw(): void {
  currentPw.value = ''
  newPw.value = ''
  confirmPw.value = ''
  pwError.value = ''
  showChangePw.value = true
}

/** Sidebar "Change Password" -> close the mobile drawer, then open the modal. */
function onChangePassword(): void {
  navOpen.value = false
  openChangePw()
}

async function submitChangePw(): Promise<void> {
  pwError.value = ''
  if (newPw.value.length < 8) {
    pwError.value = 'New password must be at least 8 characters.'
    return
  }
  if (newPw.value !== confirmPw.value) {
    pwError.value = 'New passwords do not match.'
    return
  }
  savingPw.value = true
  try {
    const firstPassword = !hasPassword.value
    await unwrap(
      api.PUT('/me/password', {
        body: firstPassword
          ? { newPassword: newPw.value }
          : { currentPassword: currentPw.value, newPassword: newPw.value },
      }),
    )
    ui.notify(firstPassword ? 'Password set' : 'Password changed', 'success')
    showChangePw.value = false
    if (firstPassword) {
      void auth.checkAuth()
    }
  } catch (e) {
    pwError.value = (e as Error).message
  } finally {
    savingPw.value = false
  }
}

// -- Access-token modal (personal access token for external API clients) -------
const showToken = ref(false)
/** The account's token, without its secret; null while loading or when it has none. */
const tokenInfo = ref<TokenSummary | null>(null)
const tokenLoading = ref(false)
const tokenBusy = ref(false)
const tokenError = ref('')
/** Whether the token has gone unused for so long that it no longer signs anyone in. */
const tokenEnded = computed(() => {
  const end = tokenInfo.value?.endsAt
  return tokenInfo.value !== null && (!end || Date.parse(end) <= Date.now())
})
/** The freshly generated token plaintext - shown exactly once, then forgotten. */
const newToken = ref('')

/** Formats a server timestamp for local display ("Never" when empty). */
function fmtTokenTime(ts: string | null): string {
  return ts ? formatServerTimestamp(ts) || ts : 'Never'
}

/** Sidebar "Access Token" -> close the mobile drawer, open the modal, load info. */
async function onAccessToken(): Promise<void> {
  navOpen.value = false
  newToken.value = ''
  tokenError.value = ''
  tokenInfo.value = null
  showToken.value = true
  tokenLoading.value = true
  try {
    tokenInfo.value = (await unwrap(api.GET('/me/token'))).token
  } catch (e) {
    tokenError.value = (e as Error).message
  } finally {
    tokenLoading.value = false
  }
}

/** Generate (or replace) the token; reveals the plaintext once and refreshes info. */
async function generateToken(): Promise<void> {
  tokenBusy.value = true
  tokenError.value = ''
  try {
    const made = await unwrap(api.POST('/me/token'))
    newToken.value = made.token
    tokenInfo.value = (await unwrap(api.GET('/me/token'))).token
  } catch (e) {
    tokenError.value = (e as Error).message
  } finally {
    tokenBusy.value = false
  }
}

/** Revoke the token (an external client loses access until a new one is generated). */
async function revokeToken(): Promise<void> {
  tokenBusy.value = true
  tokenError.value = ''
  try {
    await unwrap(api.DELETE('/me/token'))
    newToken.value = ''
    tokenInfo.value = null
    ui.notify('Token revoked', 'success')
  } catch (e) {
    tokenError.value = (e as Error).message
  } finally {
    tokenBusy.value = false
  }
}

/** Copy the freshly generated token to the clipboard. */
async function copyToken(): Promise<void> {
  try {
    await navigator.clipboard.writeText(newToken.value)
    ui.notify('Token copied to clipboard', 'success')
  } catch {
    ui.notify('Copy failed - select the token and copy it manually', 'error')
  }
}

// -- Passkeys modal (WebAuthn credentials - add / list / remove) ---------------
const showPasskeys = ref(false)
const passkeys = ref<Passkey[]>([])
const passkeysLoading = ref(false)
const passkeyBusy = ref(false)
const passkeyError = ref('')
const newPasskeyName = ref('')
/** The account's password, which adding a passkey asks for. */
const passkeyPassword = ref('')

/** Sidebar "Add Passkey" -> close the drawer, open the modal, load the list. */
async function onManagePasskeys(): Promise<void> {
  navOpen.value = false
  passkeyError.value = ''
  newPasskeyName.value = ''
  passkeyPassword.value = ''
  showPasskeys.value = true
  passkeysLoading.value = true
  try {
    passkeys.value = await listPasskeys()
  } catch (e) {
    passkeyError.value = (e as Error).message
  } finally {
    passkeysLoading.value = false
  }
}

/** Create a new passkey (prompts the browser's authenticator). */
async function addPasskey(): Promise<void> {
  if (!passkeysSupported()) {
    passkeyError.value = 'This browser does not support passkeys.'
    return
  }
  passkeyBusy.value = true
  passkeyError.value = ''
  try {
    const added = await addPasskeyNow(newPasskeyName.value.trim(), passkeyPassword.value)
    passkeys.value = [...passkeys.value, added]
    newPasskeyName.value = ''
    passkeyPassword.value = ''
    ui.notify('Passkey added', 'success')
  } catch (e) {
    passkeyError.value = (e as Error).message
  } finally {
    passkeyBusy.value = false
  }
}

/** Remove a passkey. */
async function removePasskey(id: number): Promise<void> {
  passkeyBusy.value = true
  passkeyError.value = ''
  try {
    await deletePasskey(id)
    passkeys.value = passkeys.value.filter((pk) => pk.id !== id)
    ui.notify('Passkey removed', 'success')
  } catch (e) {
    passkeyError.value = (e as Error).message
  } finally {
    passkeyBusy.value = false
  }
}

/** Formats a server timestamp for local display ("Never" when empty). */
function fmtPasskeyTime(ts: string | null): string {
  return ts ? formatServerTimestamp(ts) || ts : 'Never'
}
</script>

<template>
  <div>
    <PageBar title="Admin Dashboard" :icon="['fad', 'gear']">
      <template v-if="isNarrow" #start>
        <KitDrawer v-model:open="navOpen" title="Admin pages" side="start">
          <template #trigger>
            <KitIconButton label="Open the navigation" title="Open the navigation">
              <font-awesome-icon :icon="['fad', 'bars']" />
            </KitIconButton>
          </template>
          <AdminSidebar
            @access-token="onAccessToken"
            @change-password="onChangePassword"
            @manage-passkeys="onManagePasskeys"
            @logout="logout"
          />
        </KitDrawer>
      </template>
      <template v-if="auth.user" #actions>
        <span class="admin-user text-muted">
          <font-awesome-icon :icon="['fad', 'user']" /> {{ auth.user.username }}
        </span>
      </template>
    </PageBar>

    <div class="admin-layout">
      <AdminSidebar
        v-if="!isNarrow"
        @access-token="onAccessToken"
        @change-password="onChangePassword"
        @manage-passkeys="onManagePasskeys"
        @logout="logout"
      />

      <div class="admin-content">
        <div class="admin-content-inner content-container">
          <router-view />
        </div>
      </div>
    </div>

    <!-- Modals (overlay any tab) -->
    <WinnerVerifyModal />
    <HalftimePromptModal />
    <EndGameModal />
    <CardPreviewModal />

    <KitDialog
      v-model:open="showChangePw"
      width="narrow"
      :title="hasPassword ? 'Change Password' : 'Set a Password'"
      :description="
        hasPassword
          ? undefined
          : 'This account signs in with Discord and has no password yet. Set one to sign in with your username and password too.'
      "
      :submit-label="hasPassword ? 'Change Password' : 'Set Password'"
      :busy="savingPw"
      @submit="submitChangePw"
    >
      <KitFormField v-if="hasPassword" id="cur-pw" v-slot="field" label="Current password">
        <KitTextField
          v-bind="field"
          v-model="currentPw"
          type="password"
          autocomplete="current-password"
        />
      </KitFormField>
      <KitFormField id="new-pw" v-slot="field" label="New password">
        <KitTextField
          v-bind="field"
          v-model="newPw"
          type="password"
          autocomplete="new-password"
          placeholder="At least 8 characters"
        />
      </KitFormField>
      <KitFormField id="confirm-pw" v-slot="field" label="Confirm new password">
        <KitTextField
          v-bind="field"
          v-model="confirmPw"
          type="password"
          autocomplete="new-password"
        />
      </KitFormField>

      <KitAlert v-if="pwError" tone="error" live>{{ pwError }}</KitAlert>
    </KitDialog>

    <KitDialog
      v-model:open="showToken"
      title="Access Token"
      description="A personal access token lets an external client, such as the FFXIV plugin, sign in to this server as you, with your exact permissions. Treat it like a password: anyone who has it can act as your account. One that goes unused for 90 days stops working."
    >
      <KitLoadingState v-if="tokenLoading" label="Loading the token…" />

      <!-- Freshly generated token: revealed exactly once. -->
      <template v-else-if="newToken">
        <KitFormField
          v-slot="field"
          label="Your new token"
          hint="Copy it now: it won't be shown again. Paste it into the plugin's settings. Generating or revoking a token later invalidates this one immediately."
        >
          <KitTextField
            v-bind="field"
            :model-value="newToken"
            readonly
            @focus="($event.target as HTMLInputElement).select()"
          >
            <template #button>
              <KitButton @click="copyToken">
                <template #icon><font-awesome-icon :icon="['fas', 'copy']" /></template>
                Copy
              </KitButton>
            </template>
          </KitTextField>
        </KitFormField>
      </template>

      <!-- Existing-token metadata + controls. -->
      <template v-else>
        <template v-if="tokenInfo">
          <KitDescriptionList>
            <KitDescriptionItem term="Token"
              ><code>{{ tokenInfo.prefix }}...</code></KitDescriptionItem
            >
            <KitDescriptionItem term="Created">{{
              fmtTokenTime(tokenInfo.createdAt)
            }}</KitDescriptionItem>
            <KitDescriptionItem term="Last used">{{
              fmtTokenTime(tokenInfo.lastUsedAt)
            }}</KitDescriptionItem>
            <KitDescriptionItem :term="tokenEnded ? 'Stopped working' : 'Stops working'">
              {{ tokenInfo.endsAt ? fmtTokenTime(tokenInfo.endsAt) : 'Already'
              }}{{ tokenEnded ? '' : ', unless used before then' }}
            </KitDescriptionItem>
          </KitDescriptionList>
          <p class="text-muted text-sm">
            For security the token itself can't be shown again. If you've lost it, regenerate to get
            a new one: the old token stops working immediately.
          </p>
        </template>
        <p v-else>You don't have an access token yet. Generate one to connect a plugin.</p>
        <KitAlert v-if="tokenError" tone="error" live>{{ tokenError }}</KitAlert>
      </template>

      <template v-if="!tokenLoading" #footer>
        <KitButton v-if="newToken" variant="primary" @click="showToken = false">Done</KitButton>
        <template v-else>
          <KitButton v-if="tokenInfo" variant="danger" :disabled="tokenBusy" @click="revokeToken">
            <template #icon><font-awesome-icon :icon="['fas', 'trash']" /></template>
            Revoke
          </KitButton>
          <KitButton variant="primary" :loading="tokenBusy" @click="generateToken">
            <template #icon
              ><font-awesome-icon :icon="tokenInfo ? ['fas', 'rotate'] : ['fad', 'key']"
            /></template>
            {{ tokenInfo ? 'Regenerate' : 'Generate Token' }}
          </KitButton>
        </template>
      </template>
    </KitDialog>

    <KitDialog
      v-model:open="showPasskeys"
      title="Passkeys"
      description="A passkey lets you sign in with your device's fingerprint, face, PIN, or a security key instead of your password. You can add more than one, such as one for each device; your other ways to sign in still work too."
      submit-label="Add Passkey"
      cancel-label="Close"
      :busy="passkeyBusy"
      @submit="addPasskey"
    >
      <KitLoadingState v-if="passkeysLoading" label="Loading your passkeys…" />
      <template v-else>
        <ul v-if="passkeys.length" class="passkey-list">
          <li v-for="pk in passkeys" :key="pk.id" class="passkey-row">
            <span class="passkey-info">
              <strong>{{ pk.name }}</strong>
              <span class="text-muted text-sm">
                Added {{ fmtPasskeyTime(pk.createdAt) }}, last used
                {{ fmtPasskeyTime(pk.lastUsedAt) }}
              </span>
            </span>
            <KitIconButton
              variant="danger"
              size="small"
              :label="`Remove passkey ${pk.name}`"
              :disabled="passkeyBusy"
              @click="removePasskey(pk.id)"
            >
              <font-awesome-icon :icon="['fas', 'trash']" />
            </KitIconButton>
          </li>
        </ul>
        <p v-else class="text-muted">No passkeys yet.</p>
        <KitFormField id="pk-name" v-slot="field" label="Name this passkey (optional)">
          <KitTextField
            v-bind="field"
            v-model="newPasskeyName"
            placeholder="e.g. My Laptop"
            maxlength="60"
          />
        </KitFormField>
        <KitFormField v-if="hasPassword" id="pk-password" v-slot="field" label="Your password">
          <KitTextField
            v-bind="field"
            v-model="passkeyPassword"
            type="password"
            autocomplete="current-password"
          />
        </KitFormField>

        <KitAlert v-if="passkeyError" tone="error" live>{{ passkeyError }}</KitAlert>
      </template>
    </KitDialog>
  </div>
</template>

<style scoped>
.admin-user {
  font-size: 0.85rem;
}

.passkey-list {
  list-style: none;
  margin: 0 0 16px;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.passkey-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 12px;
  border-radius: var(--radius);
  background: color-mix(in srgb, var(--text) 6%, transparent);
}

.passkey-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
</style>
